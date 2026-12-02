//! gf-catalog --max-skipped N: họ có METADATA.pb trỏ tới file không có trong kho (như ofl/calsans của google/fonts
//! ghi `CalSans[GEOM,SHRP,YTAS,opsz,wght].ttf` mà kho chỉ có `CalSans[GEOM,SHRP,opsz,wght].ttf`) bị bỏ qua và ghi lại, không làm hỏng cả lần dựng.

use std::fs;
use std::path::Path;
use std::process::Command;

const COMMIT: &str = "659809eda7ec80537c26fcc286990c183a71dab0";

fn put(root: &Path, rel: &str, bytes: &[u8]) {
    let p = root.join(rel);
    fs::create_dir_all(p.parent().unwrap()).unwrap();
    fs::write(p, bytes).unwrap();
}

fn repo() -> tempfile::TempDir {
    let t = tempfile::tempdir().unwrap();
    let r = t.path();
    put(r, "ofl/inter/METADATA.pb", b"name: \"Inter\"\nfonts { style: \"normal\" weight: 400 filename: \"Inter[opsz,wght].ttf\" post_script_name: \"Inter-Regular\" full_name: \"Inter\" }\nsubsets: \"latin\"\n");
    put(r, "ofl/inter/Inter[opsz,wght].ttf", b"fake-inter");
    put(r, "ofl/calsans/METADATA.pb", b"name: \"Cal Sans\"\nfonts { style: \"normal\" weight: 400 filename: \"CalSans[GEOM,SHRP,YTAS,opsz,wght].ttf\" post_script_name: \"CalSans\" full_name: \"Cal Sans\" }\nsubsets: \"latin\"\n");
    put(r, "ofl/calsans/CalSans[GEOM,SHRP,opsz,wght].ttf", b"fake-cal");
    t
}

fn run(r: &Path, out: &Path, flag: &[&str]) -> (i32, String) {
    let o = Command::new(env!("CARGO_BIN_EXE_gf-catalog")).args(["--repo"]).arg(r).arg("--out").arg(out).args(["--commit", COMMIT]).args(flag).output().unwrap();
    (o.status.code().unwrap_or(-1), String::from_utf8_lossy(&o.stderr).into_owned())
}

#[test]
fn max_skipped_tolerates_few_broken_families_but_not_more() {
    let t = repo();
    let o = tempfile::tempdir().unwrap();
    let out = o.path().join("c.json.gz");
    let (rc, err) = run(t.path(), &out, &["--max-skipped", "5"]);
    assert_eq!(rc, 0, "{err}");
    assert!(err.contains("skipped ofl/calsans") && err.contains("1 families"), "{err}");
    assert!(out.is_file());
    let out0 = o.path().join("c0.json.gz");
    let (rc, err) = run(t.path(), &out0, &["--max-skipped", "0"]);
    assert_eq!(rc, 1, "{err}");
    assert!(!out0.exists());
    let outs = o.path().join("cs.json.gz");
    let (rc, _) = run(t.path(), &outs, &["--strict"]);
    assert_eq!(rc, 1);
}
