//! Làm mới + cache danh mục với máy chủ giả trên 127.0.0.1 (không mạng thật).

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use fontatlas_gfonts::cache::{CatalogCache, Refresh, RefreshError, REFRESH_SECS};
use fontatlas_gfonts::http::HttpError;
use fontatlas_gfonts::index::{Index, Query};
use fontatlas_gfonts::{Axis, Catalog, FileEntry, Family, SCHEMA_VERSION, Style};

#[derive(Clone)]
enum Mode {
    Ok,
    NotModified,
    Corrupt,
    Fail500,
    Huge,
}

struct Mock {
    url: String,
    mode: Arc<Mutex<Mode>>,
    hits: Arc<AtomicUsize>,
    if_none_match: Arc<Mutex<Option<String>>>,
    body: Arc<Mutex<Vec<u8>>>,
}

fn mock() -> Mock {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let url = format!("http://127.0.0.1:{}/gf-catalog.json.gz", server.server_addr().to_ip().unwrap().port());
    let m = Mock { url, mode: Arc::new(Mutex::new(Mode::Ok)), hits: Arc::default(), if_none_match: Arc::default(), body: Arc::new(Mutex::new(catalog(1).to_gz())) };
    let (mode, hits, inm, body) = (m.mode.clone(), m.hits.clone(), m.if_none_match.clone(), m.body.clone());
    std::thread::spawn(move || {
        for req in server.incoming_requests() {
            hits.fetch_add(1, Ordering::SeqCst);
            *inm.lock().unwrap() = req.headers().iter().find(|h| h.field.equiv("If-None-Match")).map(|h| h.value.to_string());
            let mode = mode.lock().unwrap().clone();
            let resp = match mode {
                Mode::Ok => tiny_http::Response::from_data(body.lock().unwrap().clone()).with_header(tiny_http::Header::from_bytes("ETag", "\"v1\"").unwrap()).boxed(),
                Mode::NotModified => tiny_http::Response::empty(304).boxed(),
                Mode::Corrupt => tiny_http::Response::from_data(b"not gzip".to_vec()).boxed(),
                Mode::Fail500 => tiny_http::Response::empty(500).boxed(),
                Mode::Huge => tiny_http::Response::from_data(vec![0u8; 17 * 1024 * 1024]).boxed(),
            };
            let _ = req.respond(resp);
        }
    });
    m
}

fn catalog(n: usize) -> Catalog {
    let fam = |name: &str, ps: &str, cat: &str, vi: bool, axes: &[&str]| Family {
        family: name.into(),
        dir: format!("ofl/{}", name.to_lowercase().replace(' ', "")),
        category: cat.into(),
        designers: vec!["Some Designer".into()],
        license: "OFL".into(),
        date_added: None,
        axes: axes.iter().map(|t| Axis { tag: (*t).into(), min: 100.0, max: 900.0 }).collect(),
        subsets: if vi { vec!["latin".into(), "vietnamese".into()] } else { vec!["latin".into()] },
        vietnamese: vi,
        styles: vec![Style { style: "normal".into(), weight: 400, post_script_name: ps.into(), full_name: name.into(), file: format!("ofl/{}/f.ttf", name.to_lowercase().replace(' ', "")) }],
        files: vec![FileEntry { path: format!("ofl/{}/f.ttf", name.to_lowercase().replace(' ', "")), sha256: "0".repeat(64), size: 1, version: Some("Version 1.000".into()), blob_id: None }],
        license_file: None,
    };
    let mut families = vec![fam("Inter", "Inter-Regular", "SANS_SERIF", true, &["wght"]), fam("Open Sans", "OpenSans-Regular", "SANS_SERIF", true, &[]), fam("Lobster", "Lobster-Regular", "DISPLAY", false, &[])];
    families.truncate(n.max(1) + 1);
    Catalog { schema_version: SCHEMA_VERSION, repo_commit: "a".repeat(40), families }
}

fn rt() -> tokio::runtime::Runtime {
    tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap()
}

