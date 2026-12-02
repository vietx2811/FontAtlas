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


/// Engine giả dùng chung để test đọc được các đăng ký thật sự (khác với kiểm `state = active` trong sổ).
struct Shared(Arc<FakeEngine>);
impl fontatlas_activate::ActivationEngine for Shared {
    fn method(&self) -> &'static str {
        self.0.method()
    }
    fn register(&self, p: &Path, s: fontatlas_activate::Scope) -> Result<(), fontatlas_activate::EngineError> {
        self.0.register(p, s)
    }
    fn unregister(&self, p: &Path, s: fontatlas_activate::Scope) -> Result<(), fontatlas_activate::EngineError> {
        self.0.unregister(p, s)
    }
    fn available_postscript_names(&self) -> Result<std::collections::HashSet<String>, fontatlas_activate::EngineError> {
        self.0.available_postscript_names()
    }
    fn providers(&self, ps: &str) -> Result<Vec<PathBuf>, fontatlas_activate::EngineError> {
        self.0.providers(ps)
    }
    fn postscript_names_in_file(&self, p: &Path) -> Result<Vec<String>, fontatlas_activate::EngineError> {
        self.0.postscript_names_in_file(p)
    }
}

fn setup_shared(root: &Path) -> (Arc<AppState>, Arc<FakeEngine>, [u8; 32], FaceKeyDto, PathBuf) {
    let eng = Arc::new(FakeEngine::new());
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(ActivationService::new(Shared(eng.clone()))));
    boot::run_boot(&st);
    let dir = root.join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::copy(roboto(), dir.join("roboto.ttf")).unwrap();
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    let h: Vec<u8> = st.with_store(|s| Ok(s.conn().query_row("SELECT hash FROM files", [], |r| r.get(0)).unwrap())).unwrap();
    let h: [u8; 32] = h.try_into().unwrap();
    let key = FaceKeyDto { hash_hex: blake3::Hash::from_bytes(h).to_hex().to_string(), face_index: 0 };
    (st, eng, h, key, dir.join("roboto.ttf"))
}

fn registered(eng: &FakeEngine) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = eng.registrations().into_iter().map(|(p, _)| std::fs::canonicalize(&p).unwrap_or(p)).collect();
    v.sort();
    v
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

#[test]
fn same_postscript_name_with_different_content_keeps_both_copies_and_asks_once() {
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(ActivationService::new(FakeEngine::new())));
    boot::run_boot(&st);
    let (a, b) = (d.path().join("A"), d.path().join("B"));
    std::fs::create_dir_all(&a).unwrap();
    std::fs::create_dir_all(&b).unwrap();
    let bytes = std::fs::read(roboto()).unwrap();
    let mut other = bytes.clone();
    let n = other.len();
    other[n - 1] ^= 0xFF; // cùng tên, khác nội dung (hash khác)
    std::fs::write(a.join("roboto.ttf"), &bytes).unwrap();
    std::fs::write(b.join("roboto.ttf"), &other).unwrap();
    for dir in [&a, &b] {
        sources::add_source(&st, dir.to_str().unwrap()).unwrap();
        assert!(st.scans.wait_idle(Duration::from_secs(60)));
    }
    let hashes: Vec<[u8; 32]> = st
        .with_store(|s| {
            let mut q = s.conn().prepare("SELECT hash FROM files ORDER BY hash").unwrap();
            let v: Vec<Vec<u8>> = q.query_map([], |r| r.get(0)).unwrap().flatten().collect();
            Ok(v)
        })
        .unwrap()
        .into_iter()
        .map(|h| h.try_into().unwrap())
        .collect();
    assert_eq!(hashes.len(), 2, "hai file khác hash");
    let keys: Vec<FaceKeyDto> = hashes.iter().map(|h| FaceKeyDto { hash_hex: blake3::Hash::from_bytes(*h).to_hex().to_string(), face_index: 0 }).collect();

    // chép cả hai: không đè nhau
    app_lib::services::library_copy::queue(&st, &hashes, true).unwrap();
    wait("hai bản chép", || hashes.iter().all(|h| library_home::library_location(&st, h).is_some()) && st.tasks.list().tasks.is_empty());
    let (l0, l1) = (library_home::library_location(&st, &hashes[0]).unwrap(), library_home::library_location(&st, &hashes[1]).unwrap());
    assert_ne!(l0, l1, "không đè");
    assert!(l0.is_file() && l1.is_file());
    let mut contents = vec![std::fs::read(&l0).unwrap(), std::fs::read(&l1).unwrap()];
    contents.sort();
    let mut want = vec![bytes, other];
    want.sort();
    assert_eq!(contents, want, "không mất bản nào");

    // bật cả hai: luồng xung đột hỏi một lần, không tự đè
    let r = activation::activate(&st, &keys, None, false, &mut |_| {}).unwrap();
    let asks = r.results.iter().filter(|x| matches!(x.outcome, FileOutcomeDto::NeedsConfirmation { .. })).count();
    let done = r.results.iter().filter(|x| matches!(x.outcome, FileOutcomeDto::Activated)).count();
    assert_eq!((asks, done), (1, 1), "{:?}", r.results.iter().map(|x| &x.outcome).collect::<Vec<_>>());
    assert!(l0.is_file() && l1.is_file());
}

