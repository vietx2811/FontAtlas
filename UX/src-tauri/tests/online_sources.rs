//! Online Sources (Google Fonts) trên AppState thật, máy chủ giả 127.0.0.1, font fixture OFL của repo. Không mạng thật.
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::Duration;

use app_lib::dto::gf::{GfQueryDto, GfStateDto};
use app_lib::dto::model::SettingsPatchDto;
use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, gf, settings, sources};
use app_lib::state::{AppDirs, AppState};
use fontatlas_gfonts::build::{BuildOptions, build};
use fontatlas_gfonts::config::NetConfig;

const COMMIT: &str = "47d54ca1ebb14fd864695f1d39dc734f39017c33";
const FIXTURES: &str = "crates/fontatlas-core/tests/fixtures";

struct Mock {
    base: String,
    raw_hits: Arc<AtomicUsize>,
    delay_ms: Arc<AtomicU64>,
    files: Arc<Mutex<HashMap<String, Vec<u8>>>>,
}

fn put(root: &Path, rel: &str, bytes: &[u8]) {
    let p = root.join(rel);
    fs::create_dir_all(p.parent().unwrap()).unwrap();
    fs::write(p, bytes).unwrap();
}

fn pct_decode(s: &str) -> String {
    let b = s.as_bytes();
    let (mut out, mut i) = (Vec::new(), 0);
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            out.push(u8::from_str_radix(&s[i + 1..i + 3], 16).unwrap());
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).unwrap()
}

/// Kho google/fonts giả với hai họ dùng font fixture thật; trả máy chủ phục vụ danh mục + file.
fn mock(repo: &Path) -> Mock {
    for (dir, name, fixture, ps) in [("miltonian", "Miltonian", "miltonian.ttf", "Miltonian-Regular"), ("chonburi", "Chonburi", "chonburi.ttf", "Chonburi-Regular")] {
        let bytes = fs::read(Path::new(FIXTURES).join(fixture)).unwrap();
        put(repo, &format!("ofl/{dir}/METADATA.pb"), format!("name: \"{name}\"\ndesigner: \"A, B\"\nlicense: \"OFL\"\ncategory: \"DISPLAY\"\nfonts {{ style: \"normal\" weight: 400 filename: \"{name}[wght].ttf\" post_script_name: \"{ps}\" full_name: \"{name}\" }}\nsubsets: \"latin\"\nsubsets: \"vietnamese\"\n").as_bytes());
        put(repo, &format!("ofl/{dir}/{name}[wght].ttf"), &bytes);
        put(repo, &format!("ofl/{dir}/OFL.txt"), b"SIL Open Font License");
    }
    let cat = build(&BuildOptions { repo: repo.to_path_buf(), commit: COMMIT.into(), strict: true, previous: None, blob_ids: None }).unwrap().catalog.to_gz();
    let mut files = HashMap::new();
    for e in walk(repo) {
        let rel = e.strip_prefix(repo).unwrap().to_string_lossy().replace('\\', "/");
        if !rel.ends_with("METADATA.pb") {
            files.insert(rel, fs::read(&e).unwrap());
        }
    }
    let files = Arc::new(Mutex::new(files));
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let base = format!("http://127.0.0.1:{}", server.server_addr().to_ip().unwrap().port());
    let (raw_hits, delay_ms) = (Arc::new(AtomicUsize::new(0)), Arc::new(AtomicU64::new(0)));
    let (h, d, f) = (raw_hits.clone(), delay_ms.clone(), files.clone());
    std::thread::spawn(move || {
        for req in server.incoming_requests() {
            let url = req.url().to_string();
            if url == "/cat.gz" {
                let _ = req.respond(tiny_http::Response::from_data(cat.clone()));
            } else if let Some(rest) = url.strip_prefix(&format!("/raw/{COMMIT}/")) {
                h.fetch_add(1, Ordering::SeqCst);
                std::thread::sleep(Duration::from_millis(d.load(Ordering::SeqCst)));
                let body = f.lock().unwrap().get(&pct_decode(rest)).cloned();
                let _ = match body {
                    Some(b) => req.respond(tiny_http::Response::from_data(b)),
                    None => req.respond(tiny_http::Response::empty(404)),
                };
            } else {
                let _ = req.respond(tiny_http::Response::empty(404));
            }
        }
    });
    Mock { base, raw_hits, delay_ms, files }
}