#[test]
fn refresh_cache_throttle_etag_and_failures_keep_the_cached_copy() {
    let dir = tempfile::tempdir().unwrap();
    let cache = CatalogCache::new(dir.path());
    let m = mock();
    let client = fontatlas_gfonts::http::client(false).unwrap();
    let rt = rt();
    let t0 = 1_000_000u64;
    assert!(cache.load().is_none());

    assert_eq!(rt.block_on(cache.refresh(&client, &m.url, false, t0, false)).unwrap(), Refresh::Updated);
    let (cat, meta) = cache.load().unwrap();
    assert_eq!((cat.families.len(), meta.fetched_at, meta.etag.as_deref()), (2, t0, Some("\"v1\"")));

    // trong 24 giờ: không gọi mạng
    let hits = m.hits.load(Ordering::SeqCst);
    assert_eq!(rt.block_on(cache.refresh(&client, &m.url, false, t0 + REFRESH_SECS - 1, false)).unwrap(), Refresh::Fresh);
    assert_eq!(m.hits.load(Ordering::SeqCst), hits);

    // quá hạn: gửi If-None-Match, 304 → chỉ đổi thời điểm
    *m.mode.lock().unwrap() = Mode::NotModified;
    assert_eq!(rt.block_on(cache.refresh(&client, &m.url, false, t0 + REFRESH_SECS, false)).unwrap(), Refresh::Unchanged);
    assert_eq!(m.if_none_match.lock().unwrap().as_deref(), Some("\"v1\""));
    assert_eq!(cache.load().unwrap().1.fetched_at, t0 + REFRESH_SECS);

    // lỗi các loại: giữ nguyên bản cache
    let now = t0 + 3 * REFRESH_SECS;
    for (mode, want) in [(Mode::Corrupt, RefreshError::Invalid), (Mode::Fail500, RefreshError::Http(HttpError::Offline("http 500".into()))), (Mode::Huge, RefreshError::Http(HttpError::TooLarge))] {
        *m.mode.lock().unwrap() = mode;
        assert_eq!(rt.block_on(cache.refresh(&client, &m.url, false, now, true)).unwrap_err(), want);
        assert_eq!(cache.load().unwrap().0.families.len(), 2);
    }

    // bản mới hơn thay thế
    *m.body.lock().unwrap() = catalog(2).to_gz();
    *m.mode.lock().unwrap() = Mode::Ok;
    assert_eq!(rt.block_on(cache.refresh(&client, &m.url, false, now, true)).unwrap(), Refresh::Updated);
    assert_eq!(cache.load().unwrap().0.families.len(), 3);
}

#[test]
fn offline_server_down_is_reported_and_cache_stays_usable() {
    let dir = tempfile::tempdir().unwrap();
    let cache = CatalogCache::new(dir.path());
    let m = mock();
    let client = fontatlas_gfonts::http::client(false).unwrap();
    let rt = rt();
    rt.block_on(cache.refresh(&client, &m.url, false, 10, false)).unwrap();
    let dead = {
        let s = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        format!("http://127.0.0.1:{}/x", s.local_addr().unwrap().port())
    };
    assert!(matches!(rt.block_on(cache.refresh(&client, &dead, false, 10 + 2 * REFRESH_SECS, false)), Err(RefreshError::Http(HttpError::Offline(_)))));
    assert!(cache.load().is_some());
}

#[test]
fn only_https_or_loopback_urls_are_accepted() {
    let dir = tempfile::tempdir().unwrap();
    let cache = CatalogCache::new(dir.path());
    let client = fontatlas_gfonts::http::client(false).unwrap();
    let rt = rt();
    for bad in ["http://example.com/x.gz", "ftp://example.com/x", "file:///etc/passwd", "https://user:pw@example.com/x", "not a url"] {
        assert_eq!(rt.block_on(cache.refresh(&client, bad, false, 1, true)).unwrap_err(), RefreshError::Http(HttpError::BadUrl), "{bad}");
    }
}

#[test]
fn corrupt_cache_files_count_as_missing() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("gf-catalog.json.gz"), b"junk").unwrap();
    let cache = CatalogCache::new(dir.path());
    assert!(cache.load().is_none() && cache.is_due(0));
}

#[test]
fn index_finds_missing_fonts_and_filters() {
    let ix = Index::new(catalog(2));
    assert_eq!(ix.lookup_missing(Some("Inter-Regular"), None).unwrap().family, "Inter");
    assert_eq!(ix.lookup_missing(None, Some("open sans")).unwrap().family, "Open Sans");
    assert_eq!(ix.lookup_missing(None, Some("OpenSans")).unwrap().family, "Open Sans");
    // instance của font biến thiên không có trong METADATA: rơi về phần trước dấu "-"
    assert_eq!(ix.lookup_missing(Some("Inter-Bold"), None).unwrap().family, "Inter");
    assert!(ix.lookup_missing(Some("Helvetica-Bold"), Some("Helvetica")).is_none());
    let q = |f: &dyn Fn(&mut Query)| {
        let mut q = Query::default();
        f(&mut q);
        ix.search(&q).into_iter().map(|i| ix.catalog.families[i].family.clone()).collect::<Vec<_>>()
    };
    assert_eq!(q(&|_| {}).len(), 3);
    assert_eq!(q(&|q| q.vietnamese = true), ["Inter", "Open Sans"]);
    assert_eq!(q(&|q| q.category = Some("display".into())), ["Lobster"]);
    assert_eq!(q(&|q| q.axes = vec!["wght".into()]), ["Inter"]);
    assert_eq!(q(&|q| q.text = Some("  OPEN ".into())), ["Open Sans"]);
    assert_eq!(q(&|q| q.text = Some("some designer".into())).len(), 3);
}

