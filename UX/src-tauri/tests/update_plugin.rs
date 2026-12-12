//! Tự cập nhật bằng plugin THẬT trên feed 127.0.0.1: kiểm → tải → kiểm chữ ký và nội dung gói → thay một bundle giả trong thư mục tạm.
//! Khoá ký sinh ngẫu nhiên trong test (khoá TEST, không lưu đâu cả).
#![cfg(target_os = "macos")]
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use app_lib::services::update::UpdateBackend;
use app_lib::services::update_tauri::{self, Source, TauriBackend};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;

const ID: &str = "com.vietx.fontatlas.test";

fn info_plist(version: &str, identifier: &str) -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<plist version=\"1.0\"><dict><key>CFBundleExecutable</key><string>app</string><key>CFBundleShortVersionString</key><string>{version}</string><key>CFBundleIdentifier</key><string>{identifier}</string></dict></plist>\n"
    )
}

/// Bundle thử `<root>/Font Atlas.app`: Mach-O thật, ký ad-hoc như bản phát hành. Trả đường dẫn file chạy.
fn bundle_of(root: &Path, version: &str, identifier: &str) -> PathBuf {
    let app = root.join("Font Atlas.app");
    let contents = app.join("Contents");
    std::fs::create_dir_all(contents.join("MacOS")).unwrap();
    std::fs::create_dir_all(contents.join("Resources")).unwrap();
    std::fs::copy("/usr/bin/true", contents.join("MacOS/app")).unwrap();
    std::fs::write(contents.join("Resources/version.txt"), version).unwrap();
    std::fs::write(contents.join("Info.plist"), info_plist(version, identifier)).unwrap();
    let ok = std::process::Command::new("/usr/bin/codesign").args(["--force", "--sign", "-"]).arg(&app).output().unwrap();
    assert!(ok.status.success(), "{}", String::from_utf8_lossy(&ok.stderr));
    contents.join("MacOS/app")
}

fn bundle(root: &Path, version: &str) -> PathBuf {
    bundle_of(root, version, ID)
}

fn tar_gz(app: &Path) -> Vec<u8> {
    let mut t = tar::Builder::new(flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast()));
    t.append_dir_all("Font Atlas.app", app).unwrap();
    t.into_inner().unwrap().finish().unwrap()
}

fn archive(version: &str, identifier: &str) -> Vec<u8> {
    let d = tempfile::tempdir().unwrap();
    bundle_of(d.path(), version, identifier);
    tar_gz(&d.path().join("Font Atlas.app"))
}

/// Gói bị sửa SAU khi ký ad-hoc: macOS sẽ không chạy được bản này.
fn broken_seal_archive(version: &str) -> Vec<u8> {
    let d = tempfile::tempdir().unwrap();
    bundle(d.path(), version);
    let app = d.path().join("Font Atlas.app");
    std::fs::write(app.join("Contents/Resources/version.txt"), "sua sau khi ky").unwrap();
    tar_gz(&app)
}

/// Tên mọi thứ cạnh bundle.
fn siblings(root: &Path) -> Vec<String> {
    let mut v: Vec<String> = std::fs::read_dir(root).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    v.sort();
    v
}

struct Keys {
    public: String,
    secret: minisign::SecretKey,
}

fn keys() -> Keys {
    let kp = minisign::KeyPair::generate_unencrypted_keypair().unwrap();
    Keys { public: STANDARD.encode(kp.pk.to_box().unwrap().into_string()), secret: kp.sk }
}

fn sign(k: &Keys, bytes: &[u8]) -> String {
    let s = minisign::sign(None, &k.secret, Cursor::new(bytes), None, None).unwrap();
    STANDARD.encode(s.into_string())
}

/// Feed cục bộ: `/latest.json` và `/app.tar.gz`.
fn serve(version: &str, signature: String, body: Vec<u8>) -> String {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let base = format!("http://{}", server.server_addr().to_ip().unwrap());
    let arch = if cfg!(target_arch = "aarch64") { "aarch64" } else { "x86_64" };
    let platform = format!("darwin-{arch}");
    let feed = serde_json::json!({
        "version": version,
        "notes": "ghi chú",
        "platforms": { platform: { "signature": signature, "url": format!("{base}/app.tar.gz") } }
    })
    .to_string();
    std::thread::spawn(move || {
        for req in server.incoming_requests() {
            let data = if req.url() == "/latest.json" { feed.clone().into_bytes() } else { body.clone() };
            let _ = req.respond(tiny_http::Response::from_data(data));
        }
    });
    format!("{base}/latest.json")
}

fn app() -> tauri::App<tauri::test::MockRuntime> {
    app_with(&[])
}

