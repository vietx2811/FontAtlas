use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use app_lib::dto::export::*;
use app_lib::dto::library::*;
use app_lib::index_bundle::wait_rebuilt;
use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, export_faces as export, library, sources};
use app_lib::state::{AppDirs, AppState};

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name)
}

/// Thư viện với 2 font thật; `dup.ttf` là bản sao byte-đúng của roboto (cùng hash, khác thư mục + cùng tên file).
fn lib(root: &Path) -> (Arc<AppState>, Vec<FaceKeyDto>) {
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let a = root.join("A");
    let b = root.join("B");
    std::fs::create_dir_all(&a).unwrap();
    std::fs::create_dir_all(&b).unwrap();
    std::fs::copy(fixture("roboto.ttf"), a.join("Same.ttf")).unwrap();
    std::fs::copy(fixture("open_sans.ttf"), b.join("Same.ttf")).unwrap(); // trùng tên, khác nội dung
    sources::add_source(&st, a.to_str().unwrap()).unwrap();
    sources::add_source(&st, b.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));
    let page = library::query_faces(&st, &FaceQueryDto { limit: 100, ..Default::default() }).unwrap();
    let faces = page.items.iter().map(|r| FaceKeyDto { hash_hex: r.hash_hex.clone(), face_index: r.face_index }).collect();
    (st, faces)
}

fn names(dir: &Path) -> Vec<String> {
    let mut v: Vec<String> = std::fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    v.sort();
    v
}

#[test]
fn copies_each_file_once_renames_name_clashes_and_leaves_sources_alone() {
    let t = tempfile::tempdir().unwrap();
    let (st, faces) = lib(t.path());
    assert!(faces.len() >= 2);
    let out = t.path().join("out");
    std::fs::create_dir_all(&out).unwrap();
    std::fs::write(out.join("Same.ttf"), b"mine").unwrap(); // file có sẵn của người dùng: không bị ghi đè
    let mut dup = faces.clone();
    dup.push(faces[0].clone()); // trùng face: vẫn chỉ một file
    let r = export::export_faces_to_folder(&st, &dup, out.to_str().unwrap(), &ExportOptsDto::default()).unwrap();
    assert_eq!(r.copied as usize, faces.len(), "{r:?}");
    assert!(r.skipped.is_empty());
    assert_eq!(std::fs::read(out.join("Same.ttf")).unwrap(), b"mine");
    let n = names(&out);
    assert!(n.contains(&"Same (2).ttf".to_string()) && n.contains(&"Same (3).ttf".to_string()), "{n:?}");
    // CHÉP: nguồn còn nguyên
    assert!(t.path().join("A/Same.ttf").exists() && t.path().join("B/Same.ttf").exists());
}

#[test]
fn skips_faces_without_a_local_file_with_a_reason_and_rejects_protected_or_missing_dest() {
    let t = tempfile::tempdir().unwrap();
    let (st, faces) = lib(t.path());
    let out = t.path().join("out");
    std::fs::create_dir_all(&out).unwrap();
    let ghost = FaceKeyDto { hash_hex: "ab".repeat(32), face_index: 0 };
    let r = export::export_faces_to_folder(&st, &[faces[0].clone(), ghost.clone()], out.to_str().unwrap(), &ExportOptsDto::default()).unwrap();
    assert_eq!(r.copied, 1);
    assert_eq!(r.skipped.len(), 1);
    assert_eq!(r.skipped[0].face, ghost);
    assert_eq!(r.skipped[0].reason, ExportSkipReasonDto::NoFile);
    // file đã mất khỏi đĩa → không có bản local → NoFile/skip, không panic
    for bad in ["/Library/Fonts", "/System/Library/Fonts", "/no/such/dir"] {
        assert!(export::export_faces_to_folder(&st, &faces, bad, &ExportOptsDto::default()).is_err(), "{bad}");
    }
    let home = std::env::var("HOME").unwrap();
    let uf = format!("{home}/Library/Fonts");
    if Path::new(&uf).is_dir() {
        assert!(export::export_faces_to_folder(&st, &faces, &uf, &ExportOptsDto::default()).is_err());
    }
}

#[test]
fn zip_option_writes_one_valid_archive_with_unique_entry_names() {
    let t = tempfile::tempdir().unwrap();
    let (st, faces) = lib(t.path());
    let out = t.path().join("out");
    std::fs::create_dir_all(&out).unwrap();
    let r = export::export_faces_to_folder(&st, &faces, out.to_str().unwrap(), &ExportOptsDto { zip: true, ..Default::default() }).unwrap();
    assert_eq!(r.copied as usize, faces.len());
    assert_eq!(names(&out), vec!["FontAtlas Fonts.zip".to_string()]);
    assert!(r.target.ends_with("FontAtlas Fonts.zip"));
    // lần hai không đè zip cũ
    export::export_faces_to_folder(&st, &faces, out.to_str().unwrap(), &ExportOptsDto { zip: true, ..Default::default() }).unwrap();
    assert_eq!(names(&out).len(), 2);
    if let Ok(o) = std::process::Command::new("/usr/bin/unzip").arg("-t").arg(out.join("FontAtlas Fonts.zip")).output() {
        let text = String::from_utf8_lossy(&o.stdout);
        assert!(o.status.success() && text.contains("No errors"), "{text}");
        let l = std::process::Command::new("/usr/bin/unzip").arg("-Z1").arg(out.join("FontAtlas Fonts.zip")).output().unwrap();
        let list = String::from_utf8_lossy(&l.stdout).to_string();
        assert!(list.contains("Same.ttf") && list.contains("Same (2).ttf"), "{list}");
    }
}

#[test]
fn zip_name_is_sanitized() {
    use app_lib::services::export_faces::sanitize_zip_name as z;
    assert_eq!(z(None), "FontAtlas Fonts");
    assert_eq!(z(Some("Display picks")), "Display picks");
    assert_eq!(z(Some("Quán cà phê Sài Gòn")), "Quán cà phê Sài Gòn");
    assert_eq!(z(Some("a/b\\c:d")), "abcd");
    assert_eq!(z(Some("../../etc/passwd")), "etcpasswd");
    assert_eq!(z(Some("....")), "FontAtlas Fonts");
    assert_eq!(z(Some(" . ")), "FontAtlas Fonts");
    assert_eq!(z(Some("x\u{0}\ny")), "xy");
    let long = "ế".repeat(100); // 300 byte
    let n = z(Some(&long));
    assert!(n.len() <= 120 && n.chars().all(|c| c == 'ế') && !n.is_empty());
}

#[test]
fn zip_uses_given_name_and_never_escapes_dest_and_dedups() {
    let t = tempfile::tempdir().unwrap();
    let (st, faces) = lib(t.path());
    let out = t.path().join("out");
    std::fs::create_dir_all(&out).unwrap();
    let o = ExportOptsDto { zip: true, zip_name: Some("../Bộ chữ/Tiêu đề".into()) };
    let r = export::export_faces_to_folder(&st, &faces, out.to_str().unwrap(), &o).unwrap();
    assert_eq!(names(&out), vec!["Bộ chữTiêu đề.zip".to_string()]);
    assert!(r.target.ends_with("Bộ chữTiêu đề.zip"));
    export::export_faces_to_folder(&st, &faces, out.to_str().unwrap(), &o).unwrap();
    let mut n = names(&out); n.sort();
    assert_eq!(n, vec!["Bộ chữTiêu đề (2).zip".to_string(), "Bộ chữTiêu đề.zip".to_string()]);
    assert!(!t.path().join("Bộ chữTiêu đề.zip").exists());
}
