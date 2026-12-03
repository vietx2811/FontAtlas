//! B7 Organized Library: vị trí, chép an toàn (file gốc không đụng tới), xem trước, sắp xếp lại + hoàn tác, gói khôi phục.
mod common;
use common::nz;

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use app_lib::dto::analysis::ClassificationOverrideDto;
use app_lib::dto::library::*;
use app_lib::dto::organized::*;
use app_lib::index_bundle::wait_rebuilt;
use app_lib::services::activation::NoActivation;
use app_lib::services::{analysis, boot, library, organized, sources};
use app_lib::state::{AppDirs, AppState};

fn core_fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name)
}

fn booted(dir: &Path) -> Arc<AppState> {
    let st = AppState::new(AppDirs::under(&dir.join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    st
}

/// Nguồn "Fonts" có các fixture đã cho, đã quét xong và Index đã dựng.
fn scanned(root: &Path, names: &[&str]) -> (Arc<AppState>, PathBuf) {
    let st = booted(root);
    let dir = root.join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    for n in names {
        std::fs::copy(core_fixture(n), dir.join(n)).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));
    (st, dir)
}

fn all(st: &AppState) -> FacePageDto {
    library::query_faces(st, &FaceQueryDto { limit: 100, ..Default::default() }).unwrap()
}

fn walk(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
            let p = e.path();
            if p.is_dir() { stack.push(p) } else { out.push(p) }
        }
    }
    out.sort();
    out
}

fn make_library(st: &Arc<AppState>, root: &Path) -> PathBuf {
    let lib_root = root.join("Organized");
    let s = organized::create(st, lib_root.to_str().unwrap()).unwrap();
    assert!(s.configured && s.source_id.is_some());
    lib_root
}

#[test]
fn location_check_reports_free_space_nesting_and_create_registers_the_library_as_a_source_once() {
    let d = tempfile::tempdir().unwrap();
    let (st, fonts) = scanned(d.path(), &["roboto.ttf"]);
    let ok = organized::check_location(&st, d.path().join("Organized").to_str().unwrap()).unwrap();
    assert!((ok.problem.clone(), ok.writable, ok.is_cloud, ok.nested_source) == (None, true, false, false) && ok.free_bytes > 0, "{ok:?}");
    let nested = organized::check_location(&st, fonts.join("inside").to_str().unwrap()).unwrap();
    assert_eq!(nested.problem.as_deref(), Some("nested_source"));
    assert_eq!(organized::create(&st, fonts.join("inside").to_str().unwrap()).unwrap_err().code, "nested_source");
    assert!(!organized::status(&st).unwrap().configured, "tạo thất bại không để lại gì");

    let root = make_library(&st, d.path());
    assert!(root.join("Library/.fontatlas-library").exists() && root.join("Snapshots").is_dir());
    assert_eq!(sources::list_sources(&st).unwrap().iter().filter(|s| s.kind != "library").count(), 2, "Library/ là một nguồn thư mục (chưa tính nguồn Library mới)");
    assert_eq!(organized::create(&st, root.to_str().unwrap()).unwrap_err().code, "already_configured");
}

