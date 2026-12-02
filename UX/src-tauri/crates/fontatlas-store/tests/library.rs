//! Library M1: nguồn `library`, `in_library`, `library_location`, `register_library_copy`, `font_revision`.
mod common;
use common::*;
use fontatlas_store::{SourceKind, StoreError};

fn hash_at(s: &fontatlas_store::Store, path: &std::path::Path) -> [u8; 32] {
    let b: Vec<u8> = s
        .conn()
        .query_row("SELECT f.hash FROM files f JOIN file_locations l ON l.file_id=f.file_id WHERE l.path=?1", [path.to_string_lossy()], |r| r.get(0))
        .unwrap();
    b.try_into().unwrap()
}

#[test]
fn library_source_is_a_singleton_and_old_sources_survive_the_migration() {
    let d = tmp();
    let mut s = open_store(&d.path().join("db"));
    let dir = d.path().join("F");
    std::fs::create_dir_all(&dir).unwrap();
    let a = s.add_source(SourceKind::Directory, "F", Some(&dir)).unwrap();
    assert!(s.library_source().unwrap().is_none());
    let root = d.path().join("Library");
    std::fs::create_dir_all(&root).unwrap();
    let l1 = s.ensure_library_source("Library", &root).unwrap();
    let l2 = s.ensure_library_source("Library", &d.path().join("khac")).unwrap();
    assert_eq!(l1.id, l2.id, "đã có thì giữ nguyên");
    assert_eq!(l1.kind, SourceKind::Library);
    assert_ne!(a, l1.id);
    assert_eq!(count(&s, "SELECT count(*) FROM pragma_table_info('sources', 'u') WHERE name='priority'"), 1);
    let new_root = d.path().join("Library2");
    s.set_library_root(&new_root).unwrap();
    assert_eq!(s.library_source().unwrap().unwrap().path.as_deref(), new_root.to_str());
}

#[test]
fn a_registered_copy_is_the_library_location_and_flags_in_library() {
    let d = tmp();
    let mut s = open_store(&d.path().join("db"));
    let root = d.path().join("Library");
    std::fs::create_dir_all(root.join("Roboto")).unwrap();
    s.ensure_library_source("Library", &root).unwrap();
    let loose = s.add_source(SourceKind::Loose, "Font lẻ", None).unwrap();
    let dl = d.path().join("Downloads");
    std::fs::create_dir_all(&dl).unwrap();
    let orig = dl.join("roboto.ttf");
    std::fs::copy(core_fixture("roboto.ttf"), &orig).unwrap();
    s.import_files(loose, std::slice::from_ref(&orig)).unwrap();
    let h = hash_at(&s, &orig);

    assert_eq!(s.library_location(&h).unwrap(), None, "chưa chép");
    let t = s.file_target(&h).unwrap().unwrap();
    assert!(t.locations.iter().all(|l| !l.in_library));

    let copy = root.join("Roboto/roboto.ttf");
    std::fs::copy(&orig, &copy).unwrap();
    s.register_library_copy(&h, &copy).unwrap();
    s.register_library_copy(&h, &copy).unwrap(); // idempotent
    assert_eq!(count(&s, "SELECT count(*) FROM file_locations"), 2);
    assert_eq!(s.library_location(&h).unwrap().as_deref(), Some(copy.as_path()));
    let t = s.file_target(&h).unwrap().unwrap();
    assert_eq!(t.locations.len(), 2);
    assert_eq!(t.locations.iter().filter(|l| l.in_library).map(|l| l.path.clone()).collect::<Vec<_>>(), vec![copy.clone()]);

    // bản chép mất → không còn là vị trí Thư viện dùng được
    std::fs::remove_file(&copy).unwrap();
    s.refresh_file_source(s.library_source().unwrap().unwrap().id).unwrap();
    assert_eq!(s.library_location(&h).unwrap(), None);
}

