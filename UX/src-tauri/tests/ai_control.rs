//! MCP v2 M2: AI bật/tắt font — giới hạn, nhật ký, Hoàn tác, công tắc (FakeEngine, thư mục tạm; không đụng ~/Library/Fonts).
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use app_lib::dto::library::FaceKeyDto;
use app_lib::services::ai_control::{self, AiAction, AiRequest};
use app_lib::services::{boot, sources};
use app_lib::state::{AppDirs, AppState};
use fontatlas_activate::{ActivationService, FakeEngine};

fn roboto() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures/roboto.ttf")
}

fn setup(root: &Path) -> (Arc<AppState>, FaceKeyDto) {
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(ActivationService::new(FakeEngine::new())));
    boot::run_boot(&st);
    let dir = root.join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::copy(roboto(), dir.join("roboto.ttf")).unwrap();
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    let h: Vec<u8> = st.with_store(|s| Ok(s.conn().query_row("SELECT hash FROM files", [], |r| r.get(0)).unwrap())).unwrap();
    let h: [u8; 32] = h.try_into().unwrap();
    (st, FaceKeyDto { hash_hex: blake3::Hash::from_bytes(h).to_hex().to_string(), face_index: 0 })
}

fn req(action: AiAction, faces: Vec<FaceKeyDto>) -> AiRequest {
    AiRequest { action, app: "Claude\u{202E}Desktop".into(), faces, scope: None }
}

fn active(st: &AppState) -> usize {
    st.with_store(|s| Ok(s.activation_rows().unwrap().iter().filter(|a| a.state == fontatlas_store::DesiredState::Active).count())).unwrap()
}

#[test]
fn ai_activates_logs_and_undoes_and_rate_limits() {
    let tmp = tempfile::tempdir().unwrap();
    let (st, key) = setup(tmp.path());

    let out = ai_control::handle(&st, req(AiAction::Activate, vec![key.clone()])).unwrap();
    assert_eq!((out.done.len(), out.skipped.len(), out.failed.len()), (1, 0, 0), "{out:?}");
    assert_eq!(out.app, "ClaudeDesktop", "ký tự đảo chiều bị bỏ");
    assert_eq!(active(&st), 1);

    // lần hai: đã bật → bỏ qua có mã, không lỗi
    let again = ai_control::handle(&st, req(AiAction::Activate, vec![key.clone()])).unwrap();
    assert_eq!(again.skipped[0].code, "already_active");

    // nhật ký: hai dòng, chỉ số lượng
    let page = ai_control::list_log(&st, 0, 10).unwrap();
    let log = page.entries;
    assert_eq!((page.total, log.len()), (2, 2));
    assert_eq!(log[0].skip_codes, vec!["already_active".to_string()]);
    assert!(log[1].can_undo && !log[0].can_undo, "{log:?}");
    assert_eq!((log[0].done, log[0].skipped), (0, 1));

    // Hoàn tác lần bật đầu → tắt; không hoàn tác hai lần
    ai_control::undo(&st, out.log_id).unwrap();
    assert_eq!(active(&st), 0);
    assert_eq!(ai_control::undo(&st, out.log_id).unwrap_err().code, "already_undone");

    // tắt rồi hoàn tác → bật lại
    ai_control::handle(&st, req(AiAction::Activate, vec![key.clone()])).unwrap();
    let off = ai_control::handle(&st, req(AiAction::Deactivate, vec![key.clone()])).unwrap();
    assert_eq!(off.done.len(), 1);
    assert_eq!(active(&st), 0);
    ai_control::undo(&st, off.log_id).unwrap();
    assert_eq!(active(&st), 1);

    // trần mỗi lần
    let many: Vec<FaceKeyDto> = (0..51).map(|i| FaceKeyDto { hash_hex: key.hash_hex.clone(), face_index: i }).collect();
    assert_eq!(ai_control::handle(&st, req(AiAction::Activate, many)).unwrap_err().code, "invalid_arg");
    assert_eq!(ai_control::handle(&st, req(AiAction::Activate, vec![])).unwrap_err().code, "invalid_arg");

    // trần mỗi giờ: dòng nhật ký giả 197 face đã xét → lần sau (8 face) bị chặn; bị chặn không cộng vào hạn mức
    let used: i64 = st.with_store(|s| Ok(s.conn().query_row("SELECT COALESCE(SUM(done + skipped + failed), 0) FROM u.ai_log", [], |r| r.get(0)).unwrap())).unwrap();
    let fill = 197 - used; // còn đúng 3 chỗ
    st.with_store(|s| {
        s.conn().execute("INSERT INTO u.ai_log (ts, app, action, requested, done, skipped, failed) VALUES (strftime('%s','now'), 'x', 'activate', ?1, ?1, 0, 0)", [fill]).unwrap();
        Ok(())
    })
    .unwrap();
    let eight: Vec<FaceKeyDto> = (0..8).map(|i| FaceKeyDto { hash_hex: key.hash_hex.clone(), face_index: i }).collect();
    let rows_before = ai_control::list_log(&st, 0, 1000).unwrap().total;
    for _ in 0..5 {
        let more = ai_control::handle(&st, req(AiAction::Deactivate, eight.clone())).unwrap();
        assert!(more.skipped.iter().all(|i| i.code == "rate_limited") && more.done.is_empty(), "{more:?}");
    }
    assert_eq!(active(&st), 1, "bị chặn thì không đổi gì");
    let page = ai_control::list_log(&st, 0, 1000).unwrap();
    assert_eq!(page.total, rows_before + 1, "năm lần bị từ chối gộp thành một dòng");
    // hạn mức không bị lần từ chối ăn thêm: còn 3 chỗ (200-197), một face vẫn làm được
    let one = ai_control::handle(&st, req(AiAction::Deactivate, vec![key.clone()])).unwrap();
    assert_eq!(one.done.len(), 1, "{one:?}");

    // xoá nhật ký không "mở khoá" hạn mức: dòng thật trong 1 giờ vẫn còn
    ai_control::clear_log(&st).unwrap();
    let again = ai_control::handle(&st, req(AiAction::Deactivate, eight)).unwrap();
    assert!(again.skipped.iter().all(|i| i.code == "rate_limited"), "{again:?}");
}

