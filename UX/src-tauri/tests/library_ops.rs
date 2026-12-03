//! Library M3: trạng thái, đồng bộ thư mục theo dõi, thả file/thư mục, tự đồng bộ, tạm dừng (chỉ thư mục tạm).
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use app_lib::dto::library::FaceQueryDto;
use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, library, library_home, library_ops, sources};
use app_lib::state::{AppDirs, AppState};

fn state(root: &Path) -> Arc<AppState> {
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    st
}

fn roboto() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures/roboto.ttf")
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

fn idle(st: &AppState) -> bool {
    st.tasks.list().tasks.is_empty()
}

/// Thư mục theo dõi có một font; trả (state, id nguồn, hash).
fn watched(root: &Path) -> (Arc<AppState>, i64, [u8; 32]) {
    let st = state(root);
    let dir = root.join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::copy(roboto(), dir.join("roboto.ttf")).unwrap();
    let s = sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    let h: Vec<u8> = st.with_store(|s| Ok(s.conn().query_row("SELECT hash FROM files", [], |r| r.get(0)).unwrap())).unwrap();
    (st, s.id, h.try_into().unwrap())
}

fn lib_state_of(st: &AppState, hash_hex: &str) -> Option<String> {
    let page = library::query_faces(st, &FaceQueryDto::default()).unwrap();
    page.items.into_iter().find(|r| r.hash_hex == hash_hex).and_then(|r| serde_json::to_value(r.library_state).unwrap().as_str().map(String::from))
}

fn hex(h: &[u8; 32]) -> String {
    h.iter().map(|b| format!("{b:02x}")).collect()
}

#[test]
fn status_check_location_and_source_fields_follow_the_contract() {
    let d = tempfile::tempdir().unwrap();
    let (st, sid, _) = watched(d.path());
    let s = library_ops::status(&st).unwrap();
    let list = sources::list_sources(&st).unwrap();
    assert_eq!(list[0].kind, "library");
    assert_eq!(s.source_id, list[0].id);
    assert_eq!((s.font_count, s.writable, s.cloud_warning.clone()), (0, true, None));
    assert!(s.free_bytes > 0 && s.path.ends_with("data/Library"));
    let w = list.iter().find(|x| x.id == sid).unwrap();
    assert_eq!((w.not_in_library, w.auto_sync), (Some(1), Some(false)));
    assert_eq!(list[0].not_in_library, None);

    let ok = library_ops::check_location(&st, d.path().join("newplace/Library").to_str().unwrap()).unwrap();
    assert!(ok.writable && ok.free_bytes > 0, "thư mục chưa có: kiểm theo thư mục cha, không tạo gì");
    assert!(!d.path().join("newplace").exists());
    let icloud = d.path().join("Library/Mobile Documents/com~apple~CloudDocs/Lib");
    assert_eq!(library_ops::check_location(&st, icloud.to_str().unwrap()).unwrap().cloud_warning.as_deref(), Some("icloud"));
    assert!(library_ops::check_location(&st, "relative/x").is_err());
}

#[test]
fn sync_copies_what_is_missing_shows_one_row_per_source_and_updates_counts() {
    let d = tempfile::tempdir().unwrap();
    let (st, sid, h) = watched(d.path());
    assert_eq!(lib_state_of(&st, &hex(&h)).as_deref(), Some("none"));
    let p = library_ops::sync_preview(&st, sid).unwrap();
    assert_eq!((p.to_copy, p.already_there), (1, 0));
    assert!(p.bytes > 0 && p.free_bytes > 0);
    st.gf.test_hold_folder_lock(true); // giữ lại để thấy dòng khay
    let id = library_ops::sync(&st, sid).unwrap();
    assert!(!id.is_empty());
    let t = st.tasks.list().tasks.into_iter().find(|t| t.id == id).unwrap();
    assert_eq!(t.group_key.as_deref(), Some(format!("lib:sync:{sid}").as_str()));
    assert!(t.pausable == Some(true) && t.cancellable && t.cancel_confirm_key.as_deref() == Some("lib.cancelConfirm"));
    assert_eq!(lib_state_of(&st, &hex(&h)).as_deref(), Some("copying"));
    st.gf.test_hold_folder_lock(false);
    wait("chép xong", || idle(&st) && library_home::library_location(&st, &h).is_some());
    assert_eq!(lib_state_of(&st, &hex(&h)).as_deref(), Some("in"));
    let p = library_ops::sync_preview(&st, sid).unwrap();
    assert_eq!((p.to_copy, p.already_there), (0, 1));
    assert_eq!(library_ops::sync(&st, sid).unwrap(), "", "không còn gì để chép");
    assert_eq!(sources::list_sources(&st).unwrap().iter().find(|x| x.id == sid).unwrap().not_in_library, Some(0));
    assert_eq!(library_ops::status(&st).unwrap().font_count, 1);
    assert!(library_ops::sync(&st, library_ops::status(&st).unwrap().source_id).is_err(), "Library không đồng bộ vào chính nó");
}