#[test]
fn import_copies_without_touching_originals_keeps_names_verifies_and_snapshots() {
    let d = tempfile::tempdir().unwrap();
    let (st, fonts) = scanned(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    let before: Vec<Vec<u8>> = ["roboto.ttf", "open_sans.ttf"].iter().map(|n| std::fs::read(fonts.join(n)).unwrap()).collect();
    let root = make_library(&st, d.path());
    let plan = organized::import_plan(&st, &OrganizeScopeDto::default()).unwrap();
    assert_eq!((plan.to_copy, plan.already_there, plan.cloud_not_downloaded, plan.enough_space), (2, 0, 0, true));
    assert!(plan.bytes > 0 && plan.sample.len() == 2);
    assert!(walk(&root.join("Library")).iter().all(|p| p.file_name().unwrap() == ".fontatlas-library"), "xem trước không ghi gì");

    let mut last = None;
    let r = organized::import(&st, &OrganizeScopeDto::default(), &mut |p| last = Some(p)).unwrap();
    assert_eq!((r.copied, r.issue_count, r.cancelled), (2, 0, false));
    assert_eq!(last.unwrap().done, 2);
    let files: Vec<String> = walk(&root.join("Library"))
        .iter()
        .filter(|p| p.file_name().unwrap() != ".fontatlas-library")
        .map(|p| p.strip_prefix(root.join("Library")).unwrap().to_string_lossy().into_owned())
        .collect();
    assert_eq!(files.len(), 2);
    assert!(files.iter().any(|f| nz(f).ends_with("/roboto.ttf")) && files.iter().any(|f| nz(f).ends_with("/open_sans.ttf")), "giữ tên file gốc: {files:?}");
    assert!(files.iter().all(|f| nz(f).split('/').count() == 3), "Class/Họ/file: {files:?}");
    // file gốc nguyên vẹn
    for (i, n) in ["roboto.ttf", "open_sans.ttf"].iter().enumerate() {
        assert_eq!(std::fs::read(fonts.join(n)).unwrap(), before[i]);
    }
    assert!(!walk(&root.join("Library")).iter().any(|p| p.to_string_lossy().ends_with(".partial")));
    // gói khôi phục ngay sau lần chép
    let snap = r.snapshot.expect("snapshot sau mỗi lần chép");
    assert!(organized::pack_inspect(&snap).unwrap().files >= 2);
    assert_eq!(organized::status(&st).unwrap().snapshots, 1);

    // quét thư viện mới ⇒ cùng hash, không thêm font; chép lần hai không còn gì
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert_eq!(all(&st).total, 2);
    let plan2 = organized::import_plan(&st, &OrganizeScopeDto::default()).unwrap();
    assert_eq!((plan2.to_copy, plan2.already_there), (0, 2));
    let s = organized::status(&st).unwrap();
    assert_eq!(s.files, 2);
}

#[test]
fn same_name_different_content_gets_a_hash_suffix_instead_of_overwriting() {
    let d = tempfile::tempdir().unwrap();
    let st = booted(d.path());
    let (a, b) = (d.path().join("A"), d.path().join("B"));
    for p in [&a, &b] {
        std::fs::create_dir_all(p).unwrap();
        std::fs::copy(core_fixture("roboto.ttf"), p.join("Roboto.ttf")).unwrap();
    }
    // bản B khác nội dung (thêm byte cuối) nhưng cùng họ và cùng tên file
    let mut bytes = std::fs::read(b.join("Roboto.ttf")).unwrap();
    bytes.push(0);
    std::fs::write(b.join("Roboto.ttf"), bytes).unwrap();
    for p in [&a, &b] {
        sources::add_source(&st, p.to_str().unwrap()).unwrap();
    }
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));
    let root = make_library(&st, d.path());
    let r = organized::import(&st, &OrganizeScopeDto::default(), &mut |_| {}).unwrap();
    assert_eq!(r.copied, 2);
    let names: Vec<String> = walk(&root.join("Library"))
        .iter()
        .filter(|p| p.file_name().unwrap() != ".fontatlas-library")
        .map(|p| p.file_name().unwrap().to_string_lossy().into_owned())
        .collect();
    assert_eq!(names.len(), 2);
    assert!(names.contains(&"Roboto.ttf".to_string()) && names.iter().any(|n| n.starts_with("Roboto-") && n.ends_with(".ttf")), "{names:?}");
}