/// Như `app()` nhưng với danh sách `endpoints` trong cấu hình (bản release dùng danh sách này, không có biến môi trường).
fn app_with(endpoints: &[String]) -> tauri::App<tauri::test::MockRuntime> {
    let mut ctx = tauri::test::mock_context(tauri::test::noop_assets());
    ctx.config_mut().identifier = ID.into();
    ctx.config_mut().plugins.0.insert("updater".into(), serde_json::json!({ "pubkey": "", "endpoints": endpoints }));
    ctx.package_info_mut().version = "0.9.0".parse().unwrap();
    tauri::test::mock_builder().plugin(tauri_plugin_updater::Builder::new().build()).build(ctx).unwrap()
}

fn backend(a: &tauri::App<tauri::test::MockRuntime>, url: String, pubkey: String, exe: PathBuf) -> Arc<dyn UpdateBackend> {
    backend_of(a, vec![url], pubkey, exe)
}

fn backend_of(a: &tauri::App<tauri::test::MockRuntime>, urls: Vec<String>, pubkey: String, exe: PathBuf) -> Arc<dyn UpdateBackend> {
    let endpoints = urls.iter().map(|u| u.parse().unwrap()).collect();
    Arc::new(TauriBackend::new(a.handle().clone(), Source { endpoints, pubkey }, Some(exe)))
}

/// Địa chỉ feed trên cổng đã đóng (không ai lắng nghe): endpoint "chết".
fn dead_feed() -> String {
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/latest.json", l.local_addr().unwrap());
    drop(l);
    url
}

fn installed_version(exe: &Path) -> String {
    std::fs::read_to_string(exe.parent().unwrap().parent().unwrap().join("Resources/version.txt")).unwrap()
}

#[test]
fn a_signed_newer_bundle_is_downloaded_and_replaces_the_installed_one() {
    let d = tempfile::tempdir().unwrap();
    let exe = bundle(d.path(), "0.9.0");
    let k = keys();
    let tar = archive("0.9.1", ID);
    let url = serve("0.9.1", sign(&k, &tar), tar.clone());
    let a = app();
    let found = backend(&a, url, k.public.clone(), exe.clone()).check().unwrap().expect("có bản mới");
    assert_eq!((found.version().as_str(), found.notes().as_deref()), ("0.9.1", Some("ghi chú")));
    let mut seen = (0, None);
    let bytes = found.download(&mut |done, total| seen = (done, total)).unwrap();
    assert_eq!(seen, (tar.len() as u64, Some(tar.len() as u64)));
    assert_eq!(installed_version(&exe), "0.9.0", "tải xong chưa được đổi gì");
    found.install(&bytes).unwrap();
    assert_eq!(installed_version(&exe), "0.9.1");
    // bản cũ được giữ (ẩn, cạnh app) cho tới khi bản mới mở được
    let kept = siblings(d.path());
    assert_eq!(kept.len(), 2, "{kept:?}");
    assert!(kept[0].starts_with(".fontatlas-update-"), "{kept:?}");
}

#[test]
fn the_previous_copy_is_removed_once_the_new_version_has_started() {
    let d = tempfile::tempdir().unwrap();
    let exe = bundle(d.path(), "0.9.0");
    let k = keys();
    let tar = archive("0.9.1", ID);
    let url = serve("0.9.1", sign(&k, &tar), tar);
    let a = app();
    let b = backend(&a, url, k.public.clone(), exe.clone());
    let found = b.check().unwrap().unwrap();
    let bytes = found.download(&mut |_, _| {}).unwrap();
    found.install(&bytes).unwrap();
    std::fs::create_dir(d.path().join(".fontatlas-update-khac")).unwrap(); // không có bản cũ bên trong: không đụng
    b.cleanup();
    assert_eq!(siblings(d.path()), [".fontatlas-update-khac", "Font Atlas.app"]);
}

#[test]
fn a_bundle_macos_would_refuse_to_run_never_replaces_the_installed_one() {
    let d = tempfile::tempdir().unwrap();
    let exe = bundle(d.path(), "0.9.0");
    let k = keys();
    let tar = broken_seal_archive("0.9.1");
    let url = serve("0.9.1", sign(&k, &tar), tar);
    let a = app();
    let found = backend(&a, url, k.public.clone(), exe.clone()).check().unwrap().unwrap();
    let bytes = found.download(&mut |_, _| {}).unwrap();
    assert_eq!(found.install(&bytes).unwrap_err().code, "update_mismatch");
    assert_eq!(installed_version(&exe), "0.9.0");
    assert_eq!(siblings(d.path()), ["Font Atlas.app"], "không để rác lại");
}