#[test]
fn user_pause_holds_the_copy_and_resume_continues_and_cancel_drops_the_group() {
    let d = tempfile::tempdir().unwrap();
    let (st, sid, h) = watched(d.path());
    st.gf.test_hold_folder_lock(true);
    let id = library_ops::sync(&st, sid).unwrap();
    assert!(st.tasks.pause(&id));
    st.gf.test_hold_folder_lock(false);
    std::thread::sleep(Duration::from_millis(600));
    assert!(library_home::library_location(&st, &h).is_none(), "đang tạm dừng: không chép");
    let t = st.tasks.list().tasks.into_iter().find(|t| t.id == id).unwrap();
    assert_eq!(format!("{:?}", t.state), "Paused");
    assert!(st.tasks.resume(&id));
    wait("chép sau khi tiếp tục", || idle(&st) && library_home::library_location(&st, &h).is_some());

    // huỷ: bỏ các mục chưa chép, gỡ dòng khay
    let dir2 = d.path().join("Fonts2");
    std::fs::create_dir_all(&dir2).unwrap();
    let mut b = std::fs::read(roboto()).unwrap();
    b.extend_from_slice(&[0u8; 8]); // byte khác → hash khác (vẫn đọc được là font)
    std::fs::write(dir2.join("b.ttf"), &b).unwrap();
    let s2 = sources::add_source(&st, dir2.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    st.gf.test_hold_folder_lock(true);
    let id2 = library_ops::sync(&st, s2.id).unwrap();
    assert!(!id2.is_empty());
    assert!(st.tasks.cancel(&id2));
    st.gf.test_hold_folder_lock(false);
    assert!(idle(&st));
    assert_eq!(st.with_store(|s| Ok(s.library_queue_stats()?)).unwrap(), Default::default());
}

#[test]
fn dropping_files_indexes_from_the_original_copies_then_forgets_the_temporary_registration() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let dl = d.path().join("Downloads");
    std::fs::create_dir_all(&dl).unwrap();
    let f = dl.join("drop.ttf");
    std::fs::copy(roboto(), &f).unwrap();
    st.gf.test_hold_folder_lock(true);
    let r = library_ops::import_files(&st, &[f.to_string_lossy().into_owned(), dl.join("ghost.ttf").to_string_lossy().into_owned()]).unwrap();
    assert_eq!((r.queued, r.already_in_library), (1, 0));
    assert!(!r.task_id.is_empty());
    let page = library::query_faces(&st, &FaceQueryDto::default()).unwrap();
    assert_eq!(page.items.len(), 1, "hiện ngay trong lưới");
    let hx = page.items[0].hash_hex.clone();
    assert_eq!(lib_state_of(&st, &hx).as_deref(), Some("copying"));
    st.gf.test_hold_folder_lock(false);
    wait("xong", || idle(&st) && lib_state_of(&st, &hx).as_deref() == Some("in"));
    assert!(f.is_file(), "bản gốc không đụng");
    let page = library::query_faces(&st, &FaceQueryDto::default()).unwrap();
    assert_eq!(page.items.len(), 1);
    assert!(page.items[0].path.as_deref().is_some_and(|p| p.contains("data/Library/Roboto")), "chỉ còn bản Library");
    // thả lại cùng nội dung: đã có trong Library
    let f2 = dl.join("again.ttf");
    std::fs::copy(roboto(), &f2).unwrap();
    let r = library_ops::import_files(&st, &[f2.to_string_lossy().into_owned()]).unwrap();
    assert_eq!((r.queued, r.already_in_library, r.task_id.as_str()), (0, 1, ""));
}

#[test]
fn copying_a_folder_creates_no_watched_source_and_leaves_the_folder_alone() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let dir = d.path().join("Pack");
    std::fs::create_dir_all(dir.join("sub")).unwrap();
    std::fs::copy(roboto(), dir.join("sub/roboto.ttf")).unwrap();
    std::fs::write(dir.join("readme.txt"), b"x").unwrap();
    let id = library_ops::copy_folder(&st, dir.to_str().unwrap()).unwrap();
    assert!(!id.is_empty());
    wait("xong", || idle(&st) && st.with_store(|s| Ok(s.library_totals()?)).unwrap().0 == 1);
    let kinds: Vec<String> = sources::list_sources(&st).unwrap().into_iter().map(|s| s.kind).collect();
    assert!(!kinds.iter().any(|k| k == "directory"), "{kinds:?}");
    assert!(dir.join("sub/roboto.ttf").is_file() && dir.join("readme.txt").is_file());
    assert_eq!(library_ops::copy_folder(&st, d.path().join("rong").to_str().unwrap()).unwrap_err().code, "invalid_arg");
}

#[test]
fn auto_sync_copies_new_fonts_after_a_scan_and_turning_it_on_copies_what_is_missing() {
    let d = tempfile::tempdir().unwrap();
    let (st, sid, h) = watched(d.path());
    library_ops::set_auto_sync(&st, sid, true).unwrap();
    assert!(sources::list_sources(&st).unwrap().iter().any(|s| s.id == sid && s.auto_sync == Some(true)));
    wait("bật là chép phần thiếu", || idle(&st) && library_home::library_location(&st, &h).is_some());
    // font mới xuất hiện → quét → tự chép
    let mut b = std::fs::read(roboto()).unwrap();
    b.extend_from_slice(&[1u8; 8]);
    std::fs::write(d.path().join("Fonts/new.ttf"), &b).unwrap();
    st.scans.enqueue(&st, &[sid]);
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    wait("tự đồng bộ font mới", || idle(&st) && st.with_store(|s| Ok(s.library_totals()?)).unwrap().0 == 2);
    library_ops::set_auto_sync(&st, sid, false).unwrap();
    assert!(!sources::list_sources(&st).unwrap().iter().any(|s| s.id == sid && s.auto_sync == Some(true)));
}

