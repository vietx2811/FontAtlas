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

    // trần mỗi giờ: dòng nhật ký giả 199 face → lần tiếp theo (2 face) bị chặn, 1 face còn được
    st.with_store(|s| {
        s.conn().execute("INSERT INTO u.ai_log (ts, app, action, requested, done, skipped, failed) VALUES (strftime('%s','now'), 'x', 'activate', 197, 0, 0, 0)", []).unwrap();
        Ok(())
    })
    .unwrap();
    let used: i64 = st.with_store(|s| Ok(s.conn().query_row("SELECT SUM(requested) FROM u.ai_log", [], |r| r.get(0)).unwrap())).unwrap();
    assert!(used >= 197);
    let more = ai_control::handle(&st, req(AiAction::Deactivate, vec![key.clone(), FaceKeyDto { hash_hex: key.hash_hex.clone(), face_index: 1 }, FaceKeyDto { hash_hex: key.hash_hex.clone(), face_index: 2 }, FaceKeyDto { hash_hex: key.hash_hex.clone(), face_index: 3 }, FaceKeyDto { hash_hex: key.hash_hex.clone(), face_index: 4 }, FaceKeyDto { hash_hex: key.hash_hex.clone(), face_index: 5 }, FaceKeyDto { hash_hex: key.hash_hex.clone(), face_index: 6 }, FaceKeyDto { hash_hex: key.hash_hex.clone(), face_index: 7 }])).unwrap();
    assert!(more.skipped.iter().all(|i| i.code == "rate_limited") && more.done.is_empty(), "{more:?}");
    assert_eq!(active(&st), 1, "bị chặn thì không đổi gì");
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
    ai_control::clear_log(&st).unwrap();
    assert!(ai_control::list_log(&st, 0, 10).unwrap().entries.is_empty());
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
