//! Library M5 (06): quy tắc ghim khi bật font + ưu tiên bản Library (thư mục tạm, FakeEngine).
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use app_lib::dto::activation::FileOutcomeDto;
use app_lib::dto::library::FaceKeyDto;
use app_lib::services::{activation, boot, library_home, sources};
use app_lib::state::{AppDirs, AppState};
use fontatlas_activate::{ActivationService, FakeEngine};

fn roboto() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures/roboto.ttf")
}

fn setup(root: &Path) -> (Arc<AppState>, [u8; 32], FaceKeyDto, PathBuf) {
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(ActivationService::new(FakeEngine::new())));
    boot::run_boot(&st);
    let dir = root.join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::copy(roboto(), dir.join("roboto.ttf")).unwrap();
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    let h: Vec<u8> = st.with_store(|s| Ok(s.conn().query_row("SELECT hash FROM files", [], |r| r.get(0)).unwrap())).unwrap();
    let h: [u8; 32] = h.try_into().unwrap();
    let key = FaceKeyDto { hash_hex: blake3::Hash::from_bytes(h).to_hex().to_string(), face_index: 0 };
    (st, h, key, dir.join("roboto.ttf"))
}

fn wait(what: &str, f: impl Fn() -> bool) {
    let t = Instant::now();
    while t.elapsed() < Duration::from_secs(20) {
        if f() {
            return;
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    panic!("hết giờ chờ: {what}");
}

#[test]
fn activating_queues_a_library_copy_and_later_activation_prefers_it_when_the_original_is_gone() {
    let d = tempfile::tempdir().unwrap();
    let (st, h, key, orig) = setup(d.path());
    let r = activation::activate(&st, std::slice::from_ref(&key), None, false, &mut |_| {}).unwrap();
    assert!(matches!(r.results[0].outcome, FileOutcomeDto::Activated));
    activation::queue_library_copies(&st, &r);
    wait("bản chép", || library_home::library_location(&st, &h).is_some() && st.tasks.list().tasks.is_empty());
    let lib = library_home::library_location(&st, &h).unwrap();

    // bỏ bật, xoá bản gốc: bật lại phải dùng bản Library
    activation::deactivate(&st, std::slice::from_ref(&key), true, &mut |_| {}).unwrap();
    std::fs::remove_file(&orig).unwrap();
    let r2 = activation::activate(&st, std::slice::from_ref(&key), None, false, &mut |_| {}).unwrap();
    assert!(matches!(r2.results[0].outcome, FileOutcomeDto::Activated), "{:?}", r2.results[0].outcome);
    assert_eq!(r2.results[0].path.as_deref().map(|p| std::fs::canonicalize(p).unwrap()), Some(std::fs::canonicalize(lib).unwrap()));
}

#[test]
fn already_active_or_failed_results_queue_nothing_extra_and_second_call_is_idempotent() {
    let d = tempfile::tempdir().unwrap();
    let (st, h, key, _orig) = setup(d.path());
    let r = activation::activate(&st, std::slice::from_ref(&key), None, false, &mut |_| {}).unwrap();
    activation::queue_library_copies(&st, &r);
    activation::queue_library_copies(&st, &r);
    wait("bản chép", || library_home::library_location(&st, &h).is_some() && st.tasks.list().tasks.is_empty());
    activation::queue_library_copies(&st, &r); // đã có bản: không xếp lại, không lỗi
    assert_eq!(st.with_store(|s| Ok(s.library_queue_stats()?)).unwrap(), Default::default());
}