#[test]
fn face_detail_lists_locations_with_the_library_copy_first_and_duplicates_flag_it() {
    use app_lib::dto::analysis::LangDto;
    let d = tempfile::tempdir().unwrap();
    let (st, sid, h) = watched(d.path());
    library_ops::sync(&st, sid).unwrap();
    wait("chép", || idle(&st) && library_home::library_location(&st, &h).is_some());
    let page = library::query_faces(&st, &FaceQueryDto::default()).unwrap();
    let key = app_lib::dto::library::FaceKeyDto { hash_hex: hex(&h), face_index: 0 };
    // phân tích chạy nền sau khi quét: chờ tới khi đọc được chi tiết
    wait("chi tiết font", || app_lib::services::analysis::get_face(&st, &key, LangDto::Vi).is_ok());
    let det = app_lib::services::analysis::get_face(&st, &key, LangDto::Vi).unwrap();
    let locs = det.locations.expect("có danh sách vị trí");
    assert_eq!(locs.len(), 2);
    assert!(locs[0].is_library && locs[0].path.contains("data/Library/") && !locs[1].is_library && !locs[1].missing);
    assert_eq!(page.items.len(), 1);
    // cùng nội dung ở thư mục theo dõi + Library = "đã đồng bộ", KHÔNG phải trùng lặp
    let g = app_lib::services::duplicates::duplicate_groups(&st, &FaceQueryDto::default()).unwrap();
    assert!(g.is_empty(), "bản Library của font còn ở nơi khác không sinh nhóm trùng: {g:?}");
}

fn move_and_wait(st: &Arc<AppState>, to: &Path) {
    let id = app_lib::services::library_move::start(st, to.to_str().unwrap()).unwrap();
    assert!(!id.is_empty());
    wait("chuyển xong", || st.tasks.list().tasks.iter().all(|t| t.id != id));
}

#[test]
fn moving_the_library_keeps_every_file_registered_at_the_new_place_and_the_queue_follows() {
    let d = tempfile::tempdir().unwrap();
    let (st, sid, h) = watched(d.path());
    library_ops::sync(&st, sid).unwrap();
    wait("chép", || idle(&st) && library_home::library_location(&st, &h).is_some());
    let old = library_home::root(&st);
    // một file lạ trong Library (không phải font đã đăng ký) cũng phải đi theo
    std::fs::write(old.join("ghi-chu.txt"), b"x").unwrap();

    let dest = library_home::canonical(&d.path().join("elsewhere/MyLibrary")).unwrap();
    move_and_wait(&st, &dest);
    assert_eq!(library_home::root(&st), dest);
    assert_eq!(library_home::library_location(&st, &h).as_deref(), Some(dest.join("Roboto/roboto.ttf").as_path()));
    assert!(dest.join("Roboto/roboto.ttf").is_file() && dest.join("ghi-chu.txt").is_file());
    assert!(!old.exists(), "thư mục cũ đã gỡ");
    assert_eq!(library_ops::status(&st).unwrap().path, dest.to_string_lossy());
    assert_eq!(sources::list_sources(&st).unwrap()[0].path.as_deref(), dest.to_str());
    assert_eq!(library_ops::status(&st).unwrap().font_count, 1);

    // lỗi: đích có sẵn thứ khác / lồng nhau / đường dẫn tương đối / cùng chỗ
    let busy_dest = d.path().join("busy");
    std::fs::create_dir_all(&busy_dest).unwrap();
    std::fs::write(busy_dest.join("x"), b"1").unwrap();
    for bad in [busy_dest.to_str().unwrap(), "relative", dest.join("sub").to_str().unwrap()] {
        assert_eq!(app_lib::services::library_move::start(&st, bad).unwrap_err().code, "not_writable", "{bad}");
    }
    assert_eq!(app_lib::services::library_move::start(&st, dest.to_str().unwrap()).unwrap(), "");

    // font mới sau khi chuyển: chép vào chỗ mới
    let mut b = std::fs::read(roboto()).unwrap();
    b.extend_from_slice(&[2u8; 8]);
    std::fs::write(d.path().join("Fonts/two.ttf"), &b).unwrap();
    st.scans.enqueue(&st, &[sid]);
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    library_ops::sync(&st, sid).unwrap();
    wait("chép vào chỗ mới", || idle(&st) && st.with_store(|s| Ok(s.library_totals()?)).unwrap().0 == 2);
    assert!(std::fs::read_dir(&dest).unwrap().flatten().any(|e| e.file_name() != "ghi-chu.txt"));
}

#[test]
fn moving_is_refused_while_a_google_download_is_busy() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    st.gf.test_hold_folder_lock(true);
    assert_eq!(app_lib::services::library_move::start(&st, d.path().join("x").to_str().unwrap()).unwrap_err().code, "busy");
    st.gf.test_hold_folder_lock(false);
    assert!(st.tasks.list().tasks.is_empty(), "không để lại dòng khay mồ côi");
}