#[test]
fn register_rejects_unknown_hash_missing_file_and_a_path_owned_by_another_file() {
    let d = tmp();
    let mut s = open_store(&d.path().join("db"));
    let root = d.path().join("Library");
    std::fs::create_dir_all(&root).unwrap();
    assert!(matches!(s.register_library_copy(&[1; 32], &root.join("x.ttf")), Err(StoreError::NotFound(_))), "chưa có nguồn Thư viện");
    s.ensure_library_source("Library", &root).unwrap();
    let loose = s.add_source(SourceKind::Loose, "Font lẻ", None).unwrap();
    let a = d.path().join("a.ttf");
    std::fs::copy(core_fixture("roboto.ttf"), &a).unwrap();
    s.import_files(loose, std::slice::from_ref(&a)).unwrap();
    let h = hash_at(&s, &a);
    assert!(matches!(s.register_library_copy(&[9; 32], &a), Err(StoreError::NotFound(_))), "hash lạ");
    assert!(s.register_library_copy(&h, &root.join("ghost.ttf")).is_err(), "file không tồn tại");
    // đường dẫn của file khác: dùng đường dẫn `a` (thuộc hash h) để đăng ký cho hash khác
    s.conn().execute("INSERT INTO files(hash,size,container,num_faces,first_seen_at) VALUES (?1,1,'sfnt',0,0)", [&[7u8; 32][..]]).unwrap();
    assert!(matches!(s.register_library_copy(&[7; 32], &a), Err(StoreError::Conflict(_))));
}

#[test]
fn font_revision_round_trips() {
    let d = tmp();
    let mut s = open_store(&d.path().join("db"));
    let loose = s.add_source(SourceKind::Loose, "Font lẻ", None).unwrap();
    let a = d.path().join("a.ttf");
    std::fs::copy(core_fixture("roboto.ttf"), &a).unwrap();
    s.import_files(loose, std::slice::from_ref(&a)).unwrap();
    let h = hash_at(&s, &a);
    assert_eq!(s.font_revision(&h).unwrap(), None);
    s.set_font_revision(&h, 2.137).unwrap();
    assert_eq!(s.font_revision(&h).unwrap(), Some(2.137));
}

#[test]
fn queue_enqueues_once_skips_library_copies_and_confirms_big_batches() {
    let d = tmp();
    let mut s = open_store(&d.path().join("db"));
    let root = d.path().join("Library");
    std::fs::create_dir_all(root.join("Roboto")).unwrap();
    s.ensure_library_source("Library", &root).unwrap();
    let loose = s.add_source(SourceKind::Loose, "Font lẻ", None).unwrap();
    let a = d.path().join("a.ttf");
    std::fs::copy(core_fixture("roboto.ttf"), &a).unwrap();
    s.import_files(loose, std::slice::from_ref(&a)).unwrap();
    let h = hash_at(&s, &a);

    // vượt trần → chưa xếp gì
    let r = s.library_enqueue(&[h], "pin", "", Some(10)).unwrap();
    assert!(r.needs_confirm_bytes.is_some() && r.queued == 0);
    assert_eq!(s.library_queue_stats().unwrap().pending, 0);

    let r = s.library_enqueue(&[h, [3; 32]], "pin", "", Some(u64::MAX)).unwrap();
    assert_eq!((r.queued, r.already, r.unavailable), (1, 0, 1), "hash lạ → unavailable");
    let r = s.library_enqueue(&[h], "pin", "", None).unwrap();
    assert_eq!((r.queued, r.already), (0, 1), "idempotent");
    let st = s.library_queue_stats().unwrap();
    assert_eq!((st.pending, st.copying, st.failed), (1, 0, 0));
    assert!(st.bytes_pending > 0);

    let items = s.library_queue_take(5).unwrap();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0].family, "Roboto");
    assert_eq!(s.library_queue_state(&h).unwrap().as_deref(), Some("copying"));
    assert_eq!(s.library_queue_reset_copying().unwrap(), 1, "tắt đột ngột: trả về pending");
    s.library_queue_take(1).unwrap();
    for _ in 0..3 {
        s.library_queue_fail(&h, "io", true).unwrap();
        s.library_queue_take(1).unwrap();
    }
    assert_eq!(s.library_queue_state(&h).unwrap().as_deref(), Some("failed"), "hết lượt thử");
    let r = s.library_enqueue(&[h], "pin", "", None).unwrap();
    assert_eq!(r.queued, 1, "thử lại có chủ ý đặt failed về pending");

    // có bản Thư viện → already, và xoá khỏi hàng đợi khi xong
    let copy = root.join("Roboto/roboto.ttf");
    std::fs::copy(&a, &copy).unwrap();
    s.register_library_copy(&h, &copy).unwrap();
    s.library_queue_done(&h).unwrap();
    assert_eq!(s.library_queue_stats().unwrap(), Default::default());
    let r = s.library_enqueue(&[h], "pin", "", None).unwrap();
    assert_eq!((r.queued, r.already), (0, 1));
}