#[test]
fn parallel_calls_cannot_exceed_the_hourly_limit() {
    let tmp = tempfile::tempdir().unwrap();
    let (st, key) = setup(tmp.path());
    let mk = |from: u32| -> Vec<FaceKeyDto> { (from..from + 50).map(|i| FaceKeyDto { hash_hex: key.hash_hex.clone(), face_index: i }).collect() };
    let hs: Vec<_> = (0..8u32)
        .map(|n| {
            let st = st.clone();
            let faces = mk(n * 50);
            std::thread::spawn(move || ai_control::handle(&st, req(AiAction::Activate, faces)).unwrap())
        })
        .collect();
    let outs: Vec<_> = hs.into_iter().map(|h| h.join().unwrap()).collect();
    let examined: usize = outs.iter().filter(|o| !o.skipped.iter().any(|i| i.code == "rate_limited")).map(|_| 50).sum();
    assert!(examined <= 200, "{examined} face được xét song song, vượt 200");
    assert!(outs.iter().any(|o| o.skipped.iter().any(|i| i.code == "rate_limited")), "một số lệnh phải bị chặn");
}

#[test]
fn undo_claims_atomically_and_leaves_what_the_user_changed() {
    let tmp = tempfile::tempdir().unwrap();
    let (st, key) = setup(tmp.path());
    let on = ai_control::handle(&st, req(AiAction::Activate, vec![key.clone()])).unwrap();
    // người dùng tự tắt rồi bật lại ở phạm vi khác sau lệnh của AI → hoàn tác vẫn chạy, không lỗi, và không báo sai
    let first = ai_control::undo(&st, on.log_id).unwrap();
    assert!(first.undone);
    assert_eq!(ai_control::undo(&st, on.log_id).unwrap_err().code, "already_undone");
    assert_eq!(ai_control::undo(&st, 9999).unwrap_err().code, "not_found");
    // đọc theo id: dòng cũ vẫn hoàn tác được dù đã có > 1000 dòng mới hơn
    st.with_store(|s| {
        let c = s.conn();
        for _ in 0..1100 {
            c.execute("INSERT INTO u.ai_log (ts, app, action, requested, done, skipped, failed) VALUES (strftime('%s','now'), 'x', 'activate', 0, 0, 0, 0)", []).unwrap();
        }
        Ok(())
    })
    .unwrap();
    let on2 = ai_control::handle(&st, req(AiAction::Activate, vec![key.clone()])).unwrap();
    st.with_store(|s| {
        let c = s.conn();
        for _ in 0..1100 {
            c.execute("INSERT INTO u.ai_log (ts, app, action, requested, done, skipped, failed) VALUES (strftime('%s','now'), 'x', 'activate', 0, 0, 0, 0)", []).unwrap();
        }
        Ok(())
    })
    .unwrap();
    assert!(ai_control::undo(&st, on2.log_id).unwrap().undone);
    assert_eq!(active(&st), 0);
    // font đã tắt từ trước (người dùng tự làm) không bị bật lại/tắt lại sai: hoàn tác lệnh tắt khi font đang bật thì để nguyên
    let on3 = ai_control::handle(&st, req(AiAction::Activate, vec![key.clone()])).unwrap();
    let off = ai_control::handle(&st, req(AiAction::Deactivate, vec![key.clone()])).unwrap();
    ai_control::handle(&st, req(AiAction::Activate, vec![key.clone()])).unwrap(); // người dùng/AI bật lại
    assert!(ai_control::undo(&st, off.log_id).unwrap().undone);
    assert_eq!(active(&st), 1);
    let _ = on3;
}