#[test]
fn loose_fonts_are_copied_into_the_library_once_on_boot_and_originals_stay() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let f = d.path().join("loose.ttf");
    std::fs::copy(roboto(), &f).unwrap();
    // font lẻ kiểu cũ: nhập vào nguồn loose, không qua hàng đợi
    let loose = st.with_user(|u| Ok(u.add_source(fontatlas_store::SourceKind::Loose, "Font lẻ", None)?)).unwrap();
    st.with_store(|s| Ok(s.import_files(loose, std::slice::from_ref(&f))?)).unwrap();
    let h: Vec<u8> = st.with_store(|s| Ok(s.conn().query_row("SELECT hash FROM files", [], |r| r.get(0)).unwrap())).unwrap();
    let h: [u8; 32] = h.try_into().unwrap();
    // lần mở đầu đã đánh dấu (lúc đó chưa có font lẻ): bỏ dấu để giả lập nâng cấp từ bản cũ
    st.with_user(|u| {
        u.conn().execute("DELETE FROM u.settings WHERE key='library_loose_migrated'", []).map_err(fontatlas_store::StoreError::from)?;
        Ok(())
    })
    .unwrap();
    library_home::on_boot(&st);
    wait("chép font lẻ", || idle(&st) && library_home::library_location(&st, &h).is_some());
    assert!(f.is_file(), "bản gốc không đụng");
    let n = st.with_store(|s| Ok(s.library_totals()?)).unwrap().0;
    assert_eq!(n, 1);
    // lần mở sau không xếp lại
    library_home::on_boot(&st);
    assert_eq!(st.with_store(|s| Ok(s.library_queue_stats()?)).unwrap(), Default::default());
}

#[test]
fn a_synced_library_copy_is_not_a_duplicate_and_cannot_be_forced_into_a_resolve_as_a_loser() {
    use app_lib::dto::dup_resolve::{ResolveActionDto, ResolveItemDto, ResolveModeDto, ResolveRequestDto, ResolveScopeDto};
    use app_lib::services::dup_resolve;
    let d = tempfile::tempdir().unwrap();
    // hai bản trùng trong thư mục theo dõi + một bản Library: nhóm chỉ gồm hai bản gốc
    let (st, sid, h) = watched(d.path());
    std::fs::create_dir_all(d.path().join("Fonts/copy")).unwrap();
    std::fs::copy(roboto(), d.path().join("Fonts/copy/roboto.ttf")).unwrap();
    st.scans.enqueue(&st, &[sid]);
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    library_ops::sync(&st, sid).unwrap();
    wait("chép", || idle(&st) && library_home::library_location(&st, &h).is_some());
    app_lib::services::duplicates::invalidate_cache();
    assert!(app_lib::index_bundle::wait_rebuilt(&st, Duration::from_secs(60)));
    let q = FaceQueryDto::default();
    let plan = dup_resolve::resolve_preview(&st, &ResolveScopeDto::All, &q).unwrap();
    assert_eq!(plan.items.len(), 1);
    let it = &plan.items[0];
    let lib_copy = library_home::library_location(&st, &h).unwrap().to_string_lossy().into_owned();
    assert!(!it.member_paths.contains(&lib_copy), "Library không phải thành viên của nhóm trùng: {:?}", it.member_paths);
    assert!(it.losers.iter().chain(std::iter::once(&it.keeper)).all(|m| m.in_library != Some(true)));
    // ép bản Library làm bản thua (cả ẩn lẫn gỡ vào Thùng rác): bị từ chối, không đụng gì
    for action in [ResolveActionDto::Hide, ResolveActionDto::Trash] {
        let req = ResolveRequestDto {
            items: vec![ResolveItemDto { kind: it.kind, key: it.key.clone(), keeper_path: it.keeper.path.clone(), loser_paths: vec![lib_copy.clone()], member_paths: it.member_paths.clone() }],
            action,
            explicit_trash_paths: vec![],
            mode: ResolveModeDto::Chosen,
            join_batch: None,
        };
        let r = dup_resolve::resolve_apply(&st, &req, &|_| Err("không được gọi".into()), 1).unwrap();
        assert_eq!(r.failed.len(), 1, "{r:?}");
        assert!(r.done.is_empty());
    }
    assert!(library_home::library_location(&st, &h).is_some_and(|p| p.is_file()), "bản Library còn nguyên");
}

