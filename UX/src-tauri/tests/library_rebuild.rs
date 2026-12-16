//! library.db mất hoặc hỏng: mở lại app phải dựng lại mọi nguồn có file trên đĩa (chỉ thư mục tạm, font mẫu).
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use app_lib::services::activation::NoActivation;
use app_lib::dto::library::{ImportTargetDto, ImportTargetKindDto};
use app_lib::services::{boot, cases, import, library_home, sources};
use app_lib::state::{AppDirs, AppState};
use fontatlas_store::{DerivedFont, SourceKind};

fn state(root: &Path) -> Arc<AppState> {
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    st
}

fn put(name: &str, dest: &Path) -> PathBuf {
    std::fs::create_dir_all(dest.parent().unwrap()).unwrap();
    std::fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name), dest).unwrap();
    dest.to_path_buf()
}

/// Số vị trí còn đó theo từng nguồn (tên loại), sắp theo loại.
fn counts(st: &AppState) -> Vec<(String, i64)> {
    st.with_store(|s| {
        let mut q = s
            .conn()
            .prepare("SELECT src.kind, count(*) FROM file_locations l JOIN u.sources src ON src.source_id = l.source_id WHERE l.missing = 0 GROUP BY src.kind ORDER BY src.kind")
            .unwrap();
        Ok(q.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().collect::<Result<Vec<_>, _>>().unwrap())
    })
    .unwrap()
}

/// Việc nền lúc khởi động có thể đang giữ DB: thử lại.
fn retry<T, E: std::fmt::Debug>(mut f: impl FnMut() -> Result<T, E>) -> T {
    let t = Instant::now();
    loop {
        match f() {
            Ok(v) => return v,
            Err(e) => assert!(t.elapsed() < Duration::from_secs(20), "{e:?}"),
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

fn settle(st: &AppState) {
    let t = Instant::now();
    std::thread::sleep(Duration::from_millis(200));
    assert!(st.scans.wait_idle(Duration::from_secs(60)), "quét không dừng sau {:?}", t.elapsed());
}

fn run(rescan_on_launch: &str, damage: impl Fn(&Path)) {
    let d = tempfile::tempdir().unwrap();
    let base = std::fs::canonicalize(d.path()).unwrap();
    let st = state(&base);
    retry(|| st.with_user(|u| Ok(u.set_setting("rescanOnLaunch", rescan_on_launch)?)));
    // Library (thư mục app quản lý)
    let lib = library_home::root(&st);
    put("roboto.ttf", &lib.join("Roboto/roboto.ttf"));
    let lib_id = sources::list_sources(&st).unwrap()[0].id;
    sources::rescan_sources(&st, Some(vec![lib_id])).unwrap();
    // thư mục theo dõi
    put("open_sans.ttf", &base.join("watched/open_sans.ttf"));
    sources::add_source(&st, base.join("watched").to_str().unwrap()).unwrap();
    // font lẻ thả tại chỗ
    let loose = put("source_code_pro.ttf", &base.join("loose/source_code_pro.ttf"));
    let case = cases::create_case(&st, Some("Nhập"), None, None).unwrap();
    let target = ImportTargetDto { kind: ImportTargetKindDto::Case, id: case.id };
    import::import_paths_into(&st, vec![loose.to_string_lossy().into_owned()], &target, &mut |_| {}).unwrap();
    // bản sao đổi tên (nguồn ẩn `derived`): chỉ đường dẫn trong sổ user.db
    let copy = put("libre_baskerville.ttf", &base.join("data/derived/copy.ttf"));
    let sid = st.with_user(|u| Ok(u.add_source(SourceKind::Derived, "Derived", None)?)).unwrap();
    st.with_store(|s| {
        s.import_files(sid, std::slice::from_ref(&copy))?;
        Ok(s.derived_record(&DerivedFont { hash: [7; 32], derived_from: [8; 32], path: copy.to_string_lossy().into_owned(), license_restricted: false })?)
    })
    .unwrap();
    settle(&st);
    let before = counts(&st);
    assert_eq!(before.iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), ["derived", "directory", "library", "loose"], "{before:?}");
    st.scans.shutdown();
    drop(st);

    damage(&base.join("data"));
    let st = state(&base);
    settle(&st);
    assert_eq!(counts(&st), before);
    st.scans.shutdown();
}

fn delete_library_db(data: &Path) {
    for f in ["library.db", "library.db-wal", "library.db-shm"] {
        let _ = std::fs::remove_file(data.join(f));
    }
}

#[test]
fn deleted_library_db_is_rebuilt_from_every_source() {
    run("1", delete_library_db);
}

#[test]
fn corrupt_library_db_is_rebuilt_from_every_source() {
    run("1", |data| {
        delete_library_db(data);
        std::fs::write(data.join("library.db"), vec![0x5au8; 8192]).unwrap();
    });
}

/// Nâng cấp từ bản chưa có bảng `loose_paths`: lần mở đầu (library.db còn nguyên) điền ngược, sau đó mới mất được.
#[test]
fn existing_loose_fonts_are_recorded_on_first_launch() {
    let d = tempfile::tempdir().unwrap();
    let base = std::fs::canonicalize(d.path()).unwrap();
    let st = state(&base);
    let loose = put("source_code_pro.ttf", &base.join("loose/source_code_pro.ttf"));
    let sid = retry(|| st.with_user(|u| Ok(u.add_source(SourceKind::Loose, "Loose", None)?)));
    retry(|| st.with_store(|s| Ok(s.import_files(sid, std::slice::from_ref(&loose)).map(|_| ())?)));
    assert!(st.with_store(|s| Ok(s.loose_record()?)).unwrap().is_empty(), "chưa qua đường ghi nào");
    st.scans.shutdown();
    drop(st);
    let st = state(&base);
    assert_eq!(st.with_store(|s| Ok(s.loose_record()?)).unwrap(), vec![(sid, loose.to_string_lossy().into_owned())]);
    // file biến mất: giữ đường dẫn, không lỗi
    st.scans.shutdown();
    drop(st);
    std::fs::remove_file(&loose).unwrap();
    delete_library_db(&base.join("data"));
    let st = state(&base);
    settle(&st);
    assert!(counts(&st).is_empty());
    assert_eq!(st.with_store(|s| Ok(s.loose_record()?)).unwrap().len(), 1);
    st.scans.shutdown();
}

#[test]
fn rebuild_does_not_depend_on_rescan_on_launch() {
    run("0", delete_library_db);
}