#[test]
fn open_only_is_enforced_inside_the_app_and_hash_case_is_normalised() {
    let tmp = tempfile::tempdir().unwrap();
    let (st, key) = setup(tmp.path());
    // hash viết hoa vẫn là cùng face
    let upper = FaceKeyDto { hash_hex: key.hash_hex.to_uppercase(), face_index: 0 };
    let out = ai_control::handle(&st, req(AiAction::Activate, vec![upper])).unwrap();
    assert_eq!(out.done.len(), 1, "{out:?}");
    ai_control::handle(&st, req(AiAction::Deactivate, vec![key.clone()])).unwrap();
    // công tắc giấy phép mở bật + font không mở → app từ chối dù MCP đã cho qua
    st.with_store(|s| {
        s.set_setting("ai_mcp_open_only", "1").unwrap();
        s.conn().execute("UPDATE faces SET license_class = 'other'", []).unwrap();
        Ok(())
    })
    .unwrap();
    let out = ai_control::handle(&st, req(AiAction::Activate, vec![key])).unwrap();
    assert!(out.done.is_empty() && out.skipped[0].code == "not_available", "{out:?}");
    assert_eq!(active(&st), 0);
}

#[test]
fn switch_off_blocks_everything_and_old_log_is_pruned() {
    let tmp = tempfile::tempdir().unwrap();
    let (st, key) = setup(tmp.path());
    assert!(ai_control::enabled(&st).unwrap(), "mặc định BẬT");
    ai_control::set_enabled(&st, false).unwrap();
    assert_eq!(ai_control::handle(&st, req(AiAction::Activate, vec![key.clone()])).unwrap_err().code, "ai_activate_disabled");
    assert_eq!(active(&st), 0);
    ai_control::set_enabled(&st, true).unwrap();
    st.with_store(|s| {
        s.conn().execute("INSERT INTO u.ai_log (ts, app, action, requested, done, skipped, failed) VALUES (1, 'old', 'activate', 1, 1, 0, 0)", []).unwrap();
        Ok(())
    })
    .unwrap();
    assert!(ai_control::list_log(&st, 0, 10).unwrap().entries.is_empty(), "nhật ký quá 30 ngày bị xoá");
    ai_control::handle(&st, req(AiAction::Activate, vec![key])).unwrap();
    // xoá nhật ký giữ dòng thật trong 1 giờ (bộ đếm hạn mức)
    ai_control::clear_log(&st).unwrap();
    assert_eq!(ai_control::list_log(&st, 0, 10).unwrap().entries.len(), 1);
}