#[test]
fn junk_files_are_skipped_with_a_reason_and_never_create_library_unknown() {
    let d = tempfile::tempdir().unwrap();
    let (st, sid, h) = watched(d.path());
    let junk = d.path().join("Junk");
    std::fs::create_dir_all(&junk).unwrap();
    std::fs::write(junk.join("ghi-chu.txt"), b"hello").unwrap();
    std::fs::write(junk.join("rong.zip"), b"").unwrap();
    std::fs::write(junk.join("gia.ttf"), [0u8; 64]).unwrap();
    std::fs::copy(roboto(), junk.join("that.ttf")).unwrap();
    let mut paths: Vec<String> = ["ghi-chu.txt", "rong.zip", "gia.ttf", "khong-co.ttf"].iter().map(|n| junk.join(n).to_string_lossy().into_owned()).collect();
    paths.push(junk.join("that.ttf").to_string_lossy().into_owned());
    let r = library_ops::import_files(&st, &paths).unwrap();
    let mut sk: Vec<(String, String)> = r.skipped.clone().unwrap().into_iter().map(|s| (s.name, s.reason)).collect();
    sk.sort();
    assert_eq!(
        sk,
        vec![
            ("ghi-chu.txt".to_string(), "not_font".to_string()),
            ("gia.ttf".to_string(), "invalid_font".to_string()),
            ("khong-co.ttf".to_string(), "missing".to_string()),
            ("rong.zip".to_string(), "not_font".to_string()),
        ]
    );
    // font thật (cùng nội dung bản đã có trong thư mục theo dõi nhưng chưa vào Library) vẫn được xếp chép
    assert_eq!(r.queued, 1);
    wait("xong", || idle(&st) && library_home::library_location(&st, &h).is_some());
    let lib = library_home::root(&st);
    assert!(!lib.join("Unknown").exists(), "không bao giờ tạo Library/Unknown cho file hỏng");
    assert!(std::fs::read_dir(&lib).unwrap().flatten().all(|e| e.file_name() != "Unknown"));
    assert!(junk.join("gia.ttf").is_file(), "file người dùng không đụng");

    // thư mục theo dõi chứa .ttf hỏng: đồng bộ không chép nó
    std::fs::write(d.path().join("Fonts/hong.ttf"), [0u8; 64]).unwrap();
    st.scans.enqueue(&st, &[sid]);
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    library_ops::sync(&st, sid).unwrap();
    std::thread::sleep(Duration::from_millis(500));
    wait("khay rỗng", || idle(&st));
    assert!(!lib.join("Unknown").exists());
    assert!(!walk_names(&lib).iter().any(|n| n == "hong.ttf"));
}

fn walk_names(dir: &Path) -> Vec<String> {
    let mut out = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
            if e.path().is_dir() {
                stack.push(e.path());
            } else {
                out.push(e.file_name().to_string_lossy().into_owned());
            }
        }
    }
    out
}

#[test]
fn orphan_partial_files_from_a_killed_copy_are_swept_at_boot_and_only_ours() {
    let d = tempfile::tempdir().unwrap();
    let lib = d.path().join("Lib");
    let fam = lib.join("Roboto");
    std::fs::create_dir_all(&fam).unwrap();
    // pid thật đã chết: chạy một tiến trình con rồi chờ nó thoát
    let mut child = std::process::Command::new("true").spawn().unwrap();
    let dead = child.id();
    child.wait().unwrap();
    let orphan = fam.join(format!(".roboto.ttf.{dead}-3.partial"));
    let mine_live = fam.join(format!(".live.ttf.{}-1.partial", std::process::id()));
    let foreign = fam.join(".not-ours.partial"); // không đúng mẫu tên tạm của app
    let user_file = fam.join("ghi-chu.txt");
    let real = fam.join("roboto.ttf");
    for p in [&orphan, &mine_live, &foreign, &user_file, &real] {
        std::fs::write(p, b"x").unwrap();
    }
    assert_eq!(library_home::sweep_partials(&lib), 1);
    assert!(!orphan.exists());
    for p in [&mine_live, &foreign, &user_file, &real] {
        assert!(p.exists(), "{}", p.display());
    }
    assert_eq!(library_home::sweep_partials(&lib), 0, "lần sau không còn gì");
}

#[test]
fn cloud_warning_recognises_old_style_sync_folders_under_home() {
    let home = Path::new("/h/u");
    let w = |p: &str| library_ops::cloud_warning_with(Path::new(p), Some(home));
    assert_eq!(w("/h/u/Dropbox/Fonts").as_deref(), Some("dropbox"));
    assert_eq!(w("/h/u/Dropbox (Personal)/x").as_deref(), Some("dropbox"));
    assert_eq!(w("/h/u/OneDrive - Cong ty/x").as_deref(), Some("onedrive"));
    assert_eq!(w("/h/u/Google Drive/My Drive").as_deref(), Some("google_drive"));
    assert_eq!(w("/h/u/iCloud Drive (Archive)/x").as_deref(), Some("icloud"));
    assert_eq!(w("/h/u/Library/Mobile Documents/com~apple~CloudDocs/x").as_deref(), Some("icloud"));
    assert_eq!(w("/h/u/Documents/Fonts"), None);
    assert_eq!(w("/other/Dropbox/x"), None, "chỉ ngay dưới thư mục nhà");
}

#[test]
fn a_paused_copy_worker_writes_into_the_new_root_after_the_library_was_moved() {
    let d = tempfile::tempdir().unwrap();
    let (st, sid, h) = watched(d.path());
    let old = library_home::root(&st);
    app_lib::services::library_copy::set_user_paused(&st, true); // worker đứng yên TRƯỚC khi có việc: không có đua
    let id = library_ops::sync(&st, sid).unwrap();
    assert!(!id.is_empty());
    let dest = library_home::canonical(&d.path().join("moved/Lib")).unwrap();
    move_and_wait(&st, &dest);
    app_lib::services::library_copy::set_user_paused(&st, false);
    wait("chép vào gốc mới", || idle(&st) && library_home::library_location(&st, &h).is_some());
    assert!(library_home::library_location(&st, &h).unwrap().starts_with(&dest), "không ghi vào gốc cũ");
    assert!(!old.exists(), "gốc cũ không bị tạo lại");
}

// ---------- review độc lập: M3–M6, L9–L12 ----------