#[test]
fn resort_only_proposes_never_auto_moves_and_undo_restores_everything() {
    let d = tempfile::tempdir().unwrap();
    let (st, _fonts) = scanned(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    let root = make_library(&st, d.path());
    organized::import(&st, &OrganizeScopeDto::default(), &mut |_| {}).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert_eq!(organized::resort_preview(&st).unwrap().total, 0, "mới xếp xong: không có gì để sắp xếp lại");

    // người dùng đổi class của một font ⇒ class đổi sau khi đã xếp: chỉ ĐỀ XUẤT, thư viện chưa đổi
    let rows = all(&st).items;
    let key = FaceKeyDto { hash_hex: rows[0].hash_hex.clone(), face_index: rows[0].face_index };
    let target_class = if rows[0].family.contains("Roboto") { "mono" } else { "script" };
    analysis::set_classification_override(&st, &ClassificationOverrideDto { face: key.clone(), class: target_class.into(), subclass: None }).unwrap();
    let before = walk(&root.join("Library"));
    let plan = organized::resort_preview(&st).unwrap();
    assert_eq!(plan.total, 1);
    assert_eq!(plan.moves[0].face, key);
    assert_eq!(walk(&root.join("Library")), before, "xem trước không di chuyển gì");

    let done = organized::resort_apply(&st).unwrap();
    assert_eq!((done.moved, done.failed, done.cancelled), (1, 0, false));
    let after = walk(&root.join("Library"));
    assert_ne!(after, before);
    assert!(after.iter().any(|p| nz(p.to_string_lossy()).contains(&format!("/{}/", if target_class == "mono" { "Mono" } else { "Script" }))));
    assert_eq!(organized::resort_preview(&st).unwrap().total, 0);

    let undone = organized::resort_undo(&st, done.batch_id).unwrap();
    assert_eq!((undone.moved, undone.failed), (1, 0));
    assert_eq!(walk(&root.join("Library")), before, "hoàn tác trả mọi file về chỗ cũ");
}

#[test]
fn restore_is_staged_then_applied_before_the_database_opens_and_the_old_one_is_kept() {
    let d = tempfile::tempdir().unwrap();
    let (st, fonts) = scanned(d.path(), &["roboto.ttf"]);
    let root = make_library(&st, d.path());
    organized::import(&st, &OrganizeScopeDto::default(), &mut |_| {}).unwrap();
    let pack = organized::snapshot_now(&st).unwrap();
    drop(st);

    // "máy mới": app mở lần đầu tạo DB rỗng, người dùng chọn gói, app xếp khôi phục
    let d2 = tempfile::tempdir().unwrap();
    let st2 = booted(d2.path());
    assert!(sources::list_sources(&st2).unwrap().iter().all(|s| s.kind == "library"), "chỉ có nguồn Library luôn có");
    let info = organized::pack_restore_stage(&st2, &pack, &[]).unwrap();
    assert_eq!(info.sources, 3, "hai thư mục + nguồn Library");
    assert!(organized::pack_restore_pending(&st2).is_some());
    drop(st2);

    let st3 = booted(d2.path());
    let list = sources::list_sources(&st3).unwrap();
    assert_eq!(list.iter().filter(|s| s.kind == "library").count(), 1, "chỉ một nguồn Library");
    assert_eq!(list.len(), 3, "nguồn Fonts + Organized Library + Library đã trở lại");
    assert!(list.iter().any(|s| s.path.as_deref() == Some(&*fonts.to_string_lossy())));
    assert!(organized::pack_restore_pending(&st3).is_none());
    assert!(std::fs::read_dir(d2.path().join("data")).unwrap().flatten().any(|e| e.file_name().to_string_lossy().starts_with("pre-restore-")), "DB cũ được dời, không xoá");
    let _ = root;

    // gói hỏng bị từ chối ngay lúc xếp, không để lại lệnh chờ
    let bad = d.path().join("bad");
    std::fs::create_dir_all(&bad).unwrap();
    assert_eq!(organized::pack_restore_stage(&st3, bad.to_str().unwrap(), &[]).unwrap_err().code, "invalid_pack");
    assert!(organized::pack_restore_pending(&st3).is_none());
}

#[test]
fn safe_component_strips_path_hazards_and_class_folders_are_stable() {
    assert_eq!(organized::safe_component("AC/DC: Bold?", "x"), "AC_DC_ Bold_");
    assert_eq!(organized::safe_component("  ..hidden.. ", "x"), "hidden");
    assert_eq!(organized::safe_component("...", "Unnamed"), "Unnamed");
    assert_eq!(organized::safe_component(&"a".repeat(200), "x").chars().count(), 80);
    assert_eq!(organized::class_folder("sans"), "Sans");
    assert_eq!(organized::class_folder("uncertain"), "Unclassified");
    assert_eq!(organized::class_folder("whatever"), "Unclassified");
}

#[test]
fn organized_copies_do_not_show_up_as_duplicates_of_their_originals() {
    use app_lib::services::duplicates;
    let d = tempfile::tempdir().unwrap();
    let (st, _fonts) = scanned(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    let q = FaceQueryDto { limit: 100, ..Default::default() };
    assert!(duplicates::duplicate_groups(&st, &q).unwrap().is_empty());
    make_library(&st, d.path());
    organized::import(&st, &OrganizeScopeDto::default(), &mut |_| {}).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(app_lib::index_bundle::wait_rebuilt(&st, Duration::from_secs(60)));
    let groups = duplicates::duplicate_groups(&st, &q).unwrap();
    assert!(groups.is_empty(), "bản chép trong Organized Library không phải 'trùng lặp': {groups:?}");
}

#[test]
fn a_cloud_location_is_warned_about_but_not_refused() {
    let d = tempfile::tempdir().unwrap();
    let st = booted(d.path());
    let p = d.path().join("Library/CloudStorage/Dropbox/Fonts-Organized");
    let chk = organized::check_location(&st, p.to_str().unwrap()).unwrap();
    assert_eq!((chk.is_cloud, chk.cloud_provider.as_deref(), chk.problem.clone()), (true, Some("dropbox"), None));
    assert!(!p.exists(), "kiểm tra không để lại thư mục");
    let s = organized::create(&st, p.to_str().unwrap()).unwrap();
    assert!(s.configured && s.is_cloud, "người dùng vẫn chọn được; UI chịu trách nhiệm cảnh báo");
}

// ---------- "Tải về rồi chép" (font còn là placeholder trên OneDrive/iCloud) ----------

use fontatlas_activate::EnsureLocalError;
use std::sync::atomic::{AtomicU32, AtomicUsize, Ordering};

/// Thư viện có ba font; open_sans và oswald_vf được đánh dấu "chỉ có trên cloud" (như sau một lần quét thấy placeholder).
fn cloud_setup() -> (tempfile::TempDir, Arc<AppState>, PathBuf, PathBuf) {
    let d = tempfile::tempdir().unwrap();
    let (st, fonts) = scanned(d.path(), &["roboto.ttf", "open_sans.ttf", "oswald_vf.ttf"]);
    st.with_store(|s| {
        s.conn().execute("UPDATE file_locations SET cloud_only=1 WHERE path LIKE '%open_sans.ttf' OR path LIKE '%oswald_vf.ttf'", []).unwrap();
        Ok(())
    })
    .unwrap();
    let root = make_library(&st, d.path());
    (d, st, fonts, root)
}

fn copied_names(root: &Path) -> Vec<String> {
    walk(&root.join("Library"))
        .iter()
        .filter(|p| p.file_name().unwrap() != ".fontatlas-library" && !nz(p.to_string_lossy()).contains("/Snapshots/"))
        .map(|p| p.file_name().unwrap().to_string_lossy().into_owned())
        .collect()
}

#[test]
fn the_preview_counts_files_to_download_and_their_size_and_default_import_only_skips_them() {
    let (_d, st, fonts, root) = cloud_setup();
    let sz = |n: &str| std::fs::metadata(fonts.join(n)).unwrap().len();
    let plan = organized::import_plan(&st, &OrganizeScopeDto::default()).unwrap();
    assert_eq!((plan.to_copy, plan.cloud_not_downloaded, plan.needs_download), (1, 2, 2));
    assert_eq!(plan.download_bytes, sz("open_sans.ttf") + sz("oswald_vf.ttf"));
    assert!(plan.enough_space && plan.enough_space_for_download);
    let plan_dl = organized::import_plan(&st, &OrganizeScopeDto { download_first: true, ..Default::default() }).unwrap();
    assert_eq!((plan_dl.to_copy, plan_dl.needs_download), (3, 2));
    assert_eq!(plan_dl.bytes, sz("roboto.ttf") + sz("open_sans.ttf") + sz("oswald_vf.ttf"));

    let fetched = AtomicU32::new(0);
    let fetch = |_: &Path, _: app_lib::services::cloud::Permit, _: &AtomicBool| {
        fetched.fetch_add(1, Ordering::SeqCst);
        Ok(())
    };
    let r = organized::import_with(&st, &OrganizeScopeDto::default(), &fetch, &mut |_| {}).unwrap();
    assert_eq!((r.copied, r.skipped_cloud, r.downloaded, r.issue_count), (1, 2, 0, 0));
    assert_eq!(fetched.load(Ordering::SeqCst), 0, "mặc định KHÔNG tải gì");
    assert_eq!(copied_names(&root), vec!["roboto.ttf".to_string()]);
}

use std::sync::atomic::AtomicBool;

#[test]
fn download_first_downloads_through_the_shared_lane_then_copies_with_progress() {
    let (_d, st, fonts, root) = cloud_setup();
    let before = std::fs::read(fonts.join("open_sans.ttf")).unwrap();
    let (inflight, peak, calls) = (AtomicUsize::new(0), AtomicUsize::new(0), AtomicU32::new(0));
    let fetch = |_: &Path, _permit: app_lib::services::cloud::Permit, _: &AtomicBool| {
        calls.fetch_add(1, Ordering::SeqCst);
        let n = inflight.fetch_add(1, Ordering::SeqCst) + 1;
        peak.fetch_max(n, Ordering::SeqCst);
        std::thread::sleep(Duration::from_millis(40));
        inflight.fetch_sub(1, Ordering::SeqCst);
        Ok(())
    };
    let mut phases = Vec::new();
    let r = organized::import_with(&st, &OrganizeScopeDto { download_first: true, ..Default::default() }, &fetch, &mut |p| phases.push(p)).unwrap();
    assert_eq!((r.copied, r.downloaded, r.skipped_cloud, r.issue_count, r.cancelled), (3, 2, 0, 0, false));
    assert!(r.issue_groups.is_empty());
    assert_eq!(calls.load(Ordering::SeqCst), 2, "chỉ tải font còn là placeholder");
    assert!(peak.load(Ordering::SeqCst) <= 4, "không vượt cổng tải chung");
    assert_eq!(copied_names(&root).len(), 3);
    assert_eq!(std::fs::read(fonts.join("open_sans.ttf")).unwrap(), before, "file gốc nguyên vẹn");
    // tiến độ: có pha tải với tổng 2, và kết thúc ở done = total = 3
    assert!(phases.iter().any(|p| p.phase == OrganizePhaseDto::Downloading && p.download_total == 2));
    assert!(phases.iter().any(|p| p.downloaded == 2));
    let last = phases.last().unwrap();
    assert_eq!((last.done, last.total, last.failed), (3, 3, 0));
}

#[test]
fn download_failures_are_grouped_by_code_and_the_rest_still_copies() {
    let (_d, st, _fonts, root) = cloud_setup();
    let fetch = |p: &Path, _: app_lib::services::cloud::Permit, _: &AtomicBool| {
        if p.ends_with("open_sans.ttf") { Err(EnsureLocalError::Timeout) } else { Err(EnsureLocalError::Missing) }
    };
    let r = organized::import_with(&st, &OrganizeScopeDto { download_first: true, ..Default::default() }, &fetch, &mut |_| {}).unwrap();
    assert_eq!((r.copied, r.downloaded, r.issue_count), (1, 0, 2), "font có sẵn trên máy vẫn được chép");
    let codes: Vec<(String, u32)> = r.issue_groups.iter().map(|g| (g.code.clone(), g.count)).collect();
    assert_eq!(codes, vec![("cloud_timeout".to_string(), 1), ("missing_file".to_string(), 1)]);
    assert!(r.issue_groups[0].first_path.ends_with("open_sans.ttf"));
    assert_eq!(copied_names(&root), vec!["roboto.ttf".to_string()], "font tải lỗi không để lại gì (không có file chép dở)");
    // lần sau thử lại: chỉ còn hai font đó
    let again = organized::import_plan(&st, &OrganizeScopeDto { download_first: true, ..Default::default() }).unwrap();
    assert_eq!((again.to_copy, again.already_there), (2, 1));
}

#[test]
fn cancelling_during_the_download_stops_further_batches() {
    let (_d, st, _fonts, _root) = cloud_setup();
    let st2 = st.clone();
    let fetch = move |_: &Path, _: app_lib::services::cloud::Permit, c: &AtomicBool| {
        assert!(organized::cancel(&st2), "đang có lượt chép để huỷ");
        assert!(c.load(Ordering::SeqCst));
        Err(EnsureLocalError::Cancelled)
    };
    let r = organized::import_with(&st, &OrganizeScopeDto { download_first: true, ..Default::default() }, &fetch, &mut |_| {}).unwrap();
    assert!(r.cancelled);
    assert_eq!(r.issue_count, 0, "huỷ không phải lỗi");
    assert_eq!(r.copied, 1, "font có sẵn trên máy đã chép trước khi tới lô cloud");
}

/// L1 (beta.2): Huỷ giữa lúc chép font có sẵn trên máy phải dừng thật: copied < total, lần chép nào đã xong thì nguyên vẹn, không còn file dở.
#[test]
fn cancelling_mid_copy_of_local_fonts_stops_the_batch_and_leaves_nothing_half_written() {
    let names = ["roboto.ttf", "open_sans.ttf", "bebas_neue.ttf", "chonburi.ttf", "dm_serif_display.ttf", "fira_sans_regular.ttf", "miltonian.ttf", "playfair_display.ttf"];
    let d = tempfile::tempdir().unwrap();
    let (st, fonts) = scanned(d.path(), &names);
    let root = make_library(&st, d.path());
    let st2 = st.clone();
    let mut asked = false;
    let r = organized::import(&st, &OrganizeScopeDto::default(), &mut |p| {
        // bấm Huỷ ngay sau file thứ 2 được chép xong
        if p.done == 2 && !asked {
            asked = true;
            assert!(organized::cancel(&st2));
        }
    })
    .unwrap();
    assert!(r.cancelled);
    assert_eq!(r.issue_count, 0, "huỷ không phải lỗi");
    assert_eq!(r.copied, 2, "dừng ngay sau file đang chép, không chép nốt phần còn lại");
    assert!((r.copied as usize) < names.len());
    let copied = copied_names(&root);
    assert_eq!(copied.len(), 2);
    for n in &copied {
        assert!(!n.contains(".tmp") && !n.starts_with('.'), "không có file chép dở: {n}");
        assert_eq!(std::fs::read(walk(&root.join("Library")).into_iter().find(|p| p.file_name().unwrap().to_string_lossy() == *n).unwrap()).unwrap(), std::fs::read(fonts.join(n)).unwrap(), "file đã chép giống hệt bản gốc");
    }
    // lần sau chép tiếp phần còn lại
    let again = organized::import_plan(&st, &OrganizeScopeDto::default()).unwrap();
    assert_eq!((again.to_copy as usize, again.already_there), (names.len() - 2, 2));
}

/// TaskHub: chép vào Organized Library hiện trong khay (loại Export, có xác nhận huỷ vì phần đã chép được giữ), huỷ từ khay dừng lượt
/// chép (`cancelled`), việc biến mất sau đó.
#[test]
fn the_organize_copy_is_a_cancellable_export_task_and_cancelling_it_stops_the_copy() {
    use app_lib::dto::tasks::{TaskKind, TaskState};
    let (_d, st, _fonts, root) = cloud_setup();
    assert!(st.scans.wait_idle(std::time::Duration::from_secs(60)));
    let fetch = |_: &Path, _: app_lib::services::cloud::Permit, _: &AtomicBool| Ok(());
    let seen = std::cell::RefCell::new(Vec::new());
    let st2 = st.clone();
    let r = organized::import_with(&st, &OrganizeScopeDto { download_first: true, ..Default::default() }, &fetch, &mut |_p| {
        let l = st2.tasks.list();
        if seen.borrow().is_empty() {
            let t = l.tasks.iter().find(|t| t.kind == TaskKind::Export).expect("việc chép trong khay");
            seen.borrow_mut().push((t.kind, t.total, t.state, t.cancel_confirm_key.clone()));
            assert!(st2.tasks.cancel(&t.id));
        }
    })
    .unwrap();
    let s = seen.borrow();
    assert_eq!(s.len(), 1);
    assert_eq!((s[0].0, s[0].1, s[0].2), (TaskKind::Export, Some(3), TaskState::Running));
    assert_eq!(s[0].3.as_deref(), Some("task.organize.cancelConfirm"));
    assert!(r.cancelled, "huỷ từ khay dừng lượt chép");
    assert!(copied_names(&root).len() < 3);
    assert!(st.tasks.list().tasks.iter().all(|t| t.kind != TaskKind::Export), "xong thì gỡ");
    assert!(st.scans.wait_idle(std::time::Duration::from_secs(60)));
}

/// Lỗi ghi sổ SAU khi chép xong: không trả Err (mất kết quả), không để file mồ côi ngoài sổ, báo `record_failed`; lần sau chép lại bình thường.
#[test]
fn a_record_failure_after_the_copy_leaves_no_orphan_file_and_is_reported_not_thrown() {
    use std::sync::atomic::Ordering as O;
    let (_d, st, _fonts, root) = cloud_setup();
    assert!(st.scans.wait_idle(std::time::Duration::from_secs(60)));
    let fetch = |_: &Path, _: app_lib::services::cloud::Permit, _: &AtomicBool| Ok(());
    st.faults.organized_record.store(true, O::SeqCst);
    let r = organized::import_with(&st, &OrganizeScopeDto::default(), &fetch, &mut |_| {}).expect("lỗi ghi sổ không được trả Err");
    st.faults.organized_record.store(false, O::SeqCst);
    assert_eq!(r.copied, 0);
    assert!(r.issues.iter().any(|i| i.code == "record_failed"), "{:?}", r.issues.iter().map(|i| &i.code).collect::<Vec<_>>());
    assert!(copied_names(&root).is_empty(), "không có file mồ côi: {:?}", copied_names(&root));
    assert!(st.tasks.list().tasks.iter().all(|t| t.kind != app_lib::dto::tasks::TaskKind::Export));
    // hết lỗi → chép được bình thường
    let again = organized::import_with(&st, &OrganizeScopeDto::default(), &fetch, &mut |_| {}).unwrap();
    assert_eq!(again.copied, 1);
    assert_eq!(copied_names(&root), vec!["roboto.ttf".to_string()]);
}

/// Sắp xếp lại là việc trong khay (done/total đơn điệu, có hộp xác nhận khi huỷ). Huỷ giữa chừng: 0 file dở (mỗi file hoặc ở chỗ cũ hoặc
/// ở chỗ mới có trong sổ), phần đã chuyển hoàn tác đủ qua batch_id, rồi hoàn tác cũng là việc huỷ được.
#[test]
fn resort_is_a_cancellable_task_cancel_midway_leaves_no_half_file_and_undo_returns_what_was_done() {
    use app_lib::dto::tasks::{TaskEvent, TaskKind, TaskOutcome, TaskState};
    use std::sync::atomic::Ordering as O;
    use std::sync::Mutex;
    let d = tempfile::tempdir().unwrap();
    let (st, _fonts) = scanned(d.path(), &["roboto.ttf", "open_sans.ttf", "bebas_neue.ttf", "chonburi.ttf"]);
    let root = make_library(&st, d.path());
    organized::import(&st, &OrganizeScopeDto::default(), &mut |_| {}).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    for r in all(&st).items {
        let face = FaceKeyDto { hash_hex: r.hash_hex.clone(), face_index: r.face_index };
        analysis::set_classification_override(&st, &ClassificationOverrideDto { face, class: "mono".into(), subclass: None }).unwrap();
    }
    let before = walk(&root.join("Library"));
    let planned = organized::resort_preview(&st).unwrap().total;
    assert!(planned >= 3, "cần đủ file để huỷ giữa chừng: {planned}");

    let evs: Arc<Mutex<Vec<TaskEvent>>> = Arc::default();
    let e2 = evs.clone();
    // chỉ giữ sự kiện của việc Export (sắp xếp lại/hoàn tác), bỏ lượt quét lại chạy nền
    let mine: Mutex<std::collections::HashSet<String>> = Mutex::default();
    st.tasks.events.subscribe(Box::new(move |e| {
        let keep = match &e {
            TaskEvent::Upsert { task } => {
                let export = task.kind == TaskKind::Export;
                if export {
                    mine.lock().unwrap().insert(task.id.clone());
                }
                export
            }
            TaskEvent::Removed { id, .. } => mine.lock().unwrap().contains(id),
        };
        if keep {
            e2.lock().unwrap().push(e)
        }
    }));
    st.faults.resort_cancel_after.store(2, O::SeqCst);
    let r = organized::resort_apply(&st).unwrap();
    st.faults.resort_cancel_after.store(0, O::SeqCst);
    assert_eq!((r.moved, r.failed, r.cancelled), (2, 0, true), "huỷ sau file thứ 2: đúng 2 file đã chuyển");
    {
        let ev = evs.lock().unwrap();
        let first = ev.iter().find_map(|e| if let TaskEvent::Upsert { task } = e { Some(task.clone()) } else { None }).expect("việc hiện trong khay");
        assert_eq!((first.kind, first.state, first.total), (TaskKind::Export, TaskState::Running, Some(planned as u64)));
        assert_eq!(first.title_key, "task.resort");
        assert_eq!(first.cancel_confirm_key.as_deref(), Some("task.resort.cancelConfirm"));
        let dones: Vec<u64> = ev.iter().filter_map(|e| if let TaskEvent::Upsert { task } = e { Some(task.done) } else { None }).collect();
        assert!(dones.windows(2).all(|w| w[0] <= w[1]), "tiến độ đơn điệu: {dones:?}");
        assert!(matches!(ev.last(), Some(TaskEvent::Removed { outcome: TaskOutcome::Cancelled, .. })), "{:?}", ev.last());
    }
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(st.tasks.list().tasks.is_empty());
    // 0 file dở: số file không đổi (không mất, không nhân đôi), đúng 2 file đổi chỗ, sổ có đúng 2 dòng chưa hoàn tác
    let mid = walk(&root.join("Library"));
    assert_eq!(mid.len(), before.len());
    assert_eq!(mid.iter().filter(|p| !before.contains(p)).count(), 2);
    let logged = st.with_store(|s| Ok(s.organized_moves(r.batch_id).unwrap())).unwrap();
    assert_eq!(logged.iter().filter(|m| !m.undone).count(), 2);
    assert!(logged.iter().all(|m| Path::new(&m.to_path).exists() && !Path::new(&m.from_path).exists()));

    // hoàn tác trả đủ phần đã làm; cũng là việc huỷ được (huỷ sau 1 file → còn 1 file chưa hoàn tác, hoàn tác tiếp được)
    evs.lock().unwrap().clear();
    st.faults.resort_cancel_after.store(1, O::SeqCst);
    let u1 = organized::resort_undo(&st, r.batch_id).unwrap();
    st.faults.resort_cancel_after.store(0, O::SeqCst);
    assert_eq!((u1.moved, u1.failed, u1.cancelled), (1, 0, true));
    assert!(matches!(evs.lock().unwrap().last(), Some(TaskEvent::Removed { outcome: TaskOutcome::Cancelled, .. })));
    let u2 = organized::resort_undo(&st, r.batch_id).unwrap();
    assert_eq!((u2.moved, u2.failed, u2.cancelled), (1, 0, false));
    assert!(matches!(evs.lock().unwrap().last(), Some(TaskEvent::Removed { outcome: TaskOutcome::Done, .. })));
    assert_eq!(walk(&root.join("Library")), before, "hoàn tác đủ: mọi file về chỗ cũ");
    // không còn gì để hoàn tác → không tạo việc rỗng
    evs.lock().unwrap().clear();
    let u3 = organized::resort_undo(&st, r.batch_id).unwrap();
    assert_eq!((u3.moved, u3.failed, u3.cancelled), (0, 0, false));
    assert!(evs.lock().unwrap().is_empty());
}

#[test]
fn an_organized_library_can_be_adopted_as_the_library_flattened_to_family_folders_and_undone() {
    use app_lib::services::{library_adopt, library_home};
    let d = tempfile::tempdir().unwrap();
    let (st, _fonts) = scanned(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    // chưa có Organized Library: không nhận được
    assert_eq!(library_adopt::preview(&st).unwrap().problem.as_deref(), Some("not_configured"));
    let root = make_library(&st, d.path());
    organized::import(&st, &OrganizeScopeDto::default(), &mut |_| {}).unwrap();
    // `import` xếp một lượt quét nền cho thư mục đích: chờ yên rồi mới kiểm số liệu
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    let lib = root.join("Library");
    let pv = library_adopt::preview(&st).unwrap();
    assert_eq!((pv.available, pv.files, pv.moves), (true, 2, 2), "{pv:?}");

    let r = library_adopt::apply(&st).unwrap();
    assert_eq!((r.moved, r.failed), (2, 0));
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    let rels: Vec<String> = walk(&lib).iter().filter(|p| p.file_name().unwrap() != ".fontatlas-library").map(|p| nz(p.strip_prefix(&lib).unwrap().to_string_lossy())).collect();
    assert!(rels.iter().all(|f| f.split('/').count() == 2), "Họ/file, không còn tầng class: {rels:?}");
    // gốc Library = thư mục này; một nguồn Library duy nhất; font nay "trong Library"
    assert_eq!(library_home::root(&st), lib);
    let libs: Vec<_> = sources::list_sources(&st).unwrap().into_iter().filter(|s| s.kind == "library").collect();
    assert_eq!((libs.len(), libs[0].path.as_deref(), libs[0].face_count), (1, lib.to_str(), 2));
    assert!(sources::list_sources(&st).unwrap().iter().all(|s| s.path.as_deref() != lib.to_str() || s.kind == "library"), "không còn nguồn thư mục trùng");
    assert_eq!(st.with_store(|s| Ok(s.library_totals()?)).unwrap().0, 2);
    // Library đã có font: không nhận lần nữa vào chỗ khác; nhận lại chính nó thì không còn gì để đổi
    assert_eq!(library_adopt::preview(&st).unwrap().moves, 0);
    // hoàn tác sắp xếp: file trở lại <Class>/<Họ>
    let u = organized::resort_undo(&st, r.batch_id).unwrap();
    assert_eq!((u.moved, u.failed), (2, 0));
    assert!(walk(&lib).iter().filter(|p| p.file_name().unwrap() != ".fontatlas-library").all(|p| nz(p.strip_prefix(&lib).unwrap().to_string_lossy()).split('/').count() == 3));
}

/// Nhận Organized Library khi lượt quét thư mục đó CHƯA xong: sau khi quét yên, Library vẫn đủ font ở đường mới.
#[test]
fn adopting_while_the_folder_scan_is_still_pending_ends_with_every_font_indexed() {
    use app_lib::services::library_adopt;
    let d = tempfile::tempdir().unwrap();
    let (st, _fonts) = scanned(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    make_library(&st, d.path());
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    st.scans.pause(&st);
    organized::import(&st, &OrganizeScopeDto::default(), &mut |_| {}).unwrap();
    let r = library_adopt::apply(&st).unwrap();
    assert_eq!((r.moved, r.failed), (2, 0));
    st.scans.resume(&st);
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    let libs: Vec<_> = sources::list_sources(&st).unwrap().into_iter().filter(|s| s.kind == "library").collect();
    assert_eq!((libs.len(), libs[0].face_count), (1, 2));
}

/// Sắp xếp lại rồi hoàn tác khi một lượt quét thư viện đang dở: sau khi quét yên không font nào bị mất.
#[test]
fn resort_and_undo_while_a_rescan_is_pending_keep_every_font_indexed() {
    let d = tempfile::tempdir().unwrap();
    let (st, _fonts) = scanned(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    let root = make_library(&st, d.path());
    organized::import(&st, &OrganizeScopeDto::default(), &mut |_| {}).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    for r in all(&st).items {
        let face = FaceKeyDto { hash_hex: r.hash_hex.clone(), face_index: r.face_index };
        analysis::set_classification_override(&st, &ClassificationOverrideDto { face, class: "mono".into(), subclass: None }).unwrap();
    }
    let lib = root.join("Library");
    let src = sources::list_sources(&st).unwrap().into_iter().find(|s| s.path.as_deref() == Some(&*lib.to_string_lossy())).unwrap();
    let indexed = || sources::list_sources(&st).unwrap().into_iter().find(|s| s.id == src.id).unwrap().face_count;
    assert_eq!(indexed(), 2);

    st.scans.pause(&st);
    sources::rescan_sources(&st, Some(vec![src.id])).unwrap();
    std::thread::sleep(Duration::from_millis(500));
    let r = organized::resort_apply(&st).unwrap();
    assert_eq!((r.moved, r.failed), (2, 0));
    st.scans.resume(&st);
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert_eq!(indexed(), 2, "sau sắp xếp lại");

    st.scans.pause(&st);
    sources::rescan_sources(&st, Some(vec![src.id])).unwrap();
    std::thread::sleep(Duration::from_millis(500));
    organized::resort_undo(&st, r.batch_id).unwrap();
    st.scans.resume(&st);
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert_eq!(indexed(), 2, "sau hoàn tác");
}

/// Sắp xếp lại khi lượt quét đầu của bản chép CHƯA xong (như lỗi của adopt): sau khi quét yên vẫn đủ font.
#[test]
fn resort_right_after_import_while_the_first_scan_is_pending_indexes_every_font() {
    let d = tempfile::tempdir().unwrap();
    let (st, _fonts) = scanned(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    let root = make_library(&st, d.path());
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    st.scans.pause(&st);
    organized::import(&st, &OrganizeScopeDto::default(), &mut |_| {}).unwrap();
    std::thread::sleep(Duration::from_millis(500));
    for r in all(&st).items {
        let face = FaceKeyDto { hash_hex: r.hash_hex.clone(), face_index: r.face_index };
        analysis::set_classification_override(&st, &ClassificationOverrideDto { face, class: "mono".into(), subclass: None }).unwrap();
    }
    let r = organized::resort_apply(&st).unwrap();
    assert_eq!((r.moved, r.failed), (2, 0));
    st.scans.resume(&st);
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    let lib = root.join("Library").to_string_lossy().into_owned();
    let src = sources::list_sources(&st).unwrap().into_iter().find(|s| s.path.as_deref() == Some(&*lib)).unwrap();
    assert_eq!(src.face_count, 2);
}

/// Lượt quét song song đã ghi sẵn một dòng ở đường đích (path là duy nhất): hoàn tác vẫn phải chạy.
#[test]
fn undo_succeeds_when_a_scan_already_recorded_the_destination_path() {
    let d = tempfile::tempdir().unwrap();
    let (st, _fonts) = scanned(d.path(), &["roboto.ttf"]);
    make_library(&st, d.path());
    organized::import(&st, &OrganizeScopeDto::default(), &mut |_| {}).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    let face = all(&st).items[0].clone();
    let face = FaceKeyDto { hash_hex: face.hash_hex, face_index: face.face_index };
    analysis::set_classification_override(&st, &ClassificationOverrideDto { face, class: "mono".into(), subclass: None }).unwrap();
    let r = organized::resort_apply(&st).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    let m = st.with_store(|s| Ok(s.organized_moves(r.batch_id).unwrap())).unwrap().remove(0);
    let old = Path::new(&m.from_path);
    std::fs::create_dir_all(old.parent().unwrap()).unwrap();
    std::fs::copy(&m.to_path, old).unwrap();
    sources::rescan_sources(&st, None).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    std::fs::remove_file(old).unwrap();
    let u = organized::resort_undo(&st, r.batch_id).unwrap();
    assert_eq!((u.moved, u.failed), (1, 0));
}