#[test]
fn moving_the_library_reactivates_active_fonts_from_the_new_location() {
    let d = tempfile::tempdir().unwrap();
    let (st, h, key, _orig) = setup(d.path());
    let r = activation::activate(&st, std::slice::from_ref(&key), None, false, &mut |_| {}).unwrap();
    activation::queue_library_copies(&st, &r);
    wait("bản chép", || library_home::library_location(&st, &h).is_some() && st.tasks.list().tasks.is_empty());
    let dest = d.path().join("elsewhere/Lib");
    let id = app_lib::services::library_move::start(&st, dest.to_str().unwrap()).unwrap();
    wait("chuyển xong", || st.tasks.list().tasks.iter().all(|t| t.id != id));
    assert!(dest.join("Roboto/roboto.ttf").is_file());
    // font vẫn BẬT, và nay bật từ bản ở chỗ mới (không trỏ vào thư mục Library cũ)
    wait("bật lại", || {
        st.with_store(|s| Ok(s.activation_row(&h)?)).unwrap().is_some_and(|a| {
            format!("{:?}", a.state) == "Active" && a.active_path.as_deref().is_some_and(|p| std::fs::canonicalize(p).ok() == std::fs::canonicalize(dest.join("Roboto/roboto.ttf")).ok())
        })
    });
}

#[test]
fn moving_the_library_to_another_volume_copies_verified_trashes_the_old_and_reactivates() {
    use std::os::unix::fs::MetadataExt;
    // Thư mục trên MỘT Ổ KHÁC thư mục tạm, đặt qua biến môi trường; không có thì bỏ qua.
    let Some(spare) = std::env::var_os("FONTATLAS_TEST_OTHER_VOLUME_DIR").map(PathBuf::from).filter(|p| p.is_dir()) else { return };
    let d = tempfile::tempdir().unwrap();
    let other = tempfile::tempdir_in(&spare).unwrap();
    if std::fs::metadata(other.path()).unwrap().dev() == std::fs::metadata(d.path()).unwrap().dev() {
        return; // cùng ổ: không kiểm được đường chép
    }
    let (st, h, key, orig) = setup(d.path());
    let r = activation::activate(&st, std::slice::from_ref(&key), None, false, &mut |_| {}).unwrap();
    activation::queue_library_copies(&st, &r);
    wait("bản chép", || library_home::library_location(&st, &h).is_some() && st.tasks.list().tasks.is_empty());
    let old_root = library_home::root(&st);
    let old_copy = library_home::library_location(&st, &h).unwrap();
    let before = std::fs::read(&old_copy).unwrap();

    let dest = other.path().join("Lib");
    let id = app_lib::services::library_move::start(&st, dest.to_str().unwrap()).unwrap();
    wait("chuyển xong", || st.tasks.list().tasks.iter().all(|t| t.id != id));
    let new_copy = dest.join("Roboto/roboto.ttf");
    assert_eq!(std::fs::read(&new_copy).unwrap(), before, "bản chép khác ổ giống từng byte");
    assert!(!old_copy.exists(), "bản cũ đã đi vào Thùng rác (giả trong thư mục dữ liệu)");
    assert!(!old_root.exists() || std::fs::read_dir(&old_root).unwrap().next().is_none());
    assert!(orig.is_file(), "bản gốc ngoài Library không đụng");
    assert_eq!(library_home::library_location(&st, &h).as_deref(), Some(new_copy.as_path()));
    wait("bật lại từ chỗ mới", || {
        st.with_store(|s| Ok(s.activation_row(&h)?)).unwrap().is_some_and(|a| {
            format!("{:?}", a.state) == "Active" && a.active_path.as_deref().is_some_and(|p| std::fs::canonicalize(p).ok() == std::fs::canonicalize(&new_copy).ok())
        })
    });
}