fn walk(p: &Path) -> Vec<std::path::PathBuf> {
    let mut out = Vec::new();
    for e in fs::read_dir(p).unwrap().flatten() {
        if e.path().is_dir() { out.extend(walk(&e.path())) } else { out.push(e.path()) }
    }
    out
}

struct Fx {
    _dir: tempfile::TempDir,
    st: Arc<AppState>,
    mock: Mock,
}

fn fx() -> Fx {
    fx_with(Box::new(NoActivation))
}

fn fx_with(activation: Box<dyn app_lib::services::activation::ActivationApi>) -> Fx {
    let dir = tempfile::tempdir().unwrap();
    let repo = dir.path().join("gf-repo");
    let m = mock(&repo);
    let st = AppState::new(AppDirs::under(&dir.path().join("data")), activation);
    boot::run_boot(&st);
    st.gf.use_net(NetConfig { catalog_url: format!("{}/cat.gz", m.base), raw_base: format!("{}/raw", m.base), ttl_secs: None, local_only: true });
    Fx { _dir: dir, st, mock: m }
}

fn wait<T>(rx: &mpsc::Receiver<T>) -> T {
    rx.recv_timeout(Duration::from_secs(60)).expect("job finished")
}

fn state_of(st: &AppState, fam: &str) -> GfStateDto {
    let q = GfQueryDto { text: Some(fam.into()), ..Default::default() };
    gf::catalog_search(st, &q).unwrap().items.into_iter().find(|i| i.family == fam).unwrap().state
}

#[test]
fn refresh_browse_download_index_and_skip_second_download() {
    let f = fx();
    let st = &f.st;
    assert!(!gf::catalog_status(st).available);
    let s = gf::catalog_refresh(st, false).unwrap();
    assert_eq!((s.available, s.family_count, s.repo_commit.as_deref()), (true, 2, Some(COMMIT)));
    assert!(s.enabled && s.fetched_at.is_some());

    let page = gf::catalog_search(st, &GfQueryDto { vietnamese: true, ..Default::default() }).unwrap();
    assert_eq!((page.total, page.items.len()), (2, 2));
    assert!(page.items.iter().all(|i| i.state == GfStateDto::NotDownloaded && i.style_count == 1 && i.designers == ["A", "B"]));
    let d = gf::family_detail(st, "miltonian").unwrap();
    assert_eq!((d.family.family.as_str(), d.styles.len(), d.catalog_commit.as_str(), d.downloaded_commit), ("Miltonian", 1, COMMIT, None));
    assert!(d.download_bytes > 100_000 && d.styles[0].version.is_some());

    let (tx, rx) = mpsc::channel();
    let task = gf::ensure_family(st, "Miltonian", Some(Box::new(move |r| tx.send(r).unwrap()))).unwrap();
    let keys = wait(&rx).unwrap();
    assert!(!keys.is_empty());
    assert!(st.tasks.list().tasks.iter().all(|t| t.id != task), "việc đã gỡ khỏi khay khi xong");
    let dir = st.dirs.data.join("google-fonts/Miltonian");
    assert!(dir.join("provenance.json").is_file() && dir.join("OFL.txt").is_file() && dir.join("Miltonian[wght].ttf").is_file());
    assert_eq!(state_of(st, "Miltonian"), GfStateDto::Downloaded);
    assert_eq!(state_of(st, "Chonburi"), GfStateDto::NotDownloaded);
    // thư mục tải về không hiện như Local Folder
    assert!(sources::list_sources(st).unwrap().iter().all(|s| s.kind != "google_fonts"));

    // lần hai: đã có đủ file khớp danh mục → không tải lại, vẫn trả face đã lập chỉ mục
    let hits = f.mock.raw_hits.load(Ordering::SeqCst);
    let (tx, rx) = mpsc::channel();
    gf::ensure_family(st, "Miltonian", Some(Box::new(move |r| tx.send(r).unwrap()))).unwrap();
    assert_eq!(wait(&rx).unwrap(), keys);
    assert_eq!(f.mock.raw_hits.load(Ordering::SeqCst), hits);

    // làm mới trong 24 giờ không gọi lại máy chủ; danh mục vẫn đọc được
    gf::catalog_refresh(st, false).unwrap();
}