#[test]
fn socket_roundtrip_is_owner_only_and_stale_sockets_are_replaced() {
    use std::os::unix::fs::PermissionsExt;
    let tmp = tempfile::Builder::new().prefix("s").tempdir_in("/tmp").unwrap();
    let (st, key) = setup(tmp.path());
    let seen = Arc::new(std::sync::Mutex::new(Vec::new()));
    let s2 = seen.clone();
    // một socket cũ không ai nghe (app đã sập) bị thay
    let path = app_lib::services::ai_socket::socket_path(&st.dirs.data);
    drop(std::os::unix::net::UnixListener::bind(&path).unwrap());
    assert!(path.exists());
    let p = app_lib::services::ai_socket::start(st.clone(), move |o| s2.lock().unwrap().push(o.log_id)).expect("socket mở được");
    assert_eq!(std::fs::metadata(&p).unwrap().permissions().mode() & 0o777, 0o600);

    let out = app_lib::services::ai_socket::send(&st.dirs.data, req(AiAction::Activate, vec![key.clone()])).unwrap();
    assert_eq!(out.done.len(), 1);
    assert_eq!(active(&st), 1);
    assert_eq!(*seen.lock().unwrap(), vec![out.log_id], "app được báo để hiện toast");
    // lỗi tham số đi qua dưới dạng mã
    assert_eq!(app_lib::services::ai_socket::send(&st.dirs.data, req(AiAction::Activate, vec![])).unwrap_err(), "invalid_arg");
    // một app thứ hai không giành được socket đang có người nghe
    let st2 = AppState::new(AppDirs::under(&st.dirs.data), Box::new(ActivationService::new(FakeEngine::new())));
    assert!(app_lib::services::ai_socket::start(st2, |_| {}).is_none());
    // app không chạy
    let none = tempfile::tempdir_in("/tmp").unwrap();
    assert_eq!(app_lib::services::ai_socket::send(none.path(), req(AiAction::Activate, vec![key])).unwrap_err(), "app_not_running");
    // file thường trùng tên socket không bị xoá
    let other = tempfile::tempdir_in("/tmp").unwrap();
    std::fs::write(other.path().join("mcp.sock"), b"x").unwrap();
    let st3 = AppState::new(AppDirs::under(other.path()), Box::new(ActivationService::new(FakeEngine::new())));
    assert!(app_lib::services::ai_socket::start(st3, |_| {}).is_none());
    assert_eq!(std::fs::read(other.path().join("mcp.sock")).unwrap(), b"x");
}

#[test]
fn a_long_data_dir_falls_back_to_a_private_short_socket_path() {
    use std::os::unix::fs::PermissionsExt;
    let tmp = tempfile::Builder::new().prefix("s").tempdir_in("/tmp").unwrap();
    let long = tmp.path().join("a".repeat(60)).join("b".repeat(40));
    std::fs::create_dir_all(&long).unwrap();
    let (st, key) = setup(&long);
    let path = app_lib::services::ai_socket::socket_path(&st.dirs.data);
    assert!(path.to_string_lossy().starts_with("/tmp/fontatlas-") && path.as_os_str().len() < 100, "{path:?}");
    let p = app_lib::services::ai_socket::start(st.clone(), |_| {}).expect("dự phòng mở được");
    assert_eq!(std::fs::metadata(p.parent().unwrap()).unwrap().permissions().mode() & 0o777, 0o700);
    let out = app_lib::services::ai_socket::send(&st.dirs.data, req(AiAction::Activate, vec![key])).unwrap();
    assert_eq!(out.done.len(), 1);
    app_lib::services::ai_socket::stop(&st.dirs.data);
    assert!(!path.exists());
}

#[test]
fn share_log_is_pruned_path_is_rate_limited_and_bytes_are_clamped() {
    use app_lib::services::ai_control::{ShareKind, ShareRequest, MAX_FILE_BYTES, MAX_PATHS_PER_MIN};
    let tmp = tempfile::tempdir().unwrap();
    let (st, _) = setup(tmp.path());
    st.with_store(|s| {
        s.set_setting(ai_control::SETTING_PATHS, "1").unwrap();
        s.conn().execute("INSERT INTO u.ai_share_log (ts, app, kind, bytes, license_class) VALUES (1, 'old', 'path', 0, NULL)", []).unwrap();
        Ok(())
    })
    .unwrap();
    assert!(ai_control::list_share_log(&st, 10).unwrap().is_empty(), "nhật ký gửi quá 30 ngày bị xoá");
    let r = |bytes: u64, class: Option<&str>| ShareRequest { kind: ShareKind::Path, app: "t".into(), bytes, license_class: class.map(String::from) };
    ai_control::share_record(&st, r(u64::MAX, Some(""))).unwrap();
    let e = &ai_control::list_share_log(&st, 10).unwrap()[0];
    assert!(e.bytes >= 0 && e.bytes as u64 <= MAX_FILE_BYTES, "bytes bị kẹp, không âm: {}", e.bytes);
    assert_eq!(e.license_class.as_deref(), Some("unknown"));
    for _ in 1..MAX_PATHS_PER_MIN {
        ai_control::share_record(&st, r(0, Some("ofl"))).unwrap();
    }
    assert_eq!(ai_control::share_record(&st, r(0, Some("ofl"))).unwrap_err().code, "rate_limited");
}