/// Engine thật của Library: sau khi chuyển, font ĐANG BẬT phải được đăng ký ở đường mới và KHÔNG còn đăng ký đường cũ (chứ không chỉ
/// sổ ghi "active").
fn assert_moved_registration(eng: &FakeEngine, st: &AppState, h: &[u8; 32], new_copy: &Path) {
    wait("đăng ký sang đường mới", || {
        let regs = registered(eng);
        regs == vec![std::fs::canonicalize(new_copy).unwrap()]
    });
    let row = st.with_store(|s| Ok(s.activation_row(h)?)).unwrap().unwrap();
    assert_eq!(format!("{:?}", row.state), "Active");
    assert_eq!(std::fs::canonicalize(row.active_path.unwrap()).unwrap(), std::fs::canonicalize(new_copy).unwrap());
}

#[test]
fn engine_registration_follows_a_same_volume_library_move() {
    let d = tempfile::tempdir().unwrap();
    let (st, eng, h, key, _orig) = setup_shared(d.path());
    let r = activation::activate(&st, std::slice::from_ref(&key), None, false, &mut |_| {}).unwrap();
    activation::queue_library_copies(&st, &r);
    wait("bản chép", || library_home::library_location(&st, &h).is_some() && st.tasks.list().tasks.is_empty());
    let dest = library_home::canonical(&d.path().join("elsewhere/Lib")).unwrap();
    let id = app_lib::services::library_move::start(&st, dest.to_str().unwrap()).unwrap();
    wait("chuyển xong", || st.tasks.list().tasks.iter().all(|t| t.id != id));
    // engine từng đăng ký bản gốc ngoài Library; nay phải là bản trong Library mới (đăng ký MỚI trước, gỡ cũ sau → không sót)
    assert!(registered(&eng).len() <= 2);
    wait("chỉ còn đường mới", || registered(&eng).len() == 1 || { registered(&eng).iter().all(|p| p.starts_with(std::fs::canonicalize(&dest).unwrap())) });
    let regs = registered(&eng);
    assert!(regs.iter().any(|p| p.starts_with(std::fs::canonicalize(&dest).unwrap())), "đã đăng ký đường mới: {regs:?}");
}

#[test]
fn engine_registration_follows_a_cross_volume_library_move_and_nothing_stays_on_the_trashed_path() {
    use std::os::unix::fs::MetadataExt;
    let Some(spare) = std::env::var_os("FONTATLAS_TEST_OTHER_VOLUME_DIR").map(PathBuf::from).filter(|p| p.is_dir()) else { return };
    let d = tempfile::tempdir().unwrap();
    let other = tempfile::tempdir_in(&spare).unwrap();
    if std::fs::metadata(other.path()).unwrap().dev() == std::fs::metadata(d.path()).unwrap().dev() {
        return;
    }
    let (st, eng, h, key, orig) = setup_shared(d.path());
    // font bật TỪ BẢN TRONG LIBRARY (đã chép trước): hủy bản gốc để chắc chắn đăng ký nằm ở Library
    let r0 = activation::activate(&st, std::slice::from_ref(&key), None, false, &mut |_| {}).unwrap();
    activation::queue_library_copies(&st, &r0);
    wait("bản chép", || library_home::library_location(&st, &h).is_some() && st.tasks.list().tasks.is_empty());
    activation::deactivate(&st, std::slice::from_ref(&key), true, &mut |_| {}).unwrap();
    std::fs::remove_file(&orig).unwrap();
    activation::activate(&st, std::slice::from_ref(&key), None, false, &mut |_| {}).unwrap();
    let old_copy = library_home::library_location(&st, &h).unwrap();
    assert_eq!(registered(&eng), vec![std::fs::canonicalize(&old_copy).unwrap()], "đang bật từ bản Library");

    let dest = library_home::canonical(&other.path().join("Lib")).unwrap();
    let id = app_lib::services::library_move::start(&st, dest.to_str().unwrap()).unwrap();
    wait("chuyển xong", || st.tasks.list().tasks.iter().all(|t| t.id != id));
    assert!(!old_copy.exists(), "bản cũ đã vào Thùng rác");
    assert_moved_registration(&eng, &st, &h, &dest.join("Roboto/roboto.ttf"));
}