#[test]
fn sha_mismatch_leaves_nothing_and_unknown_or_disabled_never_touch_the_network() {
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    f.mock.files.lock().unwrap().get_mut("ofl/chonburi/Chonburi[wght].ttf").unwrap()[100] ^= 1;
    let (tx, rx) = mpsc::channel();
    gf::ensure_family(st, "Chonburi", Some(Box::new(move |r| tx.send(r).unwrap()))).unwrap();
    let e = wait(&rx).unwrap_err();
    assert_eq!(e.code(), "sha_mismatch");
    let managed = st.dirs.data.join("google-fonts");
    assert!(!managed.join("Chonburi").exists());
    assert!(fs::read_dir(&managed).map(|d| d.count()).unwrap_or(0) == 0, "không còn thư mục tạm");
    assert_eq!(state_of(st, "Chonburi"), GfStateDto::NotDownloaded);

    assert_eq!(gf::ensure_family(st, "Nope Sans", None).unwrap_err().code(), "not_in_catalog");
    settings::set_settings(st, SettingsPatchDto { online_sources_enabled: Some(false), ..Default::default() }).unwrap();
    let hits = f.mock.raw_hits.load(Ordering::SeqCst);
    assert_eq!(gf::ensure_family(st, "Miltonian", None).unwrap_err().code(), "disabled");
    assert_eq!(gf::catalog_refresh(st, true).unwrap_err().code(), "disabled");
    assert_eq!(f.mock.raw_hits.load(Ordering::SeqCst), hits);
    assert!(!gf::catalog_status(st).enabled && !settings::get_settings(st).unwrap().online_sources_enabled);
}

#[test]
fn concurrent_requests_for_one_family_share_one_download() {
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    f.mock.delay_ms.store(300, Ordering::SeqCst);
    let (tx, rx) = mpsc::channel();
    let tx2 = tx.clone();
    let a = gf::ensure_family(st, "Miltonian", Some(Box::new(move |r| tx.send(r).unwrap()))).unwrap();
    let b = gf::ensure_family(st, "miltonian", Some(Box::new(move |r| tx2.send(r).unwrap()))).unwrap();
    assert_eq!(a, b);
    let (r1, r2) = (wait(&rx).unwrap(), wait(&rx).unwrap());
    assert_eq!(r1, r2);
    assert_eq!(f.mock.raw_hits.load(Ordering::SeqCst), 2, "một font + một giấy phép, không tải đôi");
}

#[test]
fn cancel_stops_the_download_and_cleans_up() {
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    f.mock.delay_ms.store(400, Ordering::SeqCst);
    let (tx, rx) = mpsc::channel();
    gf::ensure_family(st, "Miltonian", Some(Box::new(move |r| tx.send(r).unwrap()))).unwrap();
    assert!(gf::cancel_family(st, "Miltonian"));
    let e = wait(&rx).unwrap_err();
    assert_eq!(e, gf::GfError::Cancelled);
    assert!(fs::read_dir(st.dirs.data.join("google-fonts")).map(|d| d.count()).unwrap_or(0) == 0);
}

// ---------- 06: font thiếu từ broker → tải ngầm → bật → Hoàn tác ----------

mod fallback {
    use super::*;
    use fontatlas_activate::{ActivationError, ActivationReport, ActivationService, FakeEngine};
    use fontatlas_broker::{AutoActivator, EnsureRequest, FontReq, FontStatus, ensure_in_library_with};
    use fontatlas_store::{AutoApp, FaceKey, Store};

