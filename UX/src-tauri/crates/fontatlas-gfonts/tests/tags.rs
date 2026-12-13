//! Tag Google Fonts (tags/all/families.csv của google/fonts): đọc CSV và cache/làm mới, máy chủ giả trên 127.0.0.1.

use std::sync::{Arc, Mutex};

use fontatlas_gfonts::cache::{Refresh, RefreshError, REFRESH_SECS};
use fontatlas_gfonts::http::HttpError;
use fontatlas_gfonts::tags::{TagTable, TagsCache};

const CSV: &str = "ABeeZee,,/Expressive/Calm,80\n\
ABeeZee,,/Sans/Geometric,49\n\
ABeeZee,,/Quality/Drawing,90\n\
ABeeZee,,/quant/stroke_width,90\n\
Inter,wght@400,/Expressive/Business,60\n\
Inter,\"opsz,wght@14,900\",/Expressive/Business,75.4\n\
Inter,wght@100,/Expressive/Business,55\n\
Inter,,/Seasonal/Valentine's Day,50\n\
Lobster,,/Theme/Brush,100\n\
dong hong,khong du cot\n\
Bad,,/Sans/Humanist,abc\n";

#[test]
fn keeps_shown_groups_from_score_50_and_the_best_score_per_family() {
    let t = TagTable::parse(CSV.as_bytes()).unwrap();
    assert_eq!(t.family("ABeeZee"), [("/Expressive/Calm".to_string(), 80)], "dưới 50, Quality và quant bị bỏ");
    // family khớp theo tên đã chuẩn hoá; nhiều vị trí trục thì lấy điểm cao nhất; xếp điểm giảm dần
    assert_eq!(t.family("  INTER "), [("/Expressive/Business".to_string(), 75), ("/Seasonal/Valentine's Day".to_string(), 50)]);
    assert!(t.family("Bad").is_empty() && t.family("không có").is_empty());
    assert_eq!(t.family_count(), 3);
}

#[test]
fn something_that_is_not_the_csv_is_rejected() {
    assert!(TagTable::parse(b"<html>rate limited</html>").is_none());
    assert!(TagTable::parse(b"").is_none());
}

#[derive(Clone)]
enum Mode { Ok, NotModified, Html, Fail500 }

type Seen = Arc<Mutex<Option<String>>>;

fn mock() -> (String, Arc<Mutex<Mode>>, Seen) {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let url = format!("http://127.0.0.1:{}/families.csv", server.server_addr().to_ip().unwrap().port());
    let mode = Arc::new(Mutex::new(Mode::Ok));
    let inm = Arc::new(Mutex::new(None));
    let (m, i) = (mode.clone(), inm.clone());
    std::thread::spawn(move || {
        for req in server.incoming_requests() {
            *i.lock().unwrap() = req.headers().iter().find(|h| h.field.equiv("If-None-Match")).map(|h| h.value.to_string());
            let resp = match m.lock().unwrap().clone() {
                Mode::Ok => tiny_http::Response::from_data(CSV.as_bytes().to_vec()).with_header(tiny_http::Header::from_bytes("ETag", "\"t1\"").unwrap()).boxed(),
                Mode::NotModified => tiny_http::Response::empty(304).boxed(),
                Mode::Html => tiny_http::Response::from_data(b"<html></html>".to_vec()).boxed(),
                Mode::Fail500 => tiny_http::Response::empty(500).boxed(),
            };
            let _ = req.respond(resp);
        }
    });
    (url, mode, inm)
}

fn run<T>(f: impl std::future::Future<Output = T>) -> T {
    tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(f)
}

#[test]
fn downloads_once_a_day_and_keeps_the_cache_when_the_source_is_bad() {
    let (url, mode, inm) = mock();
    let dir = tempfile::tempdir().unwrap();
    let c = TagsCache::new(dir.path().join("gf"));
    let client = fontatlas_gfonts::http::client(true).unwrap();
    let at = |now, force| run(c.refresh(&client, &url, true, now, force));
    assert!(c.load().is_none());
    assert_eq!(at(1_000, false), Ok(Refresh::Updated));
    assert_eq!(c.load().unwrap().family_count(), 3);
    assert_eq!(at(1_000 + 10, false), Ok(Refresh::Fresh));
    *mode.lock().unwrap() = Mode::NotModified;
    assert_eq!(at(1_000 + REFRESH_SECS, false), Ok(Refresh::Unchanged));
    assert_eq!(inm.lock().unwrap().as_deref(), Some("\"t1\""));
    *mode.lock().unwrap() = Mode::Html;
    assert_eq!(at(1, true), Err(RefreshError::Invalid));
    *mode.lock().unwrap() = Mode::Fail500;
    assert!(matches!(at(2, true), Err(RefreshError::Http(HttpError::Offline(_)))));
    assert_eq!(c.load().unwrap().family_count(), 3, "lỗi không đụng bản cache");
}

#[test]
fn tag_address_is_fixed_and_a_test_setup_never_reaches_the_real_one() {
    use fontatlas_gfonts::config::{NetConfig, ENV_CATALOG_URL, ENV_LOCAL_ONLY, ENV_TAGS_URL};
    let real = "https://raw.githubusercontent.com/google/fonts/main/tags/all/families.csv";
    assert_eq!(NetConfig::production().tags_url.as_deref(), Some(real));
    let with = |pairs: &'static [(&'static str, &'static str)], allow| NetConfig::from_lookup(allow, move |k| pairs.iter().find(|p| p.0 == k).map(|p| p.1.to_string())).tags_url;
    assert_eq!(with(&[(ENV_TAGS_URL, "http://127.0.0.1:1/f.csv")], false).as_deref(), Some(real), "bản release bỏ qua env");
    assert_eq!(with(&[(ENV_TAGS_URL, "http://127.0.0.1:1/f.csv")], true).as_deref(), Some("http://127.0.0.1:1/f.csv"));
    assert_eq!(with(&[(ENV_CATALOG_URL, "http://127.0.0.1:1/c.gz")], true), None);
    assert_eq!(with(&[(ENV_LOCAL_ONLY, "1")], true), None);
}