#[test]
fn local_only_refuses_non_loopback_and_ttl_can_be_shortened() {
    use fontatlas_gfonts::http::check_url;
    assert!(check_url("https://example.com/x", true).is_err());
    assert!(check_url("https://example.com/x", false).is_ok());
    assert!(check_url("http://127.0.0.1:1/x", true).is_ok());
    let dir = tempfile::tempdir().unwrap();
    let cache = CatalogCache::new(dir.path()).with_ttl(5);
    let m = mock();
    let client = fontatlas_gfonts::http::client(true).unwrap();
    let rt = rt();
    assert_eq!(rt.block_on(cache.refresh(&client, &m.url, true, 100, false)).unwrap(), Refresh::Updated);
    assert_eq!(rt.block_on(cache.refresh(&client, &m.url, true, 104, false)).unwrap(), Refresh::Fresh);
    assert_eq!(rt.block_on(cache.refresh(&client, &m.url, true, 105, false)).unwrap(), Refresh::Updated);
}

#[test]
fn env_overrides_apply_only_when_allowed() {
    use fontatlas_gfonts::config::NetConfig;
    let env = |k: &str| match k {
        "FONTATLAS_GF_CATALOG_URL" => Some("http://127.0.0.1:9/c.gz".to_string()),
        "FONTATLAS_GF_RAW_BASE" => Some("http://127.0.0.1:9/raw/".to_string()),
        "FONTATLAS_GF_CATALOG_TTL_SECS" => Some("3".to_string()),
        "FONTATLAS_NET_LOCALONLY" => Some("1".to_string()),
        _ => None,
    };
    let d = NetConfig::from_lookup(true, env);
    assert_eq!((d.catalog_url.as_str(), d.raw_base.as_str(), d.ttl_secs, d.local_only), ("http://127.0.0.1:9/c.gz", "http://127.0.0.1:9/raw", Some(3), true));
    assert_eq!(d.fallback_base, None, "chốt chỉ-loopback: không dự phòng ra mạng thật nếu không chỉ định");
    let with_fb = NetConfig::from_lookup(true, |k| if k == "FONTATLAS_GF_FALLBACK_BASE" { Some("http://127.0.0.1:9/cdn@".into()) } else { None });
    assert_eq!(with_fb.fallback_base.as_deref(), Some("http://127.0.0.1:9/cdn@"));
    assert_eq!(NetConfig::production().fallback_base.as_deref(), Some("https://cdn.jsdelivr.net/gh/google/fonts@"));
    assert_eq!(NetConfig::from_lookup(false, env), NetConfig::production());
}

#[test]
fn an_invalid_catalogue_body_is_refused_and_the_cached_one_is_kept() {
    let dir = tempfile::tempdir().unwrap();
    let cache = CatalogCache::new(dir.path());
    let m = mock();
    let client = fontatlas_gfonts::http::client(true).unwrap();
    let rt = rt();
    rt.block_on(cache.refresh(&client, &m.url, true, 1, false)).unwrap();
    let mut bad = catalog(1);
    bad.families[0].files[0].path = "ofl/../../x".into();
    *m.body.lock().unwrap() = bad.to_gz();
    assert_eq!(rt.block_on(cache.refresh(&client, &m.url, true, 1 + 3 * REFRESH_SECS, true)).unwrap_err(), RefreshError::Invalid);
    assert_eq!(cache.load().unwrap().0.families.len(), 2);
}

#[test]
fn redirects_are_limited_to_github_hosts() {
    use fontatlas_gfonts::http::redirect_host_allowed;
    let ok = |u: &str| redirect_host_allowed(&reqwest::Url::parse(u).unwrap());
    for good in ["https://cdn.jsdelivr.net/gh/google/fonts@x/y", "https://github.com/x", "https://objects.githubusercontent.com/x", "https://raw.githubusercontent.com/x", "https://release-assets.githubusercontent.com/x"] {
        assert!(ok(good), "{good}");
    }
    for bad in ["https://evil.com/x", "https://githubusercontent.com.evil.com/x", "https://notgithub.com/x", "https://github.com.evil.io/x", "https://example.org/x", "https://cdn.jsdelivr.net.evil.com/x", "https://jsdelivr.net/x"] {
        assert!(!ok(bad), "{bad}");
    }
}