#[test]
fn m5_l12_a_trailing_slash_or_dot_segment_or_symlink_is_the_same_place() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let root = library_home::root(&st);
    let with_slash = format!("{}/", root.to_string_lossy());
    assert_eq!(app_lib::services::library_move::start(&st, &with_slash).unwrap(), "", "dấu / cuối: cùng chỗ, không làm gì");
    let dotted = format!("{}/./", root.to_string_lossy());
    assert_eq!(app_lib::services::library_move::start(&st, &dotted).unwrap(), "");
    let link = d.path().join("alias");
    std::os::unix::fs::symlink(&root, &link).unwrap();
    assert!(library_home::same_place(&link, &root), "symlink về cùng thư mục");
    assert_eq!(app_lib::services::library_move::start(&st, link.to_str().unwrap()).unwrap(), "");
    assert!(app_lib::services::library_move::start(&st, "/a/b/../c").is_err(), "có `..` bị từ chối");
    // đường dẫn đích có `/` cuối khi chuyển thật: cài đặt + chỉ mục lưu dạng chuẩn hoá (không có `/` cuối)
    let dest = d.path().join("dest/Lib");
    move_and_wait(&st, Path::new(&format!("{}/", dest.to_string_lossy())));
    assert_eq!(library_home::root(&st), library_home::canonical(&dest).unwrap());
    assert!(!library_home::root(&st).to_string_lossy().ends_with('/'));
}

#[test]
fn m6_unsuitable_locations_are_refused_with_a_reason_and_check_location_reports_it() {
    let d = tempfile::tempdir().unwrap();
    let (st, _sid, _h) = watched(d.path());
    let p = |s: &str| app_lib::services::library_ops::check_location(&st, s).unwrap().problem;
    let fonts = d.path().join("Fonts");
    assert_eq!(p(fonts.to_str().unwrap()).as_deref(), Some("overlaps_source"), "trùng thư mục theo dõi");
    assert_eq!(p(fonts.join("Lib").to_str().unwrap()).as_deref(), Some("overlaps_source"), "lồng trong thư mục theo dõi");
    assert_eq!(p("/").as_deref(), Some("system_dir"));
    assert_eq!(p("/System/Library/Fonts").as_deref(), Some("system_dir"));
    assert_eq!(p("/Library/Fonts/Mine").as_deref(), Some("system_dir"));
    assert_eq!(p(library_home::root(&st).join("sub").to_str().unwrap()).as_deref(), Some("nested"));
    let busy = d.path().join("busy");
    std::fs::create_dir_all(&busy).unwrap();
    std::fs::write(busy.join("x"), b"1").unwrap();
    assert_eq!(p(busy.to_str().unwrap()).as_deref(), Some("not_empty"));
    assert_eq!(p(d.path().join("ok/Lib").to_str().unwrap()), None);
    for bad in [fonts.to_str().unwrap(), "/System/Library/Fonts"] {
        assert_eq!(app_lib::services::library_move::start(&st, bad).unwrap_err().code, "not_writable", "{bad}");
    }
}

#[test]
fn m6_a_cross_volume_move_needs_room_for_the_whole_library_plus_one_gb() {
    use app_lib::state::Deps;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::os::unix::fs::MetadataExt;
    let Some(spare) = std::env::var_os("FONTATLAS_TEST_OTHER_VOLUME_DIR").map(PathBuf::from).filter(|p| p.is_dir()) else { return };
    let d = tempfile::tempdir().unwrap();
    let other = tempfile::tempdir_in(&spare).unwrap();
    if std::fs::metadata(other.path()).unwrap().dev() == std::fs::metadata(d.path()).unwrap().dev() {
        return;
    }
    let free = Arc::new(AtomicU64::new(100 << 20)); // 100 MB: thiếu
    let f2 = free.clone();
    let mut deps = Deps::production();
    deps.disk_free = Box::new(move |_| Ok(f2.load(Ordering::SeqCst)));
    let st = AppState::with_deps(AppDirs::under(&d.path().join("data")), Box::new(NoActivation), deps);
    boot::run_boot(&st);
    let dest = other.path().join("Lib");
    let c = app_lib::services::library_ops::check_location(&st, dest.to_str().unwrap()).unwrap();
    assert_eq!(c.problem.as_deref(), Some("not_enough_space"));
    free.store(50 << 30, Ordering::SeqCst);
    assert_eq!(app_lib::services::library_ops::check_location(&st, dest.to_str().unwrap()).unwrap().problem, None);
}