#[test]
fn same_or_older_versions_are_not_offered() {
    let d = tempfile::tempdir().unwrap();
    let exe = bundle(d.path(), "0.9.0");
    let k = keys();
    for v in ["0.9.0", "0.8.9"] {
        let tar = archive(v, ID);
        let url = serve(v, sign(&k, &tar), tar);
        let a = app();
        assert!(backend(&a, url, k.public.clone(), exe.clone()).check().unwrap().is_none(), "{v}");
    }
}

#[test]
fn a_bundle_signed_by_another_key_is_refused() {
    let d = tempfile::tempdir().unwrap();
    let exe = bundle(d.path(), "0.9.0");
    let (ours, other) = (keys(), keys());
    let tar = archive("0.9.1", ID);
    let url = serve("0.9.1", sign(&other, &tar), tar);
    let a = app();
    let found = backend(&a, url, ours.public, exe.clone()).check().unwrap().unwrap();
    assert_eq!(found.download(&mut |_, _| {}).unwrap_err().code, "update_signature");
    assert_eq!(installed_version(&exe), "0.9.0");
}

/// Chữ ký không ràng buộc số phiên bản: feed ghép nhãn mới vào gói cũ đã ký thật phải bị từ chối.
#[test]
fn a_signed_bundle_that_is_not_what_the_feed_announced_is_refused() {
    let d = tempfile::tempdir().unwrap();
    let exe = bundle(d.path(), "0.9.0");
    let k = keys();
    for tar in [archive("0.8.0", ID), archive("0.9.1", "com.example.other"), b"khong phai tar".to_vec()] {
        let url = serve("0.9.1", sign(&k, &tar), tar);
        let a = app();
        let found = backend(&a, url, k.public.clone(), exe.clone()).check().unwrap().unwrap();
        assert_eq!(found.download(&mut |_, _| {}).unwrap_err().code, "update_mismatch");
    }
}

#[test]
fn network_and_feed_failures_have_their_own_codes() {
    let d = tempfile::tempdir().unwrap();
    let exe = bundle(d.path(), "0.9.0");
    let a = app();
    let k = keys();
    let err = |url: String| backend(&a, url, k.public.clone(), exe.clone()).check().err().expect("lỗi").code;
    // cổng vừa đóng: không ai nghe
    let free = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
    assert_eq!(err(format!("http://{free}/latest.json")), "update_network");
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let url = format!("http://{}/latest.json", server.server_addr().to_ip().unwrap());
    std::thread::spawn(move || {
        for req in server.incoming_requests() {
            let _ = req.respond(tiny_http::Response::from_string("<html>không phải feed"));
        }
    });
    assert_eq!(err(url), "update_feed");
}

#[test]
fn only_a_replaceable_app_bundle_is_accepted_as_target() {
    let d = tempfile::tempdir().unwrap();
    let exe = bundle(d.path(), "0.9.0");
    assert_eq!(update_tauri::install_target(&exe).unwrap(), d.path().join("Font Atlas.app"));
    let reason = |exe: &Path| {
        let e = update_tauri::install_target(exe).unwrap_err();
        assert_eq!(e.code, "update_location");
        e.detail.unwrap()["reason"].as_str().unwrap().to_string()
    };
    // binary trần (cargo run): plugin sẽ thay CẢ thư mục chứa nó
    let loose = d.path().join("target/debug/app");
    std::fs::create_dir_all(loose.parent().unwrap()).unwrap();
    std::fs::write(&loose, "x").unwrap();
    assert_eq!(reason(&loose), "not_bundle");
    let moved = bundle(&d.path().join("AppTranslocation/ABC/d"), "0.9.0");
    assert_eq!(reason(&moved), "translocated");
    let locked = d.path().join("locked");
    let exe = bundle(&locked, "0.9.0");
    let mode = |m: u32| std::fs::set_permissions(&locked, std::os::unix::fs::PermissionsExt::from_mode(m)).unwrap();
    mode(0o555);
    let r = reason(&exe);
    mode(0o755);
    assert_eq!(r, "read_only");
    // chính bundle không ghi được (vd. cài bằng tài khoản khác) dù thư mục cha ghi được
    let app_dir = locked.join("Font Atlas.app");
    let mode = |m: u32| std::fs::set_permissions(&app_dir, std::os::unix::fs::PermissionsExt::from_mode(m)).unwrap();
    mode(0o555);
    let r = reason(&exe);
    mode(0o755);
    assert_eq!(r, "read_only");
}

#[test]
fn the_feed_is_off_without_a_key_and_debug_needs_an_explicit_url() {
    let url = Some("http://127.0.0.1:1/latest.json");
    assert!(update_tauri::source(false, None, None, "").is_none(), "chưa có khoá công khai");
    let release = update_tauri::source(false, url, Some("khac"), "conf").unwrap();
    assert!(release.endpoints.is_empty() && release.pubkey == "conf", "bản release bỏ qua biến môi trường");
    assert!(update_tauri::source(true, None, None, "conf").is_none(), "bản debug không tự ra mạng thật");
    let dev = update_tauri::source(true, url, Some("test"), "").unwrap();
    assert!(dev.endpoints.len() == 1 && dev.pubkey == "test");
}

