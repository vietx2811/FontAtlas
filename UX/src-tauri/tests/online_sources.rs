//! Online Sources (Google Fonts) trên AppState thật, máy chủ giả 127.0.0.1, font fixture OFL của repo. Không mạng thật.
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::Duration;

use app_lib::dto::gf::{GfSearchDto, GfStateDto};
use app_lib::services::gf::EnsureOpts;
use app_lib::dto::model::SettingsPatchDto;
use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, gf, library_home, settings, sources};
use app_lib::state::{AppDirs, AppState};
use fontatlas_gfonts::build::{BuildOptions, build};
use fontatlas_gfonts::config::NetConfig;

const COMMIT: &str = "47d54ca1ebb14fd864695f1d39dc734f39017c33";
const FIXTURES: &str = "crates/fontatlas-core/tests/fixtures";

struct Mock {
    base: String,
    raw_hits: Arc<AtomicUsize>,
    delay_ms: Arc<AtomicU64>,
    /// ≠ 0: nguồn chính (/raw) trả mã này; dự phòng (/cdn@) vẫn phục vụ.
    raw_fail: Arc<AtomicU64>,
    cdn_hits: Arc<AtomicUsize>,
    files: Arc<Mutex<HashMap<String, Vec<u8>>>>,
    cat: Arc<Mutex<Vec<u8>>>,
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
    let cat = Arc::new(Mutex::new(build(&BuildOptions { repo: repo.to_path_buf(), commit: COMMIT.into(), strict: true, previous: None, blob_ids: None }).unwrap().catalog.to_gz()));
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
    let (raw_fail, cdn_hits) = (Arc::new(AtomicU64::new(0)), Arc::new(AtomicUsize::new(0)));
    let (h, d, f, c, rf, ch) = (raw_hits.clone(), delay_ms.clone(), files.clone(), cat.clone(), raw_fail.clone(), cdn_hits.clone());
    std::thread::spawn(move || {
        for req in server.incoming_requests() {
            let url = req.url().to_string();
            if url == "/cat.gz" {
                let _ = req.respond(tiny_http::Response::from_data(c.lock().unwrap().clone()));
            } else if let Some(rest) = url.strip_prefix(&format!("/cdn@{COMMIT}/")) {
                ch.fetch_add(1, Ordering::SeqCst);
                let body = f.lock().unwrap().get(&pct_decode(rest)).cloned();
                let _ = match body {
                    Some(b) => req.respond(tiny_http::Response::from_data(b)),
                    None => req.respond(tiny_http::Response::empty(404)),
                };
            } else if let Some(rest) = url.strip_prefix(&format!("/raw/{COMMIT}/")) {
                h.fetch_add(1, Ordering::SeqCst);
                let fail = rf.load(Ordering::SeqCst);
                if fail != 0 {
                    let _ = req.respond(tiny_http::Response::empty(fail as u16));
                    continue;
                }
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
    Mock { base, raw_hits, delay_ms, raw_fail, cdn_hits, files, cat }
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
    repo: std::path::PathBuf,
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
    st.gf.use_net(NetConfig { catalog_url: format!("{}/cat.gz", m.base), raw_base: format!("{}/raw", m.base), fallback_base: Some(format!("{}/cdn@", m.base)), ttl_secs: None, local_only: true, tags_url: None });
    st.gf.use_trash_dir(dir.path().join("fake-trash"));
    Fx { _dir: dir, repo, st, mock: m }
}

fn wait<T>(rx: &mpsc::Receiver<T>) -> T {
    rx.recv_timeout(Duration::from_secs(60)).expect("job finished")
}

fn state_of(st: &AppState, fam: &str) -> GfStateDto {
    let q = GfSearchDto { query: Some(fam.into()), ..Default::default() };
    gf::catalog_search(st, &q).unwrap().items.into_iter().find(|i| i.family == fam).unwrap().state
}

#[test]
fn refresh_browse_download_index_and_skip_second_download() {
    let f = fx();
    let st = &f.st;
    assert!(!gf::catalog_status(st).available);
    let s = gf::catalog_refresh(st, false).unwrap();
    assert_eq!((s.available, s.family_count, s.repo_commit.as_deref()), (true, 2, Some(COMMIT)));
    assert!(s.enabled && !s.offline && s.fetched_at.is_some_and(|t| t > 1_000_000_000_000));

    let page = gf::catalog_search(st, &GfSearchDto { vietnamese: true, ..Default::default() }).unwrap();
    assert_eq!((page.total, page.items.len()), (2, 2));
    assert!(page.items.iter().all(|i| i.state == GfStateDto::NotDownloaded && i.style_count == 1 && i.designers == ["A", "B"] && i.category == "display" && i.license == "OFL"));
    let d = gf::family_detail(st, "miltonian").unwrap();
    assert_eq!((d.family.as_str(), d.styles.len(), d.catalog_commit.as_str(), d.provenance.is_none()), ("Miltonian", 1, COMMIT, true));
    assert!(d.download_bytes > 100_000 && d.styles[0].version.is_some());

    let (tx, rx) = mpsc::channel();
    let task = gf::ensure_family(st, "Miltonian", EnsureOpts::default(), Some(Box::new(move |r| tx.send(r).unwrap()))).unwrap();
    let keys = wait(&rx).unwrap();
    assert!(!keys.is_empty());
    assert!(st.tasks.list().tasks.iter().all(|t| t.id != task), "việc đã gỡ khỏi khay khi xong");
    let dir = st.dirs.data.join("Library/Miltonian");
    assert!(dir.join("provenance.json").is_file() && dir.join("OFL.txt").is_file() && dir.join("Miltonian[wght].ttf").is_file());
    assert_eq!(state_of(st, "Miltonian"), GfStateDto::Downloaded);
    assert_eq!(state_of(st, "Chonburi"), GfStateDto::NotDownloaded);
    // thư mục tải về không hiện như Local Folder
    assert!(sources::list_sources(st).unwrap().iter().all(|s| s.kind != "google_fonts"));

    // lần hai: đã có đủ file khớp danh mục → không tải lại, vẫn trả face đã lập chỉ mục
    let hits = f.mock.raw_hits.load(Ordering::SeqCst);
    let (tx, rx) = mpsc::channel();
    gf::ensure_family(st, "Miltonian", EnsureOpts::default(), Some(Box::new(move |r| tx.send(r).unwrap()))).unwrap();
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
    gf::ensure_family(st, "Chonburi", EnsureOpts::default(), Some(Box::new(move |r| tx.send(r).unwrap()))).unwrap();
    let e = wait(&rx).unwrap_err();
    assert_eq!(e.code(), "sha_mismatch");
    let managed = st.dirs.data.join("Library");
    assert!(!managed.join("Chonburi").exists());
    assert!(fs::read_dir(&managed).map(|d| d.count()).unwrap_or(0) == 0, "không còn thư mục tạm");
    assert_eq!(state_of(st, "Chonburi"), GfStateDto::NotDownloaded);

    assert_eq!(gf::ensure_family(st, "Nope Sans", EnsureOpts::default(), None).unwrap_err().code(), "not_in_catalog");
    settings::set_settings(st, SettingsPatchDto { online_sources_enabled: Some(false), ..Default::default() }).unwrap();
    let hits = f.mock.raw_hits.load(Ordering::SeqCst);
    assert_eq!(gf::ensure_family(st, "Miltonian", EnsureOpts::default(), None).unwrap_err().code(), "disabled");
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
    let a = gf::ensure_family(st, "Miltonian", EnsureOpts::default(), Some(Box::new(move |r| tx.send(r).unwrap()))).unwrap();
    let b = gf::ensure_family(st, "miltonian", EnsureOpts::default(), Some(Box::new(move |r| tx2.send(r).unwrap()))).unwrap();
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
    gf::ensure_family(st, "Miltonian", EnsureOpts::default(), Some(Box::new(move |r| tx.send(r).unwrap()))).unwrap();
    assert!(gf::cancel_family(st, "Miltonian"));
    let e = wait(&rx).unwrap_err();
    assert_eq!(e, gf::GfError::Cancelled);
    assert!(fs::read_dir(st.dirs.data.join("Library")).map(|d| d.count()).unwrap_or(0) == 0);
}

/// Tên các mục trong Thùng rác THẬT của máy (chỉ đọc), để chứng minh test không ghi vào đó.
fn real_trash_names() -> std::collections::BTreeSet<String> {
    let home = std::env::var_os("HOME").map(std::path::PathBuf::from).unwrap_or_default();
    fs::read_dir(home.join(".Trash")).map(|d| d.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect()).unwrap_or_default()
}

fn family_row(st: &AppState, fam: &str) -> app_lib::dto::gf::GfFamilyDto {
    let q = GfSearchDto { query: Some(fam.into()), ..Default::default() };
    gf::catalog_search(st, &q).unwrap().items.into_iter().find(|i| i.family == fam).unwrap()
}

fn update_flag(st: &AppState, fam: &str) -> bool {
    family_row(st, fam).update_available
}

fn download(st: &Arc<AppState>, fam: &str, opts: EnsureOpts) -> Vec<fontatlas_store::FaceKey> {
    let (tx, rx) = mpsc::channel();
    gf::ensure_family(st, fam, opts, Some(Box::new(move |r| tx.send(r).unwrap()))).unwrap();
    wait(&rx).unwrap()
}

#[test]
fn search_filters_sorting_lookup_adobe_and_folder_info() {
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    let q = |f: &dyn Fn(&mut GfSearchDto)| {
        let mut q = GfSearchDto::default();
        f(&mut q);
        gf::catalog_search(st, &q).unwrap()
    };
    assert_eq!(q(&|q| q.category = vec!["display".into(), "serif".into()]).total, 2);
    assert_eq!(q(&|q| q.category = vec!["serif".into()]).total, 0);
    assert_eq!(q(&|q| q.state = vec![GfStateDto::Downloaded, GfStateDto::Active]).total, 0);
    assert_eq!(q(&|q| q.state = vec![GfStateDto::NotDownloaded]).total, 2);
    assert_eq!(q(&|q| q.sort = Some("dateAdded".into())).items.len(), 2);
    assert_eq!(q(&|q| { q.limit = Some(1); q.offset = 1 }).items.len(), 1);

    let hit = gf::lookup(st, Some("Miltonian-Regular"), None).unwrap().unwrap();
    assert_eq!((hit.family.as_str(), hit.faces.len()), ("Miltonian", 1));
    assert!(gf::lookup(st, None, Some("chonburi")).unwrap().is_some() && gf::lookup(st, Some("Nope-Bold"), Some("Nope")).unwrap().is_none());

    assert!(gf::adobe_list(st).is_empty());
    st.gf.set_adobe_provider(Box::new(|| {
        let font = |ps: &str, fam: &str, style: &str| gf::AdobeFont { postscript_name: ps.into(), family: fam.into(), style: style.into() };
        Some(vec![font("Acumin-Bold", "Acumin", "Bold"), font("Acumin-Regular", "Acumin", "Regular"), font("Adobe-Caslon", "Adobe Caslon", "Regular")])
    }));
    gf::adobe_refresh(st);
    let a = gf::adobe_list(st);
    assert_eq!(a.iter().map(|x| x.family.as_str()).collect::<Vec<_>>(), ["Acumin", "Adobe Caslon"]);
    assert_eq!(a[0].styles.iter().map(|s| s.post_script_name.as_str()).collect::<Vec<_>>(), ["Acumin-Bold", "Acumin-Regular"]);

    let m = gf::managed_folder(st);
    assert!(m.writable && m.path.ends_with("Library") && m.size_bytes == 0);
    settings::set_settings(st, SettingsPatchDto { online_sources_enabled: Some(false), ..Default::default() }).unwrap();
    assert_eq!(gf::lookup(st, Some("Miltonian-Regular"), None).unwrap_err().code(), "disabled");
}

#[test]
fn preview_goes_to_its_own_cache_and_never_into_the_library() {
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    let r = gf::preview_fetch(st, &["Miltonian".into(), "Nope".into()]).unwrap();
    assert_eq!(r[1].url, "");
    assert!(r[0].url.ends_with("_0.font") && r[0].url.len() == 64 + 7);
    let uri = format!("fontatlas-font://localhost/{}", r[0].url);
    let http = gf::serve_preview_font(st, &uri, Some("tauri://localhost")).unwrap();
    assert_eq!((http.status, http.content_type, http.allow_origin.as_deref()), (200, "font/ttf", Some("tauri://localhost")));
    assert!(http.body.len() > 100_000);
    assert!(gf::serve_preview_font(st, &format!("fontatlas-font://localhost/{}_0.font", "0".repeat(64)), None).is_none());
    // không vào thư viện, không có thư mục tải về
    assert_eq!(state_of(st, "Miltonian"), GfStateDto::NotDownloaded);
    assert!(!st.dirs.data.join("Library/Miltonian").exists());
    let hits = f.mock.raw_hits.load(Ordering::SeqCst);
    gf::preview_fetch(st, &["Miltonian".into()]).unwrap();
    assert_eq!(f.mock.raw_hits.load(Ordering::SeqCst), hits, "lần hai dùng cache");
    gf::preview_cache_clear(st);
    assert!(gf::serve_preview_font(st, &uri, None).is_none());
}

#[cfg(target_os = "macos")]
#[test]
fn remove_goes_to_trash_and_undo_restores_then_update_swaps_in_the_new_version() {
    let trash_before = real_trash_names();
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    let keys = download(st, "Miltonian", EnsureOpts::default());
    let dir = st.dirs.data.join("Library/Miltonian");
    assert_eq!(gf::remove_download(st, "Nope").unwrap_err().code(), "not_downloaded");

    let r = gf::remove_download(st, "Miltonian").unwrap();
    assert_eq!(r.trashed, 3);
    assert!(!dir.join("Miltonian[wght].ttf").exists());
    assert_eq!(state_of(st, "Miltonian"), GfStateDto::NotDownloaded);
    gf::undo_remove(st, &r.undo_token).unwrap();
    assert_eq!(gf::undo_remove(st, &r.undo_token).unwrap_err().code(), "bad_token");
    assert!(dir.join("Miltonian[wght].ttf").is_file() && dir.join("provenance.json").is_file());
    assert_eq!(state_of(st, "Miltonian"), GfStateDto::Downloaded);

    // phiên bản mới trong danh mục: file đổi byte → sha mới
    let rel = "ofl/miltonian/Miltonian[wght].ttf";
    let mut bytes = fs::read(f.repo.join(rel)).unwrap();
    let last = bytes.len() - 1;
    bytes[last] ^= 0xFF;
    fs::write(f.repo.join(rel), &bytes).unwrap();
    f.mock.files.lock().unwrap().insert(rel.into(), bytes.clone());
    *f.mock.cat.lock().unwrap() = build(&BuildOptions { repo: f.repo.clone(), commit: COMMIT.into(), strict: true, previous: None, blob_ids: None }).unwrap().catalog.to_gz();
    gf::catalog_refresh(st, true).unwrap();
    assert_eq!(state_of(st, "Miltonian"), GfStateDto::Downloaded, "state không đổi vì có bản mới");
    assert!(update_flag(st, "Miltonian"));
    assert_eq!(gf::updates_list(st).unwrap().iter().map(|u| u.family.as_str()).collect::<Vec<_>>(), ["Miltonian"]);
    assert_eq!(gf::update_family(st, "Chonburi").unwrap_err().code(), "not_downloaded");

    let new_keys = download(st, "Miltonian", EnsureOpts { update: true, ..Default::default() });
    assert_ne!(new_keys, keys, "file đổi nội dung → face mới");
    assert_eq!(fs::read(dir.join("Miltonian[wght].ttf")).unwrap(), bytes);
    assert_eq!(state_of(st, "Miltonian"), GfStateDto::Downloaded);
    assert!(gf::updates_list(st).unwrap().is_empty());
    let leftovers: Vec<_> = fs::read_dir(st.dirs.data.join("Library")).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    assert_eq!(leftovers, ["Miltonian"], "không còn thư mục tạm/.old");
    // bản cũ nằm trong thư mục Thùng rác GIẢ (3 file); Thùng rác thật không có mục mới
    assert_eq!(fs::read_dir(f._dir.path().join("fake-trash")).unwrap().count(), 3);
    assert_eq!(real_trash_names(), trash_before, "test không được ghi vào ~/.Trash");
}

// ---------- H1: Library và họ Google dùng chung `<Họ>/` ----------

fn trash_names(f: &Fx) -> Vec<String> {
    fs::read_dir(f._dir.path().join("fake-trash")).map(|d| d.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect()).unwrap_or_default()
}

#[test]
fn google_remove_undo_and_update_never_touch_the_users_own_files_in_the_same_family_folder() {
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    download(st, "Miltonian", EnsureOpts::default());
    let dir = st.dirs.data.join("Library/Miltonian");
    fs::write(dir.join("mine.ttf"), b"font cua toi").unwrap();
    fs::write(dir.join("ghi-chu.txt"), b"ghi chu").unwrap();

    let r = gf::remove_download(st, "Miltonian").unwrap();
    assert_eq!(r.trashed, 3, "chỉ file Google");
    assert!(dir.join("mine.ttf").is_file() && dir.join("ghi-chu.txt").is_file(), "file của người dùng ở lại, thư mục ở lại");
    assert!(!dir.join("Miltonian[wght].ttf").exists());
    assert!(!trash_names(&f).iter().any(|n| n.contains("mine") || n.contains("ghi-chu")));
    gf::undo_remove(st, &r.undo_token).unwrap();
    assert!(dir.join("Miltonian[wght].ttf").is_file() && dir.join("mine.ttf").is_file());

    // cập nhật: đổi byte trong danh mục
    let rel = "ofl/miltonian/Miltonian[wght].ttf";
    let mut bytes = fs::read(f.repo.join(rel)).unwrap();
    let last = bytes.len() - 1;
    bytes[last] ^= 0xFF;
    fs::write(f.repo.join(rel), &bytes).unwrap();
    f.mock.files.lock().unwrap().insert(rel.into(), bytes.clone());
    *f.mock.cat.lock().unwrap() = build(&BuildOptions { repo: f.repo.clone(), commit: COMMIT.into(), strict: true, previous: None, blob_ids: None }).unwrap().catalog.to_gz();
    gf::catalog_refresh(st, true).unwrap();
    download(st, "Miltonian", EnsureOpts { update: true, ..Default::default() });
    assert_eq!(fs::read(dir.join("Miltonian[wght].ttf")).unwrap(), bytes);
    assert_eq!(fs::read(dir.join("mine.ttf")).unwrap(), b"font cua toi");
    assert_eq!(fs::read(dir.join("ghi-chu.txt")).unwrap(), b"ghi chu");
    assert!(!trash_names(&f).iter().any(|n| n.contains("mine") || n.contains("ghi-chu")));
    let top: Vec<_> = fs::read_dir(st.dirs.data.join("Library")).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    assert_eq!(top, ["Miltonian"], "không còn .old/.staging");
}

#[test]
fn a_fresh_google_download_merges_into_an_existing_family_folder_or_uses_its_own_on_a_name_clash() {
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    let lib = st.dirs.data.join("Library");
    // (1) thư mục họ đã có file của người dùng, không trùng tên → gộp vào, không đè, không "exists_unmanaged"
    fs::create_dir_all(lib.join("Miltonian")).unwrap();
    fs::write(lib.join("Miltonian/mine.ttf"), b"font cua toi").unwrap();
    download(st, "Miltonian", EnsureOpts::default());
    assert_eq!(state_of(st, "Miltonian"), GfStateDto::Downloaded);
    assert!(lib.join("Miltonian/Miltonian[wght].ttf").is_file() && lib.join("Miltonian/provenance.json").is_file());
    assert_eq!(fs::read(lib.join("Miltonian/mine.ttf")).unwrap(), b"font cua toi");
    gf::remove_download(st, "Miltonian").unwrap();
    assert_eq!(fs::read(lib.join("Miltonian/mine.ttf")).unwrap(), b"font cua toi");

    // (2) file của người dùng TRÙNG TÊN với file Google → Google dùng thư mục riêng, file người dùng nguyên vẹn
    fs::create_dir_all(lib.join("Chonburi")).unwrap();
    let theirs = "Chonburi[wght].ttf";
    fs::write(lib.join("Chonburi").join(theirs), b"ban cua toi").unwrap();
    download(st, "Chonburi", EnsureOpts::default());
    assert_eq!(state_of(st, "Chonburi"), GfStateDto::Downloaded);
    assert_eq!(fs::read(lib.join("Chonburi").join(theirs)).unwrap(), b"ban cua toi");
    assert!(lib.join("Chonburi (Google Fonts)/provenance.json").is_file());
}

fn wait_task_gone(st: &AppState, id: &str) {
    for _ in 0..600 {
        if st.tasks.list().tasks.iter().all(|t| t.id != id) {
            return;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    panic!("việc {id} chưa xong");
}

#[test]
fn changing_the_managed_folder_moves_downloads_and_re_registers_them() {
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    let keys = download(st, "Miltonian", EnsureOpts::default());
    // gốc Library lưu dạng chuẩn hoá (symlink /var → /private/var…)
    let dest = library_home::canonical(&f._dir.path().join("elsewhere/fonts")).unwrap();
    let old = st.dirs.data.join("Library");

    // đường tương đối, và thư mục lồng trong/chứa thư mục hiện tại đều bị từ chối
    for bad in ["relative/path".to_string(), old.join("Miltonian").to_string_lossy().into_owned(), f._dir.path().to_string_lossy().into_owned()] {
        assert!(gf::managed_folder_change(st, &bad, true).is_err(), "{bad}");
    }
    assert_eq!(gf::managed_folder_change(st, &old.to_string_lossy(), true).unwrap(), "", "cùng thư mục: không làm gì");

    let id = gf::managed_folder_change(st, &dest.to_string_lossy(), true).unwrap();
    wait_task_gone(st, &id);
    let m = gf::managed_folder(st);
    assert_eq!(m.path, dest.to_string_lossy());
    assert!(m.writable && m.size_bytes > 100_000);
    assert!(dest.join("Miltonian/Miltonian[wght].ttf").is_file() && !old.join("Miltonian").exists());
    assert_eq!(state_of(st, "Miltonian"), GfStateDto::Downloaded);
    assert_eq!(settings::get_settings(st).unwrap().gf_managed_dir, dest.to_string_lossy());
    // cùng face (hash không đổi), nay ở đường dẫn mới; không còn nguồn thư mục cũ
    let faces = st.with_store(|s| Ok(s.faces_at(&[dest.join("Miltonian/Miltonian[wght].ttf").to_string_lossy().into_owned()], &[])?)).unwrap();
    assert_eq!(faces.into_iter().map(|(_, k)| k).collect::<Vec<_>>(), keys);
    let srcs = sources::list_sources(st).unwrap();
    assert_eq!(srcs.len(), 1, "chỉ còn nguồn Thư viện, ở đường dẫn mới");
    assert_eq!((srcs[0].kind.as_str(), srcs[0].path.as_deref()), ("library", dest.to_str()));

    // tải họ khác: vào thư mục mới
    download(st, "Chonburi", EnsureOpts::default());
    assert!(dest.join("Chonburi/provenance.json").is_file());

    // đổi lần nữa KHÔNG chuyển: bản đã tải ở lại chỗ cũ, rời khỏi trạng thái "đã tải"
    let third = f._dir.path().join("third");
    let id = gf::managed_folder_change(st, &third.to_string_lossy(), false).unwrap();
    wait_task_gone(st, &id);
    assert_eq!(state_of(st, "Miltonian"), GfStateDto::NotDownloaded);
    assert!(dest.join("Miltonian/Miltonian[wght].ttf").is_file(), "file không bị đụng");
}

// ---------- Library M1: thư mục tải Google cũ → Thư viện ----------

fn library_sources(st: &AppState) -> Vec<(i64, Option<String>)> {
    st.with_user(|u| Ok(u.sources()?.into_iter().filter(|s| s.kind == fontatlas_store::SourceKind::Library).map(|s| (s.id, s.path)).collect())).unwrap()
}

/// Dựng lại cảnh "trước Thư viện": họ đã tải nằm ở `legacy`, không còn nguồn nào, khoá gốc Thư viện chưa đặt.
fn make_legacy(st: &Arc<AppState>, legacy: &Path) {
    let root = library_home::root(st);
    fs::create_dir_all(legacy).unwrap();
    for e in fs::read_dir(&root).unwrap().flatten() {
        if e.path().join("provenance.json").is_file() {
            fs::rename(e.path(), legacy.join(e.file_name())).unwrap();
        }
    }
    for (id, _) in library_sources(st) {
        st.with_store(|s| Ok(s.remove_source(id)?)).unwrap();
    }
    st.with_user(|u| Ok(u.set_setting(library_home::SETTING_ROOT, "")?)).unwrap();
}

#[test]
fn boot_creates_the_library_source_once_and_lists_it_first() {
    let f = fx();
    let st = &f.st;
    library_home::on_boot(st);
    library_home::on_boot(st);
    let root = st.dirs.data.join("Library");
    assert!(root.is_dir());
    assert_eq!(library_sources(st), vec![(library_sources(st)[0].0, Some(root.to_string_lossy().into_owned()))]);
    let list = sources::list_sources(st).unwrap();
    assert_eq!(list[0].kind, "library");
    assert!(sources::remove_source(st, list[0].id).is_err(), "Thư viện không gỡ được");
}

#[test]
fn the_old_default_google_folder_moves_into_the_library_on_boot() {
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    let keys = download(st, "Miltonian", EnsureOpts::default());
    let legacy = st.dirs.data.join("google-fonts");
    make_legacy(st, &legacy);
    assert!(legacy.join("Miltonian/provenance.json").is_file());

    library_home::on_boot(st);
    // việc chuyển chạy nền trong khay: chờ tới khi họ đã sang Thư viện và khay rỗng
    for _ in 0..600 {
        if !legacy.join("Miltonian").exists() && st.tasks.list().tasks.is_empty() && state_of(st, "Miltonian") == GfStateDto::Downloaded {
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    let root = st.dirs.data.join("Library");
    assert!(root.join("Miltonian/Miltonian[wght].ttf").is_file() && !legacy.join("Miltonian").exists());
    assert_eq!(state_of(st, "Miltonian"), GfStateDto::Downloaded);
    assert_eq!(library_sources(st).len(), 1);
    let loc = st.with_store(|s| Ok(s.library_location(&keys[0].hash)?)).unwrap();
    assert_eq!(loc.as_deref(), Some(root.join("Miltonian/Miltonian[wght].ttf").as_path()));
    // lần mở sau: không còn gì để chuyển
    library_home::on_boot(st);
    assert_eq!(library_sources(st).len(), 1);
}

#[test]
fn a_custom_google_folder_becomes_the_library_without_copying() {
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    let keys = download(st, "Miltonian", EnsureOpts::default());
    let custom = f._dir.path().join("my-google");
    make_legacy(st, &custom);
    // thư mục riêng còn chứa thứ không phải họ Google: phải giữ nguyên từng byte, không đổi tên
    fs::write(custom.join("ghi-chu.txt"), b"x").unwrap();
    fs::create_dir_all(custom.join("Khac")).unwrap();
    fs::write(custom.join("Khac/a.bin"), b"y").unwrap();
    st.with_user(|u| Ok(u.set_setting(gf::LEGACY_SETTING_MANAGED_DIR, &custom.to_string_lossy())?)).unwrap();

    library_home::on_boot(st);
    assert_eq!(library_home::root(st), custom);
    assert!(custom.join("Miltonian/Miltonian[wght].ttf").is_file(), "không chép, không chuyển");
    assert_eq!(fs::read(custom.join("ghi-chu.txt")).unwrap(), b"x");
    assert_eq!(fs::read(custom.join("Khac/a.bin")).unwrap(), b"y");
    let mut names: Vec<_> = fs::read_dir(&custom).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    names.sort();
    assert_eq!(names, vec!["Khac", "Miltonian", "ghi-chu.txt"]);
    assert_eq!(library_sources(st).len(), 1);
    assert_eq!(library_sources(st)[0].1.as_deref(), custom.to_str());
    assert_eq!(state_of(st, "Miltonian"), GfStateDto::Downloaded);
    let loc = st.with_store(|s| Ok(s.library_location(&keys[0].hash)?)).unwrap();
    assert!(loc.is_some());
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
        assert!(st.dirs.data.join("Library/Miltonian/Miltonian[wght].ttf").is_file());
        assert_eq!(ensure(st, &req("Miltonian", None)), FontStatus::Activated, "đã tắt: lần hỏi sau bật lại như font thư viện thường");
    }

    #[test]
    fn ensure_before_the_catalogue_is_loaded_refreshes_then_downloads_and_activates_on_its_own() {
        let f = fx_with(Box::new(ActivationService::new(FakeEngine::new())));
        let st = &f.st;
        assert!(gf::index(st).is_none());
        // plugin hỏi khi chưa có danh mục: trả "đang tải", làm mới nền rồi TỰ tải + bật — plugin không phải hỏi lại
        assert_eq!(ensure(st, &req("Miltonian", None)), FontStatus::Fetching);
        wait_until("tự tải + bật xong không cần hỏi lại", || log_has(st, "downloaded"));
        assert_eq!(state_of(st, "Miltonian"), GfStateDto::Active);
        assert_eq!(ensure(st, &req("Miltonian", None)), FontStatus::AlreadyActive);
        // không có tài liệu (không thể hỏi lại) thì không đoán: vẫn Missing
        let f2 = fx_with(Box::new(ActivationService::new(FakeEngine::new())));
        let mut r = req("Miltonian", None);
        r.doc = None;
        assert_eq!(ensure(&f2.st, &r), FontStatus::Missing);
    }

    #[test]
    fn ensure_with_no_catalogue_and_no_network_logs_offline_instead_of_hanging() {
        let f = fx_with(Box::new(ActivationService::new(FakeEngine::new())));
        let st = &f.st;
        // máy chủ danh mục không tồn tại
        let dead = { let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap(); format!("http://127.0.0.1:{}", l.local_addr().unwrap().port()) };
        let st2 = AppState::new(AppDirs::under(&f._dir.path().join("data2")), Box::new(ActivationService::new(FakeEngine::new())));
        boot::run_boot(&st2);
        st2.gf.use_net(NetConfig { catalog_url: format!("{dead}/cat.gz"), raw_base: format!("{dead}/raw"), fallback_base: None, ttl_secs: None, local_only: true, tags_url: None });
        let _ = st;
        assert_eq!(ensure(&st2, &req("Miltonian", None)), FontStatus::Fetching);
        wait_until("ghi nhận offline", || log_has(&st2, "offline"));
    }

    #[test]
    fn one_document_runs_one_download_wave_at_a_time() {
        let f = fx_with(Box::new(ActivationService::new(FakeEngine::new())));
        let st = &f.st;
        gf::catalog_refresh(st, false).unwrap();
        f.mock.delay_ms.store(300, Ordering::SeqCst);
        assert_eq!(ensure(st, &req("Miltonian", None)), FontStatus::Fetching);
        // cùng tài liệu, họ khác, lượt trước chưa xong: chưa mở việc mới
        assert_eq!(ensure(st, &req("Chonburi", None)), FontStatus::Missing);
        assert!(!gf::is_fetching(st, "Chonburi"));
        // họ đang tải thì vẫn báo Fetching
        assert_eq!(ensure(st, &req("Miltonian", None)), FontStatus::Fetching);
        wait_until("xong lượt đầu", || log_has(st, "downloaded"));
        wait_until("hết việc đang chạy", || !gf::is_fetching(st, "Miltonian"));
        assert_eq!(ensure(st, &req("Chonburi", None)), FontStatus::Fetching, "lượt sau mở được");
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

    #[test]
    fn resolve_missing_downloads_via_gf_adapters_and_local_index_ignores_the_managed_folder() {
        use app_lib::services::online::{GfOnline, LibraryLocal};
        use fontatlas_activate::{LocalIndex, MissingFont, OnlineResolution, ResolveOptions, resolve_missing};
        let f = fx_with(Box::new(ActivationService::new(FakeEngine::new())));
        let st = &f.st;
        gf::catalog_refresh(st, false).unwrap();
        let act = |k: &[FaceKey]| st.activation.activate_faces(st.store().unwrap(), k, None, fontatlas_activate::ConflictPolicy::Ask, &mut |_| {});
        let miss = |fam: &str| MissingFont { family: Some(fam.into()), ..Default::default() };
        let out = resolve_missing(ResolveOptions { online_enabled: true }, &GfOnline(st), &LibraryLocal(st), &act, &[miss("Miltonian"), miss("Nope Sans")]);
        match &out[0] {
            OnlineResolution::Downloaded { family, faces, undo } => assert_eq!((family.as_str(), faces.is_empty(), undo.len()), ("Miltonian", false, faces.len())),
            other => panic!("{other:?}"),
        }
        assert!(matches!(out[1], OnlineResolution::NotFound { .. }));
        // font vừa tải nằm ở thư mục tải về của Google: KHÔNG được coi là bản Local Folder
        let ps: String = st.with_store(|s| Ok(s.conn().query_row("SELECT postscript_name FROM faces LIMIT 1", [], |r| r.get(0)).unwrap())).unwrap();
        assert!(LibraryLocal(st).find(&ps, "").is_none());
        // thêm một Local Folder chứa cùng PostScript name → tìm thấy
        let local = f._dir.path().join("local-fonts");
        fs::create_dir_all(&local).unwrap();
        fs::copy(Path::new(FIXTURES).join("chonburi.ttf"), local.join("c.ttf")).unwrap();
        sources::add_source(st, &local.to_string_lossy()).unwrap();
        assert!(st.scans.wait_idle(Duration::from_secs(60)));
        let lps: String = st.with_store(|s| Ok(s.conn().query_row("SELECT f.postscript_name FROM faces f JOIN files fi ON fi.file_id=f.file_id JOIN file_locations l ON l.file_id=fi.file_id WHERE l.path LIKE ?1", [format!("{}%", local.to_string_lossy())], |r| r.get(0)).unwrap())).unwrap();
        assert!(LibraryLocal(st).find(&lps, "").is_some());
    }

    #[test]
    fn download_with_activate_on_an_already_downloaded_family_makes_no_request_and_only_activates() {
        let f = fx_with(Box::new(ActivationService::new(FakeEngine::new())));
        let st = &f.st;
        gf::catalog_refresh(st, false).unwrap();
        download(st, "Miltonian", EnsureOpts::default());
        assert_eq!(state_of(st, "Miltonian"), GfStateDto::Downloaded);
        // gỡ rồi hoàn tác (luồng "Hoàn tác khi gỡ họ đang bật")
        let r = gf::remove_download(st, "Miltonian").unwrap();
        gf::undo_remove(st, &r.undo_token).unwrap();
        let hits = f.mock.raw_hits.load(Ordering::SeqCst);
        let task = gf::gf_download(st, "Miltonian", true, false).unwrap();
        wait_task_gone(st, &task);
        assert_eq!(f.mock.raw_hits.load(Ordering::SeqCst), hits, "không có yêu cầu mạng nào");
        wait_until("họ được bật", || state_of(st, "Miltonian") == GfStateDto::Active);
        // đang bật thì không gỡ bản tải được; tắt rồi gỡ được
        assert_eq!(gf::remove_download(st, "Miltonian").unwrap_err().code(), "active");
        gf::deactivate_family(st, "Miltonian").unwrap();
        assert_eq!(state_of(st, "Miltonian"), GfStateDto::Downloaded);
        assert!(gf::remove_download(st, "Miltonian").is_ok());
    }
}

#[test]
fn app_wide_trash_goes_to_the_simulated_folder_in_private_runs() {
    let trash_before = real_trash_names();
    let f = fx();
    let st = &f.st;
    let file = f._dir.path().join("victim.ttf");
    fs::write(&file, b"font-bytes").unwrap();
    let dest = app_lib::trash::trash_for(st, &file).unwrap();
    assert!(!file.exists() && dest.starts_with(f._dir.path().join("fake-trash")), "{dest:?}");
    assert_eq!(fs::read(&dest).unwrap(), b"font-bytes", "đường dẫn trả về dùng để Hoàn tác");
    assert!(app_lib::trash::trash_for(st, &file).is_err(), "file không còn: lỗi, không tạo gì");
    // không tiêm thư mục: chạy riêng tư (test/debug) vẫn đi vào <data>/trash-sim, không phải Thùng rác thật
    let g = {
        let dir = tempfile::tempdir().unwrap();
        let st = AppState::new(AppDirs::under(&dir.path().join("data")), Box::new(NoActivation));
        (dir, st)
    };
    let f2 = g.0.path().join("v2.ttf");
    fs::write(&f2, b"x").unwrap();
    let d2 = app_lib::trash::trash_for(&g.1, &f2).unwrap();
    assert!(d2.starts_with(g.0.path().join("data/trash-sim")), "{d2:?}");
    assert_eq!(real_trash_names(), trash_before);
}

/// Đổi nội dung font của Miltonian trong "kho" giả + dựng lại danh mục + làm mới (có bản mới).
fn publish_new_miltonian(f: &Fx) {
    let rel = "ofl/miltonian/Miltonian[wght].ttf";
    let mut bytes = fs::read(f.repo.join(rel)).unwrap();
    let last = bytes.len() - 1;
    bytes[last] ^= 0xFF;
    fs::write(f.repo.join(rel), &bytes).unwrap();
    f.mock.files.lock().unwrap().insert(rel.into(), bytes);
    *f.mock.cat.lock().unwrap() = build(&BuildOptions { repo: f.repo.clone(), commit: COMMIT.into(), strict: true, previous: None, blob_ids: None }).unwrap().catalog.to_gz();
    gf::catalog_refresh(&f.st, true).unwrap();
}

#[test]
fn review_fixes_active_with_update_no_auto_update_activate_merge_dot_dirs_and_unmanaged_folders() {
    let f = fx_with(Box::new(fontatlas_activate::ActivationService::new(fontatlas_activate::FakeEngine::new())));
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    download(st, "Miltonian", EnsureOpts { activate: true, ..Default::default() });
    assert_eq!(state_of(st, "Miltonian"), GfStateDto::Active);

    // M8: có bản mới mà đang bật → state vẫn Active, cờ update_available riêng; lọc updates_only thấy nó
    publish_new_miltonian(&f);
    let row = family_row(st, "Miltonian");
    assert_eq!((row.state, row.update_available), (GfStateDto::Active, true));
    let only = gf::catalog_search(st, &GfSearchDto { updates_only: true, ..Default::default() }).unwrap();
    assert_eq!(only.items.iter().map(|i| i.family.as_str()).collect::<Vec<_>>(), ["Miltonian"]);
    assert_eq!(gf::catalog_search(st, &GfSearchDto { state: vec![GfStateDto::Active], ..Default::default() }).unwrap().total, 1);

    // M7: gf_download(activate) trên họ đã tải nhưng có bản mới → chỉ bật bản đang có, KHÔNG tự cập nhật, không tải gì
    gf::deactivate_family(st, "Miltonian").unwrap();
    let before = fs::read(st.dirs.data.join("Library/Miltonian/Miltonian[wght].ttf")).unwrap();
    let hits = f.mock.raw_hits.load(Ordering::SeqCst);
    let task = gf::gf_download(st, "Miltonian", true, false).unwrap();
    wait_task_gone(st, &task);
    assert_eq!(f.mock.raw_hits.load(Ordering::SeqCst), hits);
    wait_until_ok(|| state_of(st, "Miltonian") == GfStateDto::Active);
    assert_eq!(fs::read(st.dirs.data.join("Library/Miltonian/Miltonian[wght].ttf")).unwrap(), before, "bản cũ giữ nguyên");
    assert!(update_flag(st, "Miltonian"), "vẫn chỉ báo có bản mới");

    // M5: thư mục ẩn có provenance không phải họ đã tải
    let managed = st.dirs.data.join("Library");
    fs::create_dir_all(managed.join(".staging-9-9")).unwrap();
    fs::copy(managed.join("Miltonian/provenance.json"), managed.join(".staging-9-9/provenance.json")).unwrap();
    fs::rename(managed.join("Miltonian"), f._dir.path().join("park")).unwrap();
    assert_eq!(state_of(st, "Miltonian"), GfStateDto::NotDownloaded, "mục .staging-* bị bỏ qua");
    fs::remove_dir_all(managed.join(".staging-9-9")).unwrap();
    fs::rename(f._dir.path().join("park"), managed.join("Miltonian")).unwrap();

    // thư mục trùng tên không có provenance (file của người dùng): không đè, không coi là cập nhật; Google gộp file vào cạnh
    fs::create_dir_all(managed.join("Chonburi")).unwrap();
    fs::write(managed.join("Chonburi/mine.txt"), b"x").unwrap();
    let (tx, rx) = mpsc::channel();
    gf::ensure_family(st, "Chonburi", EnsureOpts::default(), Some(Box::new(move |r| tx.send(r).unwrap()))).unwrap();
    assert!(wait(&rx).is_ok());
    assert_eq!(fs::read(managed.join("Chonburi/mine.txt")).unwrap(), b"x");
}

fn wait_until_ok(f: impl Fn() -> bool) {
    for _ in 0..600 {
        if f() {
            return;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    panic!("quá hạn");
}

#[test]
fn a_second_request_for_a_running_download_can_ask_to_activate_and_the_folder_lock_blocks_everything() {
    let f = fx_with(Box::new(fontatlas_activate::ActivationService::new(fontatlas_activate::FakeEngine::new())));
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    f.mock.delay_ms.store(300, Ordering::SeqCst);
    let t1 = gf::ensure_family(st, "Miltonian", EnsureOpts::default(), None).unwrap();
    let t2 = gf::gf_download(st, "Miltonian", true, false).unwrap();
    assert_eq!(t1, t2, "cùng một việc");
    wait_task_gone(st, &t1);
    wait_until_ok(|| state_of(st, "Miltonian") == GfStateDto::Active);

    // đang đổi thư mục: tải / gỡ / hoàn tác bị chặn
    st.gf.test_hold_folder_lock(true);
    assert_eq!(gf::ensure_family(st, "Chonburi", EnsureOpts::default(), None).unwrap_err().code(), "busy");
    assert_eq!(gf::remove_download(st, "Miltonian").unwrap_err().code(), "busy");
    assert_eq!(gf::undo_remove(st, "x").unwrap_err().code(), "busy");
    // đổi thư mục khi đang có việc → busy (mã riêng, không phải io_failed)
    st.gf.test_hold_folder_lock(false);
    f.mock.delay_ms.store(300, Ordering::SeqCst);
    gf::ensure_family(st, "Chonburi", EnsureOpts::default(), None).unwrap();
    assert_eq!(gf::managed_folder_change(st, &f._dir.path().join("elsewhere").to_string_lossy(), true).unwrap_err().code(), "busy");
    st.gf.test_hold_folder_lock(true);
    st.gf.test_hold_folder_lock(false);
    assert_eq!(gf::undo_remove(st, "x").unwrap_err().code(), "bad_token");
}

#[test]
fn moving_to_another_volume_copies_verified_and_sends_the_originals_to_trash() {
    use std::os::unix::fs::MetadataExt;
    // Thư mục trên MỘT Ổ KHÁC thư mục tạm (vd. ổ ngoài), đặt qua biến môi trường; không có thì bỏ qua.
    let Some(spare) = std::env::var_os("FONTATLAS_TEST_OTHER_VOLUME_DIR").map(std::path::PathBuf::from) else {
        return;
    };
    let spare = spare.as_path();
    if !spare.is_dir() {
        return;
    }
    let f = fx();
    let st = &f.st;
    let other = tempfile::tempdir_in(spare).unwrap();
    if fs::metadata(other.path()).unwrap().dev() == fs::metadata(f._dir.path()).unwrap().dev() {
        return; // cùng ổ: không kiểm được đường chép
    }
    gf::catalog_refresh(st, false).unwrap();
    download(st, "Miltonian", EnsureOpts::default());
    let old = st.dirs.data.join("Library");
    let dest = other.path().join("fonts");
    let id = gf::managed_folder_change(st, &dest.to_string_lossy(), true).unwrap();
    wait_task_gone(st, &id);
    assert!(dest.join("Miltonian/provenance.json").is_file());
    assert!(!old.join("Miltonian/Miltonian[wght].ttf").exists(), "bản gốc đã rời chỗ cũ");
    assert_eq!(fs::read_dir(f._dir.path().join("fake-trash")).unwrap().count(), 3, "bản gốc vào Thùng rác (giả), không bị xoá vĩnh viễn");
    assert_eq!(state_of(st, "Miltonian"), GfStateDto::Downloaded);
}

#[test]
fn a_dead_primary_source_is_covered_by_the_fallback_and_files_stay_verified() {
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    f.mock.raw_fail.store(503, Ordering::SeqCst);
    let keys = download(st, "Miltonian", EnsureOpts::default());
    assert!(!keys.is_empty());
    assert!(f.mock.cdn_hits.load(Ordering::SeqCst) >= 2, "font + giấy phép lấy từ nguồn dự phòng");
    assert_eq!(state_of(st, "Miltonian"), GfStateDto::Downloaded);
    let prov = fontatlas_gfonts::install::read_provenance(&st.dirs.data.join("Library/Miltonian")).unwrap();
    assert!(prov.files.iter().all(|x| x.url.contains("/raw/")), "provenance ghi URL gốc của danh mục");
    // sai byte ở nguồn dự phòng thì bỏ cả họ dù nguồn chính chết
    f.mock.files.lock().unwrap().get_mut("ofl/chonburi/Chonburi[wght].ttf").unwrap()[100] ^= 1;
    let (tx, rx) = mpsc::channel();
    gf::ensure_family(st, "Chonburi", EnsureOpts::default(), Some(Box::new(move |r| tx.send(r).unwrap()))).unwrap();
    assert_eq!(wait(&rx).unwrap_err().code(), "sha_mismatch");
    assert!(!st.dirs.data.join("Library/Chonburi").exists());
}

#[test]
fn family_cards_unify_catalogue_and_library_with_marks_inherited_on_download() {
    use app_lib::dto::family_cards::*;
    use app_lib::dto::library::FaceQueryDto;
    use app_lib::services::{family_cards as fc, library};
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();

    let page = fc::query_families(st, &FamilyQueryDto::default()).unwrap();
    assert_eq!((page.total, page.items.len(), page.excluded_unmeasured), (2, 2, 0));
    let c = &page.items[0];
    assert_eq!((c.family.as_str(), c.key.source, c.availability, c.measured, c.category.as_deref(), c.class.clone(), c.vi), ("Chonburi", FamilySourceDto::Google, FamilyAvailabilityDto::NotDownloaded, false, Some("display"), Some("display".into()), FamilyViDto::Full));
    assert_eq!((c.style_count, c.styles.len(), c.license.as_str(), c.license_review), (1, 1, "OFL", false));

    // yêu thích + tag cho họ CHƯA tải
    let key = FamilyKeyDto { source: FamilySourceDto::Google, family: "Chonburi".into() };
    let tag = library::create_tag(st, "dành cho poster").unwrap();
    fc::set_family_favorite(st, &key, true).unwrap();
    fc::tag_families(st, tag.id, std::slice::from_ref(&key), true).unwrap();
    let c = fc::get_family_card(st, &key).unwrap();
    assert!(c.is_favorite && c.tag_ids == vec![tag.id]);
    let fav = fc::query_families(st, &FamilyQueryDto { favorites_only: true, ..Default::default() }).unwrap();
    assert_eq!((fav.total, fav.items[0].family.as_str()), (1, "Chonburi"));

    // facet: nguồn đếm đủ; class của họ chưa tải lấy từ danh mục
    let fx_ = fc::facets_families(st, &FamilyQueryDto::default()).unwrap();
    let get = |id: &str| fx_.facets.iter().find(|x| x.id == id).unwrap();
    assert_eq!(get("source").values.iter().map(|v| (v.value.as_str(), v.count)).collect::<Vec<_>>(), vec![("google", 2)]);
    assert!(get("class").needs_measure && get("class").values.iter().map(|v| (v.value.as_str(), v.count)).eq([("display", 2)]) && get("class").unmeasured == 0);
    assert_eq!(get("category").values[0].count, 2);

    // bộ lọc cần số đo loại họ chưa tải và đếm chúng
    let m = FamilyQueryDto { measured: Some(FaceQueryDto { subclasses: vec!["didone".into()], ..Default::default() }), ..Default::default() };
    let r = fc::query_families(st, &m).unwrap();
    assert_eq!((r.total, r.excluded_unmeasured), (0, 2));

    // tải xong: thẻ thành Downloaded, face thật, yêu thích + tag thừa hưởng xuống face
    let (tx, rx) = mpsc::channel();
    gf::ensure_family(st, "Chonburi", EnsureOpts::default(), Some(Box::new(move |r| tx.send(r).unwrap()))).unwrap();
    let keys = wait(&rx).unwrap();
    let c = fc::get_family_card(st, &key).unwrap();
    assert_eq!(c.availability, FamilyAvailabilityDto::Downloaded);
    assert!(c.styles[0].face.is_some() && c.is_favorite && c.tag_ids == vec![tag.id]);
    let favs = library::query_faces(st, &FaceQueryDto { favorites_only: true, ..Default::default() }).unwrap();
    assert_eq!(favs.total as usize, keys.len());
    let face = app_lib::dto::library::FaceKeyDto::from(&keys[0]);
    assert_eq!(library::tags_of(st, &face).unwrap().len(), 1);
    // họ đã tải chỉ hiện MỘT lần (không còn bản Library trùng)
    let all = fc::query_families(st, &FamilyQueryDto { text: Some("chonburi".into()), ..Default::default() }).unwrap();
    assert_eq!(all.total, 1);
    // đã tải thì có trong Library (và vẫn ở trang Google); chưa tải thì chỉ ở Google
    let names = |src: FamilySourceDto| fc::query_families(st, &FamilyQueryDto { sources: vec![src], ..Default::default() }).unwrap().items.into_iter().map(|c| c.family).collect::<Vec<_>>();
    assert_eq!(names(FamilySourceDto::Library), ["Chonburi"]);
    assert_eq!(names(FamilySourceDto::Google), ["Chonburi", "Miltonian"]);
    let src = fc::facets_families(st, &FamilyQueryDto::default()).unwrap();
    let src = src.facets.iter().find(|x| x.id == "source").unwrap();
    assert!(src.values.iter().map(|v| (v.value.as_str(), v.count)).eq([("google", 2), ("library", 1)]));

    // bỏ yêu thích/tag theo họ áp xuống face
    fc::set_family_favorite(st, &key, false).unwrap();
    fc::tag_families(st, tag.id, std::slice::from_ref(&key), false).unwrap();
    let c = fc::get_family_card(st, &key).unwrap();
    assert!(!c.is_favorite && c.tag_ids.is_empty());
    assert_eq!(library::tags_of(st, &face).unwrap().len(), 0);
}

#[test]
fn library_family_cards_carry_axes_designer_and_vietnamese_subset() {
    use app_lib::dto::family_cards::*;
    use app_lib::services::family_cards as fc;
    let f = fx();
    let st = &f.st;
    let dir = f._dir.path().join("Local");
    fs::create_dir_all(&dir).unwrap();
    fs::copy(Path::new(FIXTURES).join("public_sans_vf.ttf"), dir.join("public_sans_vf.ttf")).unwrap();
    sources::add_source(st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(120)));
    let page = fc::query_families(st, &FamilyQueryDto { sources: vec![FamilySourceDto::Library], ..Default::default() }).unwrap();
    let c = page.items.iter().find(|c| c.family.contains("Public Sans")).expect("Public Sans");
    assert!(c.axes.iter().any(|a| a.tag == "wght" && a.min < a.max), "trục wght từ fvar: {:?}", c.axes);
    // lọc giải phẫu cũng lọc lưới họ (face chưa đo giải phẫu không khớp)
    let anatomy = app_lib::dto::library::AnatomyFilterDto { trait_id: "zero_style".into(), codes: vec!["khong_co".into()] };
    let r = fc::query_families(st, &FamilyQueryDto { measured: Some(app_lib::dto::library::FaceQueryDto { anatomy: vec![anatomy], ..Default::default() }), ..Default::default() }).unwrap();
    assert!(r.items.iter().all(|c| !c.family.contains("Public Sans")), "lọc giải phẫu bị bỏ qua");
    // lọc theo trục khớp họ Library
    let r = fc::query_families(st, &FamilyQueryDto { axes: vec!["wght".into()], ..Default::default() }).unwrap();
    assert!(r.items.iter().any(|c| c.family.contains("Public Sans")));
    if !c.designers.is_empty() {
        let d = c.designers[0].clone();
        let r = fc::query_families(st, &FamilyQueryDto { text: Some(d), ..Default::default() }).unwrap();
        assert!(r.items.iter().any(|x| x.family == c.family));
    }
}

#[test]
fn family_cards_review_fixes_orphan_faces_big_families_marks_once_and_tag_counts() {
    use app_lib::dto::family_cards::*;
    use app_lib::dto::library::FaceQueryDto;
    use app_lib::services::{family_cards as fc, library};
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();

    // tag chỉ dùng cho họ CHƯA tải vẫn được đếm (không hiện 0 / xoá nhầm)
    let key = FamilyKeyDto { source: FamilySourceDto::Google, family: "Chonburi".into() };
    let tag = library::create_tag(st, "chỉ họ").unwrap();
    fc::tag_families(st, tag.id, std::slice::from_ref(&key), true).unwrap();
    assert_eq!(library::list_tags(st).unwrap().iter().find(|t| t.id == tag.id).unwrap().face_count, 1);
    // họ không có trong danh mục / Adobe / tên rỗng bị từ chối, không ghi gì
    let bad = FamilyKeyDto { source: FamilySourceDto::Google, family: "Không Có Thật".into() };
    assert_eq!(fc::set_family_favorite(st, &bad, true).unwrap_err().code, "not_found");
    let adobe = FamilyKeyDto { source: FamilySourceDto::Adobe, family: "Chonburi".into() };
    assert!(fc::tag_families(st, tag.id, &[key.clone(), adobe], true).is_err());
    assert!(fc::set_family_favorite(st, &FamilyKeyDto { source: FamilySourceDto::Google, family: "  ".into() }, true).is_err());

    // tải, yêu thích theo họ, rồi bỏ yêu thích một face: tải lại KHÔNG đè thay đổi của người dùng
    fc::set_family_favorite(st, &key, true).unwrap();
    let (tx, rx) = mpsc::channel();
    gf::ensure_family(st, "Chonburi", EnsureOpts::default(), Some(Box::new(move |r| tx.send(r).unwrap()))).unwrap();
    let keys = wait(&rx).unwrap();
    assert!(fc::get_family_card(st, &key).unwrap().is_favorite);
    let face = app_lib::dto::library::FaceKeyDto::from(&keys[0]);
    library::set_favorite(st, &face, false).unwrap();
    let (tx, rx) = mpsc::channel();
    gf::ensure_family(st, "Chonburi", EnsureOpts::default(), Some(Box::new(move |r| tx.send(r).unwrap()))).unwrap();
    wait(&rx).unwrap();
    assert!(!fc::get_family_card(st, &key).unwrap().is_favorite, "dấu theo họ đã chuyển xuống face một lần");

    // danh mục mất họ (đổi tên/xoá) hoặc nguồn tắt: face KHÔNG biến mất, hiện như thẻ Library
    gf::set_catalog_for_test(st, fontatlas_gfonts::catalog::Catalog { schema_version: 1, repo_commit: COMMIT.into(), families: vec![] });
    fc::invalidate();
    let r = fc::query_families(st, &FamilyQueryDto { text: Some("chonburi".into()), ..Default::default() }).unwrap();
    assert_eq!((r.total, r.items[0].key.source, r.items[0].styles.len()), (1, FamilySourceDto::Library, keys.len()));
    settings::set_settings(st, SettingsPatchDto { online_sources_enabled: Some(false), ..Default::default() }).unwrap();
    fc::invalidate();
    let r = fc::query_families(st, &FamilyQueryDto { text: Some("chonburi".into()), ..Default::default() }).unwrap();
    assert_eq!((r.total, r.items[0].key.source), (1, FamilySourceDto::Library));
    let _ = FaceQueryDto::default();
}

#[test]
fn family_actions_cover_every_face_of_a_big_family() {
    use app_lib::dto::family_cards::*;
    use app_lib::dto::library::FaceQueryDto;
    use app_lib::services::{family_cards as fc, library};
    let f = fx();
    let st = &f.st;
    let dir = f._dir.path().join("Big");
    fs::create_dir_all(&dir).unwrap();
    for i in 0..70u64 {
        let mut b = fs::read(Path::new(FIXTURES).join("roboto.ttf")).unwrap();
        b.extend_from_slice(&i.to_le_bytes());
        fs::write(dir.join(format!("roboto_{i}.ttf")), b).unwrap();
    }
    sources::add_source(st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(300)));
    let r = fc::query_families(st, &FamilyQueryDto { text: Some("roboto".into()), ..Default::default() }).unwrap();
    let c = r.items.iter().find(|c| c.style_count == 70).expect("một họ 70 face");
    assert_eq!(c.styles.len(), 64, "thẻ chỉ mang 64 style");
    // yêu thích + tag theo họ áp cho cả 70 face, không chỉ 64
    fc::set_family_favorite(st, &c.key, true).unwrap();
    assert_eq!(library::query_faces(st, &FaceQueryDto { favorites_only: true, ..Default::default() }).unwrap().total, 70);
    let tag = library::create_tag(st, "lớn").unwrap();
    fc::tag_families(st, tag.id, std::slice::from_ref(&c.key), true).unwrap();
    assert_eq!(library::list_tags(st).unwrap().iter().find(|t| t.id == tag.id).unwrap().face_count, 70);
    // hai lần liên tiếp không trễ: thẻ phản ánh ngay (đệm bị bỏ khi ghi)
    fc::set_family_favorite(st, &c.key, false).unwrap();
    assert!(!fc::get_family_card(st, &c.key).unwrap().is_favorite);
}

fn measure_done(st: &AppState) -> app_lib::dto::gf::GfMeasureStatusDto {
    use app_lib::services::gf_measure;
    let t = std::time::Instant::now();
    loop {
        let s = gf_measure::status(st).unwrap();
        if !s.running {
            return s;
        }
        assert!(t.elapsed() < Duration::from_secs(60), "đo không xong");
        std::thread::sleep(Duration::from_millis(30));
    }
}

#[test]
fn gf_pre_measure_asks_first_then_measures_regulars_without_touching_the_library() {
    use app_lib::dto::gf::GfMeasureConsentDto;
    use app_lib::services::{gf_measure, library};
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    // chưa trả lời: không tải gì
    let s = gf_measure::status(st).unwrap();
    assert_eq!((s.consent, s.families, s.measured), (GfMeasureConsentDto::Ask, 2, 0));
    assert!(s.total_bytes > 100_000 && s.remaining_bytes == s.total_bytes && s.free_bytes > 0);
    assert!(!gf_measure::start(st));
    assert_eq!(f.mock.raw_hits.load(Ordering::SeqCst), 0);

    gf_measure::set_consent(st, true).unwrap();
    let s = measure_done(st);
    assert_eq!((s.measured, s.remaining_bytes), (2, 0));
    assert_eq!(f.mock.raw_hits.load(Ordering::SeqCst), 2);
    assert_eq!(library::query_faces(st, &Default::default()).unwrap().total, 0, "không vào Library");
    // xem trước dùng luôn kho đã đo
    let p = gf::preview_fetch(st, &["Miltonian".into()]).unwrap();
    assert!(!p[0].url.is_empty());
    assert_eq!(gf::serve_preview_font(st, &format!("fontatlas-font://localhost/{}", p[0].url), None).unwrap().status, 200);
    assert_eq!(f.mock.raw_hits.load(Ordering::SeqCst), 2);
    // chạy lại: không còn việc
    assert!(gf_measure::start(st));
    measure_done(st);
    assert_eq!(f.mock.raw_hits.load(Ordering::SeqCst), 2);
    // xoá cache chỉ khi đã tắt; số đo giữ nguyên
    assert!(gf_measure::clear_cache(st).is_err());
    gf_measure::set_consent(st, false).unwrap();
    gf_measure::clear_cache(st).unwrap();
    let s = gf_measure::status(st).unwrap();
    assert_eq!((s.consent, s.measured, s.remaining_bytes), (GfMeasureConsentDto::Off, 2, s.total_bytes));
}

#[test]
fn gf_pre_measure_never_downloads_when_online_sources_are_off() {
    use app_lib::services::gf_measure;
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    settings::set_settings(st, SettingsPatchDto { online_sources_enabled: Some(false), ..Default::default() }).unwrap();
    gf_measure::set_consent(st, true).unwrap();
    measure_done(st);
    assert!(!gf_measure::start(st));
    assert_eq!(f.mock.raw_hits.load(Ordering::SeqCst), 0);
}

/// Thêm `n` họ vào kho giả (nội dung khác nhau nên sha khác nhau) và dựng lại danh mục.
fn more_families(f: &Fx, n: usize) {
    let base = fs::read(Path::new(FIXTURES).join("chonburi.ttf")).unwrap();
    for i in 0..n {
        let (dir, name) = (format!("extra{i}"), format!("Extra{i}"));
        let mut bytes = base.clone();
        bytes.extend_from_slice(&[i as u8 + 1; 4]);
        let meta = format!("name: \"{name}\"\ndesigner: \"A\"\nlicense: \"OFL\"\ncategory: \"DISPLAY\"\nfonts {{ style: \"normal\" weight: 400 filename: \"{name}-Regular.ttf\" post_script_name: \"{name}-Regular\" full_name: \"{name}\" }}\nsubsets: \"latin\"\n");
        put(&f.repo, &format!("ofl/{dir}/METADATA.pb"), meta.as_bytes());
        put(&f.repo, &format!("ofl/{dir}/{name}-Regular.ttf"), &bytes);
        put(&f.repo, &format!("ofl/{dir}/OFL.txt"), b"SIL Open Font License");
        f.mock.files.lock().unwrap().insert(format!("ofl/{dir}/{name}-Regular.ttf"), bytes);
        f.mock.files.lock().unwrap().insert(format!("ofl/{dir}/OFL.txt"), b"SIL Open Font License".to_vec());
    }
    *f.mock.cat.lock().unwrap() = build(&BuildOptions { repo: f.repo.clone(), commit: COMMIT.into(), strict: true, previous: None, blob_ids: None }).unwrap().catalog.to_gz();
}

fn measure_task(st: &AppState) -> Option<app_lib::dto::tasks::TaskDto> {
    st.tasks.list().tasks.into_iter().find(|t| t.title_key == "task.gfMeasure")
}

#[test]
fn gf_pre_measure_stops_before_the_disk_has_less_than_5_gb_free() {
    use app_lib::services::gf_measure;
    let dir = tempfile::tempdir().unwrap();
    let repo = dir.path().join("gf-repo");
    let m = mock(&repo);
    let mut deps = app_lib::state::Deps::production();
    deps.disk_free = Box::new(|_| Ok((5 << 30) + 10));
    let st = AppState::with_deps(AppDirs::under(&dir.path().join("data")), Box::new(NoActivation), deps);
    boot::run_boot(&st);
    st.gf.use_net(NetConfig { catalog_url: format!("{}/cat.gz", m.base), raw_base: format!("{}/raw", m.base), fallback_base: None, ttl_secs: None, local_only: true, tags_url: None });
    gf::catalog_refresh(&st, false).unwrap();
    gf_measure::set_consent(&st, true).unwrap();
    let s = measure_done(&st);
    assert_eq!((s.measured, m.raw_hits.load(Ordering::SeqCst)), (0, 0));
}

#[test]
fn gf_pre_measure_gives_up_after_three_failures_in_a_row() {
    use app_lib::services::gf_measure;
    let f = fx();
    let st = &f.st;
    more_families(&f, 8);
    gf::catalog_refresh(st, false).unwrap();
    f.mock.files.lock().unwrap().retain(|k, _| !k.ends_with(".ttf"));
    let ended = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
    let e2 = std::sync::Arc::clone(&ended);
    st.tasks.events.subscribe(Box::new(move |e| {
        if let app_lib::dto::tasks::TaskEvent::Removed { outcome, error_key, .. } = e {
            e2.lock().unwrap().push((outcome, error_key));
        }
    }));
    gf_measure::set_consent(st, true).unwrap();
    let s = measure_done(st);
    assert_eq!((s.families, s.measured), (10, 0));
    // hai lô hai file: lỗi thứ ba nằm ở lô thứ hai, rồi dừng
    let hits = f.mock.raw_hits.load(Ordering::SeqCst) + f.mock.cdn_hits.load(Ordering::SeqCst);
    // dừng sau lô thứ hai: đúng 4 trong 10 file được thử, mỗi file 4 yêu cầu (chính + dự phòng, hai vòng)
    assert_eq!(hits, 16, "{hits}");
    // khay nhận đúng mã lỗi để FE dịch (không phải "xong" hay "đã huỷ")
    assert!(
        ended.lock().unwrap().contains(&(app_lib::dto::tasks::TaskOutcome::Failed, Some("task.error.gfMeasure".to_string()))),
        "{:?}",
        ended.lock().unwrap()
    );
}

#[test]
fn gf_pre_measure_pauses_and_resumes_from_the_task_tray() {
    use app_lib::services::gf_measure;
    let f = fx();
    let st = &f.st;
    more_families(&f, 6);
    gf::catalog_refresh(st, false).unwrap();
    f.mock.delay_ms.store(300, Ordering::SeqCst);
    gf_measure::set_consent(st, true).unwrap();
    let t = std::time::Instant::now();
    let task = loop {
        if let Some(t) = measure_task(st) {
            break t;
        }
        assert!(t.elapsed() < Duration::from_secs(10));
        std::thread::sleep(Duration::from_millis(10));
    };
    assert!(st.tasks.pause(&task.id));
    std::thread::sleep(Duration::from_millis(1500));
    let held = f.mock.raw_hits.load(Ordering::SeqCst);
    std::thread::sleep(Duration::from_millis(800));
    assert_eq!(f.mock.raw_hits.load(Ordering::SeqCst), held, "đang tạm dừng thì không tải thêm");
    assert!(held < 8 && gf_measure::status(st).unwrap().paused);
    assert!(st.tasks.resume(&task.id));
    assert_eq!(measure_done(st).measured, 8);
}

#[test]
fn a_manual_catalogue_refresh_starts_measuring_when_consented() {
    use app_lib::services::gf_measure;
    let f = fx();
    let st = &f.st;
    st.with_user(|u| Ok(u.set_setting(gf_measure::SETTING, "1")?)).unwrap();
    gf::catalog_refresh_manual(st, true).unwrap();
    assert_eq!(measure_done(st).measured, 2);
}

/// Chờ lượt đo bắt đầu tải (mock đã nhận yêu cầu đầu).
fn wait_first_hit(f: &Fx) {
    let t = std::time::Instant::now();
    while f.mock.raw_hits.load(Ordering::SeqCst) == 0 {
        assert!(t.elapsed() < Duration::from_secs(10));
        std::thread::sleep(Duration::from_millis(10));
    }
}

fn slow_catalogue() -> Fx {
    let f = fx();
    more_families(&f, 6);
    gf::catalog_refresh(&f.st, false).unwrap();
    f.mock.delay_ms.store(300, Ordering::SeqCst);
    f
}

#[test]
fn gf_pre_measure_stops_when_consent_is_withdrawn_and_resumes_when_given_again() {
    use app_lib::services::gf_measure;
    let f = slow_catalogue();
    let st = &f.st;
    gf_measure::set_consent(st, true).unwrap();
    wait_first_hit(&f);
    assert!(gf_measure::clear_cache(st).is_err(), "đang chạy thì không xoá");
    gf_measure::set_consent(st, false).unwrap();
    assert!(measure_done(st).measured < 8);
    let held = f.mock.raw_hits.load(Ordering::SeqCst);
    std::thread::sleep(Duration::from_millis(800));
    assert_eq!(f.mock.raw_hits.load(Ordering::SeqCst), held);
    // tắt rồi bật ngay khi lượt cũ chưa thoát: vẫn chạy tới xong
    gf_measure::set_consent(st, true).unwrap();
    wait_first_hit(&f);
    gf_measure::set_consent(st, false).unwrap();
    gf_measure::set_consent(st, true).unwrap();
    assert_eq!(measure_done(st).measured, 8);
}

#[test]
fn gf_pre_measure_cancel_from_the_tray_stops_this_run_only_and_a_restart_keeps_cached_files() {
    use app_lib::dto::gf::GfMeasureConsentDto;
    use app_lib::services::gf_measure;
    let f = slow_catalogue();
    let st = &f.st;
    gf_measure::set_consent(st, true).unwrap();
    // đợi có vài file đã về
    let t = std::time::Instant::now();
    while gf_measure::status(st).unwrap().measured < 2 {
        assert!(t.elapsed() < Duration::from_secs(20));
        std::thread::sleep(Duration::from_millis(10));
    }
    let task = measure_task(st).unwrap();
    assert!(st.tasks.pause(&task.id));
    assert!(st.tasks.cancel(&task.id));
    let s = measure_done(st);
    assert_eq!((s.consent, s.paused), (GfMeasureConsentDto::On, false));
    assert!(s.measured >= 2 && s.measured < 8, "{}", s.measured);
    let before = (f.mock.raw_hits.load(Ordering::SeqCst), s.measured);
    f.mock.delay_ms.store(0, Ordering::SeqCst);
    assert!(gf_measure::start(st));
    assert_eq!(measure_done(st).measured, 8);
    let again = f.mock.raw_hits.load(Ordering::SeqCst) - before.0;
    assert!(again <= (8 - before.1) as usize, "file đã có không tải lại: {again}");
}

/// Font vừa chép vào Library, chưa phân tích: vẫn phải hiện ở các view "thành viên" (nguồn, Gần đây, Tag…) của chế độ Theo họ.
#[test]
fn unmeasured_families_stay_in_membership_views_and_leave_only_measuring_filters() {
    use app_lib::dto::family_cards::*;
    use app_lib::dto::library::FaceQueryDto;
    use app_lib::services::{family_cards as fc, library};
    let f = fx();
    let st = &f.st;
    let dir = f._dir.path().join("Local");
    fs::create_dir_all(&dir).unwrap();
    fs::copy(Path::new(FIXTURES).join("roboto.ttf"), dir.join("roboto.ttf")).unwrap();
    sources::add_source(st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(120)));
    assert!(app_lib::index_bundle::wait_rebuilt(st, Duration::from_secs(120)));
    let row = library::query_faces(st, &FaceQueryDto { limit: 10, ..Default::default() }).unwrap().items.remove(0);
    // chưa có hồ sơ phân loại: bỏ Index
    *st.index.write().unwrap() = None;
    fc::invalidate();

    let face = app_lib::dto::library::FaceKeyDto { hash_hex: row.hash_hex.clone(), face_index: row.face_index };
    let views = [
        FaceQueryDto { source_ids: vec![sources::list_sources(st).unwrap().iter().find(|s| s.path.as_deref().is_some_and(|p| p.ends_with("Local"))).unwrap().id], ..Default::default() },
        FaceQueryDto { face_keys: Some(vec![face]), ..Default::default() },
        FaceQueryDto::default(),
    ];
    for v in views {
        let r = fc::query_families(st, &FamilyQueryDto { measured: Some(v.clone()), ..Default::default() }).unwrap();
        assert!(r.items.iter().any(|c| c.family.contains("Roboto") && !c.measured), "{v:?}");
        assert_eq!(r.excluded_unmeasured, 0, "{v:?}");
    }
    // bộ lọc ĐO: loại họ chưa đo và đếm
    let m = FaceQueryDto { weight_class: Some([100, 900]), ..Default::default() };
    let r = fc::query_families(st, &FamilyQueryDto { measured: Some(m), ..Default::default() }).unwrap();
    assert!(!r.items.iter().any(|c| c.family.contains("Roboto")));
    assert!(r.excluded_unmeasured >= 1);
}

use app_lib::services::family_cards as fc;

fn google_key(family: &str) -> app_lib::dto::family_cards::FamilyKeyDto {
    app_lib::dto::family_cards::FamilyKeyDto { family: family.into(), source: app_lib::dto::family_cards::FamilySourceDto::Google }
}

#[test]
fn a_card_that_leaves_the_screen_cancels_its_preview_download() {
    use app_lib::dto::family_cards::PreviewPriorityDto as P;
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    f.mock.delay_ms.store(4000, Ordering::SeqCst);
    let st2 = st.clone();
    let asked = std::thread::spawn(move || fc::preview_family_style(&st2, &google_key("Miltonian"), 0, Some("card-1"), Some(P::Urgent)));
    let t = std::time::Instant::now();
    while f.mock.raw_hits.load(Ordering::SeqCst) == 0 {
        assert!(t.elapsed() < Duration::from_secs(10), "chưa bắt đầu tải");
        std::thread::sleep(Duration::from_millis(10));
    }
    let t = std::time::Instant::now();
    assert_eq!(gf::preview_cancel(st, &["card-1".into()]), 1);
    assert_eq!(asked.join().unwrap().unwrap_err().code, "cancelled");
    assert!(t.elapsed() < Duration::from_secs(2), "không chờ máy chủ trả lời");
    let cached = fs::read_dir(st.dirs.cache.join("gf-preview")).map(|d| d.count()).unwrap_or(0);
    assert_eq!(cached, 0, "không để lại file dở");
    // xin lại thì tải bình thường
    f.mock.delay_ms.store(0, Ordering::SeqCst);
    let r = fc::preview_family_style(st, &google_key("Miltonian"), 0, Some("card-2"), None).unwrap();
    assert!(r.file.ends_with("_0.font"));
}

#[test]
fn preview_cache_stays_under_its_cap_by_dropping_the_least_recently_used() {
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    let dir = st.dirs.cache.join("gf-preview");
    fs::create_dir_all(&dir).unwrap();
    // file thưa 250 MB (không tốn đĩa), lâu không dùng
    let big = dir.join(format!("{}.ttf", "1".repeat(64)));
    let h = fs::File::create(&big).unwrap();
    h.set_len(250 * 1024 * 1024).unwrap();
    h.set_modified(std::time::SystemTime::now() - Duration::from_secs(600)).unwrap();
    let r = gf::preview_fetch(st, &["Miltonian".into()]).unwrap();
    assert!(!big.exists(), "vượt trần thì bỏ file cũ nhất");
    let mine = dir.join(r[0].url.replace("_0.font", ".ttf"));
    assert!(mine.exists());
    // phục vụ file cho webview cũng tính là "vừa dùng"
    let old = std::time::SystemTime::now() - Duration::from_secs(600);
    fs::File::options().append(true).open(&mine).unwrap().set_modified(old).unwrap();
    gf::serve_preview_font(st, &format!("fontatlas-font://localhost/{}", r[0].url), None).unwrap();
    assert!(fs::metadata(&mine).unwrap().modified().unwrap() > old + Duration::from_secs(300));
}

#[test]
fn style_preview_reuses_the_premeasured_file_without_downloading_again() {
    use app_lib::services::gf_measure;
    let f = fx();
    let st = &f.st;
    gf::catalog_refresh(st, false).unwrap();
    gf_measure::set_consent(st, true).unwrap();
    measure_done(st);
    let hits = f.mock.raw_hits.load(Ordering::SeqCst);
    let r = fc::preview_family_style(st, &google_key("Miltonian"), 0, None, None).unwrap();
    assert!(r.file.ends_with("_0.font"));
    assert_eq!(f.mock.raw_hits.load(Ordering::SeqCst), hits);
}
