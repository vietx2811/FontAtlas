//! Hai phép kiểm chạy mỗi lần mở app: rẻ và không giữ khoá store lúc đi cây thư mục.
mod common;

use std::collections::HashSet;

use common::{item, open_store, report, tmp};
use fontatlas_store::has_font_outside;

#[test]
fn has_font_outside_sees_only_visible_font_files_missing_from_the_set() {
    let d = tmp();
    let root = d.path().join("lib");
    std::fs::create_dir_all(root.join("sub")).unwrap();
    for f in ["a.ttf", "sub/b.otf", ".hidden.ttf", "note.txt"] {
        std::fs::write(root.join(f), b"x").unwrap();
    }
    let path = |f: &str| root.join(f).to_string_lossy().into_owned();
    let mut known: HashSet<String> = [path("a.ttf"), path("sub/b.otf")].into();
    assert!(!has_font_outside(&root, &known));
    known.remove(&path("sub/b.otf"));
    assert!(has_font_outside(&root, &known));
    assert!(!has_font_outside(&d.path().join("không có"), &known));
}

#[test]
fn indexed_paths_under_and_has_locations() {
    let d = tmp();
    let mut s = open_store(d.path());
    assert!(!s.has_locations(1).unwrap());
    let r = report("libre_baskerville.ttf");
    s.ingest(vec![item(1, "/lib/a.ttf", &r), item(2, "/library-khác/b.ttf", &r)], 1).unwrap();
    assert!(s.has_locations(1).unwrap());
    assert!(!s.has_locations(3).unwrap());
    assert_eq!(s.indexed_paths_under(std::path::Path::new("/lib")).unwrap(), HashSet::from(["/lib/a.ttf".to_string()]));
}