    struct ViaState(Arc<AppState>);
    impl AutoActivator for ViaState {
        fn activate_auto(&self, store: &Mutex<Store>, keys: &[FaceKey], app: AutoApp) -> Result<ActivationReport, ActivationError> {
            self.0.activation.activate_auto(store, keys, app)
        }
    }

    fn req(family: &str, miss: Option<bool>) -> EnsureRequest {
        EnsureRequest { v: 1, app: "illustrator".into(), doc: Some("poster.ai".into()), retry: None, fonts: vec![FontReq { family: Some(family.into()), style: Some("Regular".into()), miss, ..Default::default() }] }
    }

    fn ensure(st: &Arc<AppState>, r: &EnsureRequest) -> FontStatus {
        let online = app_lib::services::online::AppOnline(st);
        ensure_in_library_with(&ViaState(st.clone()), st.store().unwrap(), r, Some(&online)).unwrap().results[0].status
    }

    fn log_has(st: &AppState, outcome: &str) -> bool {
        st.with_store(|s| Ok(s.recent_auto_log(20).unwrap())).unwrap().iter().any(|l| l.outcome == outcome)
    }

    fn wait_until(what: &str, f: impl Fn() -> bool) {
        for _ in 0..600 {
            if f() {
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        panic!("quá hạn: {what}");
    }

    #[test]
    fn missing_font_on_google_is_fetched_activated_logged_and_undoable() {
        let f = fx_with(Box::new(ActivationService::new(FakeEngine::new())));
        let st = &f.st;
        gf::catalog_refresh(st, false).unwrap();
        f.mock.delay_ms.store(300, Ordering::SeqCst);

        assert_eq!(ensure(st, &req("Miltonian", None)), FontStatus::Fetching, "có trên Google, thư viện chưa có");
        let t = st.tasks.list().tasks.into_iter().find(|t| t.title_key == "task.gfDownload").expect("việc tải trong khay");
        assert_eq!(t.title_args.get("auto"), Some(&app_lib::dto::tasks::TaskArg::Num(1)), "việc tự động mang auto=1");
        assert_eq!(ensure(st, &req("Chonburi", Some(false))), FontStatus::Missing, "app thấy font rồi (miss=false): không tải");
        assert_eq!(ensure(st, &req("Nope Sans", None)), FontStatus::Missing, "không có trên Google: vẫn thiếu");

        wait_until("log downloaded", || log_has(st, "downloaded"));
        assert!(log_has(st, "fetching"));
        assert_eq!(ensure(st, &req("Miltonian", None)), FontStatus::AlreadyActive, "đã bật ngay sau khi tải");
        assert_eq!(st.online.recent().len(), 1);

        // Hoàn tác = tắt đúng các face vừa bật (không xoá file)
        assert_eq!(app_lib::services::online::undo(st, "miltonian").unwrap(), 1);
        assert_eq!(app_lib::services::online::undo(st, "miltonian").unwrap(), 0, "hoàn tác một lần");
        assert!(st.dirs.data.join("google-fonts/Miltonian/Miltonian[wght].ttf").is_file());
        assert_eq!(ensure(st, &req("Miltonian", None)), FontStatus::Activated, "đã tắt: lần hỏi sau bật lại như font thư viện thường");
    }

    #[test]
    fn online_sources_off_means_no_fetch_and_no_network() {
        let f = fx_with(Box::new(ActivationService::new(FakeEngine::new())));
        let st = &f.st;
        gf::catalog_refresh(st, false).unwrap();
        settings::set_settings(st, SettingsPatchDto { online_sources_enabled: Some(false), ..Default::default() }).unwrap();
        let hits = f.mock.raw_hits.load(Ordering::SeqCst);
        assert_eq!(ensure(st, &req("Miltonian", None)), FontStatus::Missing);
        assert_eq!(f.mock.raw_hits.load(Ordering::SeqCst), hits);
        assert!(st.tasks.list().tasks.is_empty());
    }
}