/// CoreText THẬT (phạm vi Session, dọn bằng guard kể cả khi panic). Chỉ chạy khi `FONTATLAS_LIVE_ACTIVATION=1` VÀ có sự đồng ý của người
/// dùng (như `fontatlas-activate/tests/mac_live.rs`): `cargo test -p app --test library_activate live -- --ignored`.
#[cfg(target_os = "macos")]
#[test]
#[ignore]
fn live_coretext_registration_follows_a_library_move() {
    use app_lib::dto::activation::ScopeDto;
    use fontatlas_activate::{ActivationEngine, MacCoreTextEngine, Scope};
    const PS: &str = "LibreBaskerville-Regular";
    if std::env::var("FONTATLAS_LIVE_ACTIVATION").as_deref() != Ok("1") {
        eprintln!("bỏ qua: cần FONTATLAS_LIVE_ACTIVATION=1 (và sự đồng ý của người dùng)");
        return;
    }
    if MacCoreTextEngine.available_postscript_names().unwrap().contains(PS) {
        eprintln!("bỏ qua: {PS} đã có trên máy — không đụng font thật của người dùng");
        return;
    }
    struct Cleanup(Vec<PathBuf>);
    impl Drop for Cleanup {
        fn drop(&mut self) {
            for p in &self.0 {
                for sc in [Scope::Session, Scope::Persistent] {
                    let _ = MacCoreTextEngine.unregister(p, sc);
                }
            }
        }
    }
    let d = tempfile::tempdir().unwrap();
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures/libre_baskerville.ttf");
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(ActivationService::new(MacCoreTextEngine)));
    boot::run_boot(&st);
    let dir = d.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::copy(&fixture, dir.join("lb.ttf")).unwrap();
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    let h: Vec<u8> = st.with_store(|s| Ok(s.conn().query_row("SELECT hash FROM files", [], |r| r.get(0)).unwrap())).unwrap();
    let h: [u8; 32] = h.try_into().unwrap();
    let key = FaceKeyDto { hash_hex: blake3::Hash::from_bytes(h).to_hex().to_string(), face_index: 0 };
    let dest = library_home::canonical(&d.path().join("elsewhere/Lib")).unwrap();
    let _cleanup = Cleanup(vec![
        dir.join("lb.ttf"),
        std::fs::canonicalize(library_home::root(&st)).unwrap().join("Libre Baskerville/lb.ttf"),
        dest.join("Libre Baskerville/lb.ttf"),
    ]);
    let r = activation::activate(&st, std::slice::from_ref(&key), Some(ScopeDto::Session), false, &mut |_| {}).unwrap();
    activation::queue_library_copies(&st, &r);
    wait("bản chép", || library_home::library_location(&st, &h).is_some() && st.tasks.list().tasks.is_empty());
    let id = app_lib::services::library_move::start(&st, dest.to_str().unwrap()).unwrap();
    wait("chuyển xong", || st.tasks.list().tasks.iter().all(|t| t.id != id));
    let new_copy = library_home::library_location(&st, &h).unwrap();
    assert!(new_copy.starts_with(&dest));
    // CoreText phải thấy font, và nguồn cung cấp nó nằm ở đường MỚI
    wait("CoreText thấy font", || MacCoreTextEngine.available_postscript_names().unwrap().contains(PS));
    let providers: Vec<PathBuf> = MacCoreTextEngine.providers(PS).unwrap().into_iter().map(|p| std::fs::canonicalize(&p).unwrap_or(p)).collect();
    assert!(providers.iter().any(|p| p == &std::fs::canonicalize(&new_copy).unwrap()), "{providers:?}");
    activation::deactivate(&st, std::slice::from_ref(&key), true, &mut |_| {}).unwrap();
}
