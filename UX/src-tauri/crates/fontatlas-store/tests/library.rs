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