#[test]
fn m3_an_interrupted_move_is_rolled_back_or_completed_at_boot() {
    let d = tempfile::tempdir().unwrap();
    let (st, sid, h) = watched(d.path());
    library_ops::sync(&st, sid).unwrap();
    wait("chép", || idle(&st) && library_home::library_location(&st, &h).is_some());
    let old = library_home::root(&st);
    let new = d.path().join("elsewhere/Lib");
    let journal = |phase: &str| {
        let j = format!(r#"{{"old":{:?},"new":{:?},"phase":"{phase}"}}"#, old.to_string_lossy(), new.to_string_lossy());
        st.with_user(|u| Ok(u.set_setting("library_move_journal", &j)?)).unwrap();
    };
    // (a) chết giữa pha "copying" (cùng ổ, đã đổi tên một mục sang chỗ mới, chỉ mục CHƯA đổi) → đảo lại
    std::fs::create_dir_all(&new).unwrap();
    std::fs::rename(old.join("Roboto"), new.join("Roboto")).unwrap();
    journal("copying");
    library_home::on_boot(&st);
    assert!(old.join("Roboto/roboto.ttf").is_file() && !new.exists(), "mọi thứ về chỗ cũ, chỗ mới dọn");
    assert_eq!(library_home::library_location(&st, &h).as_deref(), Some(old.join("Roboto/roboto.ttf").as_path()));
    assert_eq!(st.with_user(|u| Ok(u.setting("library_move_journal")?)).unwrap().unwrap_or_default(), "", "nhật ký đã xoá");

    // (b) chết sau khi chỉ mục đã đổi ("switched"), còn bản cũ chưa dọn → hoàn tất, giữ chỗ mới
    std::fs::create_dir_all(&new).unwrap();
    std::fs::rename(old.join("Roboto"), new.join("Roboto")).unwrap();
    st.with_store(|s| Ok(s.relocate_library(&old, &new)?)).unwrap();
    std::fs::create_dir_all(&old).unwrap(); // thư mục cũ còn sót (rỗng)
    journal("switched");
    library_home::on_boot(&st);
    assert_eq!(library_home::root(&st), new);
    assert_eq!(library_home::library_location(&st, &h).as_deref(), Some(new.join("Roboto/roboto.ttf").as_path()));
    assert!(!old.exists(), "thư mục cũ rỗng đã dọn");
    assert_eq!(st.with_user(|u| Ok(u.setting("library_move_journal")?)).unwrap().unwrap_or_default(), "");
}

#[test]
fn l10_a_library_root_from_another_machine_that_cannot_be_created_falls_back_to_the_default() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    // giả lập gói khôi phục từ máy khác: gốc Library trỏ tới nơi không tạo được (cha là một FILE)
    let blocker = d.path().join("blocker");
    std::fs::write(&blocker, b"x").unwrap();
    let bad = blocker.join("Library");
    st.with_store(|s| Ok(s.set_library_root(&bad)?)).unwrap();
    st.with_user(|u| Ok(u.set_setting(library_home::SETTING_ROOT, &bad.to_string_lossy())?)).unwrap();
    library_home::on_boot(&st);
    let def = d.path().join("data/Library");
    assert_eq!(library_home::root(&st), def);
    assert!(def.is_dir());
    let s = library_ops::status(&st).unwrap();
    assert_eq!(s.root_reset_from.as_deref(), bad.to_str(), "báo vị trí cũ không dùng được");
    assert_eq!(s.path, def.to_string_lossy());
}

#[test]
fn l9_copy_verified_never_overwrites_a_different_file_that_appeared_at_the_destination() {
    use app_lib::services::organized::copy_verified;
    let d = tempfile::tempdir().unwrap();
    let src = d.path().join("src.ttf");
    std::fs::write(&src, b"noi dung A").unwrap();
    let hash = *blake3::hash(b"noi dung A").as_bytes();
    let dest = d.path().join("dest.ttf");
    std::fs::write(&dest, b"file khac cua nguoi dung").unwrap();
    let e = copy_verified(&src, &dest, &hash).unwrap_err();
    assert_eq!(e.0, "dest_exists");
    assert_eq!(std::fs::read(&dest).unwrap(), b"file khac cua nguoi dung", "không đè");
    assert!(std::fs::read_dir(d.path()).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().ends_with(".partial")), "file tạm đã dọn");
    // đích đã có đúng bản này: coi như xong
    std::fs::write(&dest, b"noi dung A").unwrap();
    assert!(copy_verified(&src, &dest, &hash).is_ok());
}

#[test]
fn d_a_move_needs_at_least_one_gb_free_even_on_the_same_volume() {
    use app_lib::state::Deps;
    use std::sync::atomic::{AtomicU64, Ordering};
    let d = tempfile::tempdir().unwrap();
    let free = Arc::new(AtomicU64::new(62 << 20)); // 62 MB trống
    let f2 = free.clone();
    let mut deps = Deps::production();
    deps.disk_free = Box::new(move |_| Ok(f2.load(Ordering::SeqCst)));
    let st = AppState::with_deps(AppDirs::under(&d.path().join("data")), Box::new(NoActivation), deps);
    boot::run_boot(&st);
    let dest = d.path().join("near/Lib");
    assert_eq!(library_ops::check_location(&st, dest.to_str().unwrap()).unwrap().problem.as_deref(), Some("not_enough_space"));
    assert_eq!(app_lib::services::library_move::start(&st, dest.to_str().unwrap()).unwrap_err().code, "not_writable");
    assert!(!dest.exists());
    free.store(2 << 30, Ordering::SeqCst);
    assert_eq!(library_ops::check_location(&st, dest.to_str().unwrap()).unwrap().problem, None);
}