#[test]
fn sync_plan_states_origins_forget_and_relocate() {
    let d = tmp();
    let mut s = open_store(&d.path().join("db"));
    let root = d.path().join("Library");
    std::fs::create_dir_all(root.join("Roboto")).unwrap();
    s.ensure_library_source("Library", &root).unwrap();
    let dir = d.path().join("F");
    std::fs::create_dir_all(&dir).unwrap();
    let src = s.add_source(SourceKind::Directory, "F", Some(&dir)).unwrap();
    let a = dir.join("a.ttf");
    std::fs::copy(core_fixture("roboto.ttf"), &a).unwrap();
    s.import_files(src, std::slice::from_ref(&a)).unwrap();
    let h = hash_at(&s, &a);

    let plan = s.library_sync_plan(src).unwrap();
    assert_eq!((plan.to_copy, plan.already, plan.hashes.clone()), (1, 0, vec![h]));
    assert!(plan.bytes > 0);
    assert_eq!(s.library_not_in_library(src).unwrap(), 1);
    assert_eq!(s.library_states(&[h, [5; 32]]).unwrap(), vec![fontatlas_store::LibState::None; 2]);

    s.library_enqueue(&[h], "sync:1", "F", None).unwrap();
    let o = s.library_queue_origins().unwrap();
    assert_eq!((o[0].origin.as_str(), o[0].label.as_str(), o[0].remaining), ("sync:1", "F", 1));
    assert_eq!(s.library_states(&[h]).unwrap(), vec![fontatlas_store::LibState::Copying]);
    assert_eq!(s.library_queue_cancel_origin("sync:1").unwrap(), 1);
    assert_eq!(s.library_states(&[h]).unwrap(), vec![fontatlas_store::LibState::None]);

    // thả file: vị trí đăng ký tạm bị bỏ khi bản chép xong
    let loose = s.add_source(SourceKind::Loose, "Font lẻ", None).unwrap();
    let dropped = d.path().join("drop.ttf");
    std::fs::copy(core_fixture("roboto.ttf"), &dropped).unwrap();
    s.import_files(loose, std::slice::from_ref(&dropped)).unwrap();
    s.library_enqueue(&[h], "import", "drop.ttf", None).unwrap();
    s.library_queue_set_forget(&h, &dropped).unwrap();
    let copy = root.join("Roboto/roboto.ttf");
    std::fs::copy(&a, &copy).unwrap();
    s.register_library_copy(&h, &copy).unwrap();
    s.library_queue_done(&h).unwrap();
    assert_eq!(s.hash_at_path(&dropped).unwrap(), None, "bản ghi vị trí tạm đã bỏ");
    assert!(dropped.is_file(), "file trên đĩa không đụng");
    assert_eq!(s.library_not_in_library(src).unwrap(), 0);
    assert_eq!(s.library_sync_plan(src).unwrap().already, 1);

    // chuyển Thư viện: đổi tiền tố, hash giữ nguyên
    let new_root = d.path().join("Lib2");
    std::fs::rename(&root, &new_root).unwrap();
    assert_eq!(s.relocate_library(&root, &new_root).unwrap(), 1);
    assert_eq!(s.library_location(&h).unwrap().as_deref(), Some(new_root.join("Roboto/roboto.ttf").as_path()));
    assert_eq!(s.library_source().unwrap().unwrap().path.as_deref(), new_root.to_str());
}

#[test]
fn relocate_sets_the_root_setting_in_the_same_transaction_and_register_never_steals_a_watched_location() {
    let d = tmp();
    let mut s = open_store(&d.path().join("db"));
    let root = d.path().join("Library");
    std::fs::create_dir_all(root.join("Roboto")).unwrap();
    s.ensure_library_source("Library", &root).unwrap();
    let dir = d.path().join("F");
    std::fs::create_dir_all(&dir).unwrap();
    let src = s.add_source(SourceKind::Directory, "F", Some(&dir)).unwrap();
    let a = dir.join("a.ttf");
    std::fs::copy(core_fixture("roboto.ttf"), &a).unwrap();
    s.import_files(src, std::slice::from_ref(&a)).unwrap();
    let h = hash_at(&s, &a);
    // L11: file của thư mục theo dõi không bị đăng ký làm bản Library
    assert!(matches!(s.register_library_copy(&h, &a), Err(StoreError::Conflict(_))));
    assert_eq!(s.library_location(&h).unwrap(), None);
    assert_eq!(s.hash_at_path(&a).unwrap(), Some(h), "vị trí vẫn thuộc nguồn cũ");

    let new_root = d.path().join("Lib2");
    s.relocate_library(&root, &new_root).unwrap();
    assert_eq!(s.setting("library_root").unwrap().as_deref(), new_root.to_str(), "cài đặt đổi cùng giao dịch với chỉ mục");
    assert_eq!(s.library_source().unwrap().unwrap().path.as_deref(), new_root.to_str());
}
