//! Adobe Fonts chỉ đọc: thư mục `…/Adobe/CoreSync/plugins/livetype` không bao giờ được quét hay nhập (không mở, không hash).
mod common;
use common::*;
use fontatlas_store::{FileImportOutcome, SourceKind, is_adobe_cc_path};

fn livetype(d: &std::path::Path) -> std::path::PathBuf {
    let p = d.join("Adobe/CoreSync/plugins/livetype/r");
    std::fs::create_dir_all(&p).unwrap();
    std::fs::copy(core_fixture("roboto.ttf"), p.join("123.ttf")).unwrap();
    p
}

#[test]
fn path_rule_matches_only_the_four_component_sequence() {
    assert!(is_adobe_cc_path(std::path::Path::new("/x/Adobe/CoreSync/plugins/livetype/.r/.1.otf")));
    assert!(!is_adobe_cc_path(std::path::Path::new("/x/Adobe/CoreSync/plugins/other/a.otf")));
    assert!(!is_adobe_cc_path(std::path::Path::new("/x/Fonts/livetype/a.otf")));
}

#[test]
fn scanning_a_parent_or_the_livetype_folder_itself_finds_nothing() {
    let d = tmp();
    let lt = livetype(d.path());
    for (n, root) in [d.path().join("Adobe"), lt.clone()].into_iter().enumerate() {
        let mut s = open_store(&d.path().join(format!("db{n}")));
        let id = s.add_source(SourceKind::Directory, "a", Some(&root)).unwrap();
        s.rescan_source(id).unwrap();
        assert_eq!(count(&s, "SELECT count(*) FROM file_locations"), 0, "không nhập file nào của Adobe (gốc #{n})");
        assert_eq!(count(&s, "SELECT count(*) FROM files"), 0, "không hash file nào của Adobe (gốc #{n})");
    }
}

#[test]
fn single_file_import_refuses_adobe_files_without_touching_them() {
    let d = tmp();
    let lt = livetype(d.path());
    let mut s = open_store(&d.path().join("db"));
    let loose = s.add_source(SourceKind::Loose, "Font lẻ", None).unwrap();
    let out = s.import_files(loose, &[lt.join("123.ttf"), lt.join("ghost.ttf")]).unwrap();
    assert!(out.iter().all(|(_, o)| *o == FileImportOutcome::AdobeManaged), "{out:?}");
    assert_eq!(count(&s, "SELECT count(*) FROM file_locations"), 0);
}