/// Font đã phân tích rồi bị đám mây "evict": tự đồng bộ không được tải lại lén khi vượt ngưỡng — phải hỏi như lần đầu.
#[test]
fn evicted_fonts_over_the_space_threshold_are_asked_before_being_downloaded_again() {
    use app_lib::services::cloud_download;
    use std::sync::atomic::{AtomicU64, Ordering};
    let d = tempfile::tempdir().unwrap();
    let free = Arc::new(AtomicU64::new(100 << 30));
    let f2 = free.clone();
    let mut deps = app_lib::state::Deps::production();
    deps.disk_free = Box::new(move |_| Ok(f2.load(Ordering::SeqCst)));
    let st = AppState::with_deps(AppDirs::under(&d.path().join("data")), Box::new(NoActivation), deps);
    boot::run_boot(&st);
    let dir = d.path().join("Cloud");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::copy(roboto(), dir.join("roboto.ttf")).unwrap();
    let id = sources::add_source(&st, dir.to_str().unwrap()).unwrap().id;
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    let h: Vec<u8> = st.with_store(|s| Ok(s.conn().query_row("SELECT hash FROM files", [], |r| r.get(0)).unwrap())).unwrap();
    let h: [u8; 32] = h.try_into().unwrap();
    st.with_store(|s| Ok(s.conn().execute("UPDATE file_locations SET cloud_only = 1", []).unwrap())).unwrap();

    free.store(1 << 30, Ordering::SeqCst); // < 5 GB còn lại
    assert_eq!(library_ops::sync(&st, id).unwrap(), "");
    assert!(library_home::library_location(&st, &h).is_none());
    assert_eq!(st.cloud_jobs.needs_confirm(id).map(|c| c.0), Some(1));
    // lượt lên kế hoạch tự tải không được xoá câu hỏi này
    cloud_download::plan_auto(&st).unwrap();
    assert!(st.cloud_jobs.needs_confirm(id).is_some());

    // từ chối: không hỏi lại khi tập file chưa đổi
    cloud_download::decline(&st, id).unwrap();
    assert!(st.cloud_jobs.needs_confirm(id).is_none());
    assert_eq!(library_ops::sync(&st, id).unwrap(), "");
    assert!(st.cloud_jobs.needs_confirm(id).is_none());
    std::fs::write(dir.join(".new.ttf.icloud"), b"").unwrap();
    library_ops::sync(&st, id).unwrap();
    assert!(st.cloud_jobs.needs_confirm(id).is_some(), "tập file đổi thì hỏi lại");
    std::fs::remove_file(dir.join(".new.ttf.icloud")).unwrap();

    // người dùng đồng ý ("Tải về máy")
    cloud_download::download_source_with(&st, id, &|_, _, _| Ok(()), &mut |_| {}).unwrap();
    wait("chép sau khi đồng ý", || idle(&st) && library_home::library_location(&st, &h).is_some());
    assert!(st.cloud_jobs.needs_confirm(id).is_none());
}

/// Mục xếp lúc còn trên máy rồi bị evict trước khi chép: vẫn phải theo ngưỡng, không tải lén.
#[test]
fn a_font_evicted_after_queueing_is_not_downloaded_past_the_threshold() {
    use app_lib::services::library_copy::CloudHooks;
    use std::sync::atomic::{AtomicU32, Ordering};
    let d = tempfile::tempdir().unwrap();
    let mut deps = app_lib::state::Deps::production();
    deps.disk_free = Box::new(|_| Ok(3 << 30));
    let st = AppState::with_deps(AppDirs::under(&d.path().join("data")), Box::new(NoActivation), deps);
    boot::run_boot(&st);
    let dir = d.path().join("Cloud");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::copy(roboto(), dir.join("roboto.ttf")).unwrap();
    let id = sources::add_source(&st, dir.to_str().unwrap()).unwrap().id;
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    let calls = Arc::new(AtomicU32::new(0));
    let n = calls.clone();
    st.library_copy.use_cloud_hooks(CloudHooks {
        is_cloud: Box::new(|_| true),
        fetch: Box::new(move |_, _| {
            n.fetch_add(1, Ordering::SeqCst);
            Ok(())
        }),
    });
    library_ops::sync(&st, id).unwrap();
    wait("mục bị giữ lại", || st.with_store(|s| Ok(s.library_queue_stats()?)).unwrap().failed == 1);
    assert_eq!(calls.load(Ordering::SeqCst), 0);
}

/// Bản tải ghi vào ổ của thư mục cloud: ổ đó chật thì cũng giữ lại, dù ổ Library còn rộng.
#[test]
fn eviction_checks_also_look_at_the_cloud_volume() {
    use app_lib::services::library_copy::CloudHooks;
    use std::sync::atomic::{AtomicU32, Ordering};
    let d = tempfile::tempdir().unwrap();
    let dir = d.path().join("CloudVolume");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::copy(roboto(), dir.join("roboto.ttf")).unwrap();
    let mut deps = app_lib::state::Deps::production();
    deps.disk_free = Box::new(|p| Ok(if p.ends_with("CloudVolume") { (5 << 30) + 1000 } else { 100 << 30 }));
    let st = AppState::with_deps(AppDirs::under(&d.path().join("data")), Box::new(NoActivation), deps);
    boot::run_boot(&st);
    let id = sources::add_source(&st, dir.to_str().unwrap()).unwrap().id;
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    let calls = Arc::new(AtomicU32::new(0));
    let n = calls.clone();
    st.library_copy.use_cloud_hooks(CloudHooks {
        is_cloud: Box::new(|_| true),
        fetch: Box::new(move |_, _| {
            n.fetch_add(1, Ordering::SeqCst);
            Ok(())
        }),
    });
    // xếp lúc còn trên máy rồi "bị evict" trước khi chép
    library_ops::sync(&st, id).unwrap();
    wait("mục bị giữ lại", || st.with_store(|s| Ok(s.library_queue_stats()?)).unwrap().failed == 1);
    assert_eq!(calls.load(Ordering::SeqCst), 0);
}