#[test]
fn debug_feed_accepts_several_endpoints_in_order_like_the_two_release_repos() {
    let two = Some("http://127.0.0.1:1/latest.json http://127.0.0.1:2/latest.json");
    let dev = update_tauri::source(true, two, Some("test"), "").unwrap();
    let ports: Vec<_> = dev.endpoints.iter().map(|u| u.port().unwrap()).collect();
    assert_eq!(ports, [1, 2], "giữ đúng thứ tự: endpoint 1 thử trước");
    let comma = update_tauri::source(true, Some("http://127.0.0.1:1/a.json, http://127.0.0.1:2/b.json"), Some("test"), "").unwrap();
    assert_eq!(comma.endpoints.len(), 2, "dấu phẩy cũng được");
    assert!(update_tauri::source(true, Some("http://127.0.0.1:1/a.json khong-phai-url"), Some("test"), "").is_none(), "một địa chỉ hỏng thì không dùng feed thử nửa vời");
    assert!(update_tauri::source(true, Some("  "), Some("test"), "").is_none(), "rỗng = không có feed thử");
    assert!(update_tauri::source(false, two, Some("khac"), "conf").unwrap().endpoints.is_empty(), "bản release luôn theo tauri.conf.json");
}

#[test]
fn a_dead_first_endpoint_falls_through_to_the_second_one() {
    let d = tempfile::tempdir().unwrap();
    let exe = bundle(d.path(), "0.9.0");
    let k = keys();
    let tar = archive("0.9.1", ID);
    let live = serve("0.9.1", sign(&k, &tar), tar.clone());
    let a = app();
    let found = backend_of(&a, vec![dead_feed(), live.clone()], k.public.clone(), exe.clone()).check().unwrap().expect("endpoint 2 phải cho ra bản mới");
    assert_eq!(found.version(), "0.9.1");
    let bytes = found.download(&mut |_, _| {}).unwrap();
    found.install(&bytes).unwrap();
    assert_eq!(installed_version(&exe), "0.9.1", "cài được từ gói của endpoint 2");
    // thứ tự ngược lại: endpoint 1 sống thì dùng luôn, endpoint 2 chết không ảnh hưởng
    let exe2 = bundle(&d.path().join("again"), "0.9.0");
    let found = backend_of(&a, vec![live, dead_feed()], k.public.clone(), exe2).check().unwrap().expect("endpoint 1 còn sống");
    assert_eq!(found.version(), "0.9.1");
}

#[test]
fn every_endpoint_dead_is_a_network_error_not_a_silent_no_update() {
    let d = tempfile::tempdir().unwrap();
    let exe = bundle(d.path(), "0.9.0");
    let a = app();
    let err = backend_of(&a, vec![dead_feed(), dead_feed()], keys().public, exe).check().err().expect("cả hai chết phải báo lỗi, không được coi là 'không có bản mới'");
    assert_eq!(err.code, "update_network", "{err:?}");
}

/// Bản release đọc `plugins.updater.endpoints` (2 mục: FontAtlas-releases rồi FontAtlas): mục đầu hỏng thì dùng mục sau.
#[test]
fn the_first_endpoint_failing_falls_back_to_the_second() {
    let d = tempfile::tempdir().unwrap();
    let exe = bundle(d.path(), "0.9.0");
    let k = keys();
    let tar = archive("0.9.1", ID);
    let live = serve("0.9.1", sign(&k, &tar), tar);
    let free = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
    let a = app_with(&[format!("http://{free}/latest.json"), live]);
    let b: Arc<dyn UpdateBackend> = Arc::new(TauriBackend::new(a.handle().clone(), Source { endpoints: Vec::new(), pubkey: k.public.clone() }, Some(exe)));
    let found = b.check().unwrap().expect("mục sau trả bản mới");
    assert_eq!(found.version(), "0.9.1");
}

/// Cấu hình thật: đúng hai endpoint, theo thứ tự (repo công khai trước, repo nguồn sau).
#[test]
fn the_shipped_config_lists_both_release_repos_in_order() {
    let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let eps: Vec<&str> = conf["plugins"]["updater"]["endpoints"].as_array().unwrap().iter().map(|v| v.as_str().unwrap()).collect();
    assert_eq!(eps, [
        "https://github.com/vietx2811/FontAtlas-releases/releases/latest/download/latest.json",
        "https://github.com/vietx2811/FontAtlas/releases/latest/download/latest.json",
    ]);
}
