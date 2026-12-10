//! "Phân tích lại" và vá lỗ hổng đổi ANALYZER_VERSION cho font lẻ/Thư viện. Chỉ dùng thư mục tạm.
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::time::{Duration, Instant};

use app_lib::dto::library::FaceKeyDto;
use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, keys, reanalyze};
use app_lib::state::{AppDirs, AppState};
use fontatlas_store::SourceKind;

fn state(root: &Path) -> Arc<AppState> {
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    st
}

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name)
}

fn wait(what: &str, f: impl Fn() -> bool) {
    let t = Instant::now();
    while t.elapsed() < Duration::from_secs(30) {
        if f() {
            return;
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    panic!("hết giờ chờ: {what}");
}

/// Chép font vào `root/name` và nhập làm font lẻ; trả khoá face đầu.
fn loose(st: &Arc<AppState>, root: &Path, name: &str) -> (PathBuf, FaceKeyDto) {
    let path = root.join(name);
    std::fs::copy(fixture(name), &path).unwrap();
    let id = st.with_user(|u| Ok(u.add_source(SourceKind::Loose, "Font lẻ", None)?)).unwrap();
    st.with_store(|s| Ok(s.import_files(id, std::slice::from_ref(&path))?)).unwrap();
    let key = st.with_store(|s| Ok(s.faces_at(&[path.to_string_lossy().into_owned()], &[])?)).unwrap()[0].1;
    (path, FaceKeyDto::from(&key))
}

fn sql(st: &AppState, q: &str) -> i64 {
    st.with_store(|s| Ok(s.conn().query_row(q, [], |r| r.get(0)).unwrap())).unwrap()
}

fn exec(st: &AppState, q: &str) {
    st.with_store(|s| {
        s.conn().execute_batch(q).unwrap();
        Ok(())
    })
    .unwrap();
}

const SPOIL: &str = "UPDATE analyses SET anatomy_json='[]';";
const SPOILED: &str = "SELECT count(*) FROM analyses WHERE anatomy_json='[]'";

#[test]
fn after_an_analyzer_version_change_loose_fonts_are_reanalyzed_at_launch() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    loose(&st, d.path(), "roboto.ttf");
    exec(&st, "UPDATE analyses SET analyzer_version='core-old', anatomy_json='[]'; UPDATE pipeline_state SET version='core-old' WHERE stage IN ('load','analysis');");
    st.with_user(|u| Ok(u.set_setting(keys::ANALYZER_SEEN, "core-old")?)).unwrap();
    drop(st);

    let st = state(d.path());
    wait("phân tích lại font lẻ", || st.with_store(|s| Ok(s.stale_analysis_count()?)).unwrap() == 0);
    wait("ghi đã xem phiên bản", || st.with_user(|u| Ok(u.setting(keys::ANALYZER_SEEN)?)).unwrap().as_deref() == Some(fontatlas_core::ANALYZER_VERSION));
    wait("khay hết việc", || !st.tasks.list().tasks.iter().any(|t| t.title_key == "task.reanalyze"));
    assert_eq!(sql(&st, SPOILED), 0);
}

#[test]
fn reanalyzing_selected_faces_rewrites_them_and_reports_what_was_skipped() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let (_, here) = loose(&st, d.path(), "roboto.ttf");
    let (gone, gone_key) = loose(&st, d.path(), "bebas_neue.ttf");
    let (swapped, swapped_key) = loose(&st, d.path(), "chonburi.ttf");
    std::fs::remove_file(gone).unwrap();
    std::fs::copy(fixture("miltonian.ttf"), &swapped).unwrap();
    exec(&st, SPOIL);

    let r = reanalyze::reanalyze_faces(&st, &[here.clone(), here, gone_key, swapped_key]).unwrap();
    assert_eq!((r.files, r.faces, r.failed, r.changed, r.skipped_missing, r.skipped_cloud, r.skipped_adobe, r.cancelled), (1, 1, 0, 1, 1, 0, 0, false));
    assert_eq!(sql(&st, SPOILED), 2, "chỉ file đọc được và đúng nội dung được ghi lại");
    assert!(!st.tasks.list().tasks.iter().any(|t| t.title_key == "task.reanalyze"));
}

