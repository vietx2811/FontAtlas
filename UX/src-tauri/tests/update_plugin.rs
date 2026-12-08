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
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<plist version=\"1.0\"><dict><key>CFBundleShortVersionString</key><string>{version}</string><key>CFBundleIdentifier</key><string>{identifier}</string></dict></plist>\n"
    )
}

/// Bundle giả `<root>/Font Atlas.app`; trả đường dẫn "file chạy".
fn bundle(root: &Path, version: &str) -> PathBuf {
    let macos = root.join("Font Atlas.app/Contents/MacOS");
    std::fs::create_dir_all(&macos).unwrap();
    std::fs::write(macos.join("app"), version).unwrap();
    std::fs::write(macos.parent().unwrap().join("Info.plist"), info_plist(version, ID)).unwrap();
    macos.join("app")
}

fn archive(version: &str, identifier: &str) -> Vec<u8> {
    let mut t = tar::Builder::new(flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast()));
    for (path, body) in [("Font Atlas.app/Contents/Info.plist", info_plist(version, identifier)), ("Font Atlas.app/Contents/MacOS/app", version.to_string())] {
        let mut h = tar::Header::new_gnu();
        h.set_size(body.len() as u64);
        h.set_mode(0o755);
        h.set_cksum();
        t.append_data(&mut h, path, body.as_bytes()).unwrap();
    }
    t.into_inner().unwrap().finish().unwrap()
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
    let mut ctx = tauri::test::mock_context(tauri::test::noop_assets());
    ctx.config_mut().identifier = ID.into();
    ctx.config_mut().plugins.0.insert("updater".into(), serde_json::json!({ "pubkey": "", "endpoints": [] }));
    ctx.package_info_mut().version = "0.9.0".parse().unwrap();
    tauri::test::mock_builder().plugin(tauri_plugin_updater::Builder::new().build()).build(ctx).unwrap()
}

fn backend(a: &tauri::App<tauri::test::MockRuntime>, url: String, pubkey: String, exe: PathBuf) -> Arc<dyn UpdateBackend> {
    Arc::new(TauriBackend::new(a.handle().clone(), Source { endpoint: Some(url.parse().unwrap()), pubkey }, Some(exe)))
}

fn installed_version(exe: &Path) -> String {
    std::fs::read_to_string(exe).unwrap()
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
    let tmp = std::env::temp_dir();
    let exe = bundle(d.path(), "0.9.0");
    assert_eq!(update_tauri::install_target(&exe, &tmp).unwrap(), d.path().join("Font Atlas.app"));
    let reason = |exe: &Path| {
        let e = update_tauri::install_target(exe, &tmp).unwrap_err();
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
}

#[test]
fn the_feed_is_off_without_a_key_and_debug_needs_an_explicit_url() {
    let url = Some("http://127.0.0.1:1/latest.json");
    assert!(update_tauri::source(false, None, None, "").is_none(), "chưa có khoá công khai");
    let release = update_tauri::source(false, url, Some("khac"), "conf").unwrap();
    assert!(release.endpoint.is_none() && release.pubkey == "conf", "bản release bỏ qua biến môi trường");
    assert!(update_tauri::source(true, None, None, "conf").is_none(), "bản debug không tự ra mạng thật");
    let dev = update_tauri::source(true, url, Some("test"), "").unwrap();
    assert!(dev.endpoint.is_some() && dev.pubkey == "test");
}