#[test]
fn adobe_managed_files_are_never_opened() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let (path, key) = loose(&st, d.path(), "roboto.ttf");
    let adobe = d.path().join("Adobe/CoreSync/plugins/livetype/.r");
    std::fs::create_dir_all(&adobe).unwrap();
    std::fs::rename(&path, adobe.join("x.otf")).unwrap();
    exec(&st, &format!("UPDATE file_locations SET path='{}'", adobe.join("x.otf").display()));
    exec(&st, SPOIL);
    let r = reanalyze::reanalyze_faces(&st, &[key]).unwrap();
    assert_eq!((r.files, r.skipped_adobe), (0, 1));
    assert_eq!(sql(&st, SPOILED), 1);
}

#[test]
fn a_cancelled_run_changes_nothing() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let (_, key) = loose(&st, d.path(), "roboto.ttf");
    exec(&st, SPOIL);
    let r = reanalyze::reanalyze_with(&st, &[key], Arc::new(AtomicBool::new(true))).unwrap();
    assert!(r.cancelled);
    assert_eq!((r.files, sql(&st, SPOILED)), (0, 1));
}

#[test]
fn a_bad_key_is_rejected() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let bad = FaceKeyDto { hash_hex: "zz".into(), face_index: 0 };
    assert_eq!(reanalyze::reanalyze_faces(&st, &[bad]).unwrap_err().code, "invalid_arg");
}

fn builds(st: &AppState) -> u64 {
    st.rebuild.builds.load(std::sync::atomic::Ordering::SeqCst)
}

#[test]
fn reanalyzing_one_face_does_not_rebuild_the_index_unless_its_data_changed_and_only_forgets_that_file() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    st.langs.request_stop(); // luồng nền đứng im: chỉ xem phần đụng tới
    let (_, a) = loose(&st, d.path(), "roboto.ttf");
    let (_, b) = loose(&st, d.path(), "bebas_neue.ttf");
    let (ka, kb) = (fontatlas_store::FaceKey::from_hex(&a.hash_hex, a.face_index).unwrap(), fontatlas_store::FaceKey::from_hex(&b.hash_hex, b.face_index).unwrap());
    let w = fontatlas_store::Store::open_library_only(&st.dirs.data).unwrap();
    let row = [fontatlas_core::anatomy2::TraitValue { id: "a_storey", code: Some("single"), num: None, quality: fontatlas_core::Quality::Measured, reason: None }];
    for k in [&ka, &kb] {
        w.put_face_traits(k, fontatlas_core::anatomy2::TRAITS_VERSION, &row).unwrap();
    }
    let rows = |hex: &str| sql(&st, &format!("SELECT count(*) FROM face_traits WHERE lower(hex(hash)) = '{hex}'"));
    let tr_b = rows(&b.hash_hex);
    assert!(rows(&a.hash_hex) > 0 && tr_b > 0);

    // cùng file, cùng kết quả: không dựng lại chỉ mục
    let before = builds(&st);
    let r = reanalyze::reanalyze_faces(&st, std::slice::from_ref(&a)).unwrap();
    assert_eq!(r.files, 1);
    app_lib::index_bundle::wait_rebuilt(&st, Duration::from_secs(30));
    assert_eq!(builds(&st), before, "đọc lại 1 face giống hệt không được dựng lại cả chỉ mục");
    assert_eq!(rows(&b.hash_hex), tr_b, "face khác giữ nguyên số đo");
    assert_eq!(rows(&a.hash_hex), 0, "chỉ face được phân tích lại bị đo lại");

    // dữ liệu chỉ mục đọc đã đổi: dựng lại đúng một lần
    exec(&st, SPOIL);
    reanalyze::reanalyze_faces(&st, std::slice::from_ref(&a)).unwrap();
    app_lib::index_bundle::wait_rebuilt(&st, Duration::from_secs(30));
    assert_eq!(builds(&st), before + 1);
    assert_eq!(sql(&st, SPOILED), 1, "face còn lại không bị đụng");
}
