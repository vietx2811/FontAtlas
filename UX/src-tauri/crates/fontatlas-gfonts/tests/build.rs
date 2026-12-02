//! Dựng danh mục từ kho giả (byte tự đặt, không phải font thật).

use std::fs;
use std::path::Path;

use fontatlas_gfonts::Catalog;
use fontatlas_gfonts::build::{BuildError, BuildOptions, build};

const COMMIT: &str = "47d54ca1ebb14fd864695f1d39dc734f39017c33";

fn put(root: &Path, rel: &str, bytes: &[u8]) {
    let p = root.join(rel);
    fs::create_dir_all(p.parent().unwrap()).unwrap();
    fs::write(p, bytes).unwrap();
}

fn repo() -> tempfile::TempDir {
    let t = tempfile::tempdir().unwrap();
    let r = t.path();
    put(
        r,
        "ofl/inter/METADATA.pb",
        br#"name: "Inter"
designer: "Rasmus Andersson, Someone Else"
license: "OFL"
category: "SANS_SERIF"
date_added: "2020-01-24"
fonts { name: "Inter" style: "normal" weight: 400 filename: "Inter[wght].ttf" post_script_name: "Inter-Regular" full_name: "Inter Regular" }
fonts { name: "Inter" style: "italic" weight: 400 filename: "Inter-Italic[wght].ttf" post_script_name: "Inter-Italic" full_name: "Inter Italic" }
subsets: "latin"
subsets: "vietnamese"
axes { tag: "wght" min_value: 100.0 max_value: 900.0 }
source { repository_url: "https://example.invalid/inter" files { source_file: "x" dest_file: "y" } }
"#,
    );
    put(r, "ofl/inter/Inter[wght].ttf", b"fake-regular");
    put(r, "ofl/inter/Inter-Italic[wght].ttf", b"fake-italic");
    put(r, "ofl/inter/OFL.txt", b"licence text");
    put(
        r,
        "apache/roboto/METADATA.pb",
        b"name: \"Roboto\"\ndesigner: \"Christian Robertson\"\nlicense: \"APACHE2\"\ncategory: \"SANS_SERIF\"\nfonts { style: \"normal\" weight: 400 filename: \"Roboto-Regular.ttf\" post_script_name: \"Roboto-Regular\" full_name: \"Roboto\" }\nsubsets: \"latin\"\n",
    );
    put(r, "apache/roboto/Roboto-Regular.ttf", b"fake-roboto");
    put(r, "apache/roboto/LICENSE.txt", b"apache text");
    t
}

fn opts(r: &Path, strict: bool) -> BuildOptions {
    BuildOptions { repo: r.to_path_buf(), commit: COMMIT.into(), strict, previous: None, blob_ids: None }
}

#[test]
fn builds_sorted_catalogue_with_hashes_axes_and_vietnamese() {
    let t = repo();
    let rep = build(&opts(t.path(), true)).unwrap();
    let c = &rep.catalog;
    assert_eq!(c.repo_commit, COMMIT);
    assert_eq!(c.families.iter().map(|f| f.family.as_str()).collect::<Vec<_>>(), ["Inter", "Roboto"]);
    let inter = &c.families[0];
    assert_eq!(inter.dir, "ofl/inter");
    assert_eq!(inter.designers, ["Rasmus Andersson", "Someone Else"]);
    assert!(inter.vietnamese && !c.families[1].vietnamese);
    assert_eq!((inter.axes[0].tag.as_str(), inter.axes[0].min, inter.axes[0].max), ("wght", 100.0, 900.0));
    assert_eq!(inter.styles.len(), 2);
    assert_eq!(inter.styles[1].style, "italic");
    assert_eq!(inter.files.len(), 2);
    // sha256("fake-regular") tính độc lập
    assert_eq!(inter.files[0].sha256.len(), 64);
    assert_eq!(inter.files[0].size, 12);
    assert_eq!(inter.files[0].path, "ofl/inter/Inter[wght].ttf");
    assert_eq!(inter.license_file.as_ref().unwrap().path, "ofl/inter/OFL.txt");
    assert_eq!(c.families[1].license_file.as_ref().unwrap().path, "apache/roboto/LICENSE.txt");
}

#[test]
fn sha256_matches_a_known_digest() {
    let t = tempfile::tempdir().unwrap();
    put(t.path(), "ofl/a/METADATA.pb", b"name: \"A\"\nfonts { filename: \"a.ttf\" }\n");
    put(t.path(), "ofl/a/a.ttf", b"abc");
    let c = build(&opts(t.path(), true)).unwrap().catalog;
    assert_eq!(c.families[0].files[0].sha256, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
}

#[test]
fn output_is_deterministic_and_round_trips() {
    let t = repo();
    let a = build(&opts(t.path(), true)).unwrap().catalog;
    let b = build(&opts(t.path(), true)).unwrap().catalog;
    assert_eq!(a.to_gz(), b.to_gz());
    assert_eq!(Catalog::from_gz(&a.to_gz()).unwrap(), a);
}

#[test]
fn broken_family_is_skipped_unless_strict() {
    let t = repo();
    fs::remove_file(t.path().join("apache/roboto/Roboto-Regular.ttf")).unwrap();
    let rep = build(&opts(t.path(), false)).unwrap();
    assert_eq!(rep.catalog.families.len(), 1);
    assert_eq!(rep.skipped[0].0, "apache/roboto");
    assert!(matches!(build(&opts(t.path(), true)), Err(BuildError::Family(..))));
}

#[test]
fn unsafe_filenames_are_refused() {
    let t = tempfile::tempdir().unwrap();
    put(t.path(), "ofl/a/METADATA.pb", b"name: \"A\"\nfonts { filename: \"../../etc/x.ttf\" }\n");
    assert!(build(&opts(t.path(), true)).is_err());
}

#[test]
fn duplicate_names_empty_repo_and_bad_commit_fail() {
    let t = repo();
    put(t.path(), "ofl/inter2/METADATA.pb", b"name: \"inter\"\nfonts { filename: \"i.ttf\" }\n");
    put(t.path(), "ofl/inter2/i.ttf", b"x");
    assert!(matches!(build(&opts(t.path(), true)), Err(BuildError::Duplicate(_))));
    let e = tempfile::tempdir().unwrap();
    assert!(matches!(build(&opts(e.path(), true)), Err(BuildError::Empty(_))));
    let mut o = opts(t.path(), true);
    o.commit = "main".into();
    assert!(matches!(build(&o), Err(BuildError::BadCommit)));
}

#[test]
fn corrupt_oversized_or_foreign_schema_catalogues_are_rejected() {
    assert!(Catalog::from_gz(b"not gzip").is_err());
    let t = repo();
    let mut c = build(&opts(t.path(), true)).unwrap().catalog;
    c.schema_version = 99;
    assert!(Catalog::from_gz(&c.to_gz()).is_err());
}

fn blobs(pairs: &[(&str, &str)]) -> std::collections::HashMap<String, String> {
    pairs.iter().map(|(p, b)| (p.to_string(), b.to_string())).collect()
}

#[test]
fn incremental_build_reuses_unchanged_blobs_and_rehashes_changed_ones() {
    let t = repo();
    let all = [("ofl/inter/Inter[wght].ttf", "b1"), ("ofl/inter/Inter-Italic[wght].ttf", "b2"), ("ofl/inter/OFL.txt", "b3"), ("apache/roboto/Roboto-Regular.ttf", "b4"), ("apache/roboto/LICENSE.txt", "b5")];
    let first = build(&BuildOptions { previous: None, blob_ids: Some(blobs(&all)), ..opts(t.path(), true) }).unwrap();
    assert_eq!((first.reused, first.hashed), (0, 5));
    assert_eq!(first.catalog.families[0].files[0].blob_id.as_deref(), Some("b1"));

    // Roboto đổi nội dung + blob id; Inter giữ nguyên blob → file Inter bị xoá khỏi đĩa vẫn được chép lại từ bản cũ
    fs::write(t.path().join("apache/roboto/Roboto-Regular.ttf"), b"roboto-v2!").unwrap();
    fs::remove_file(t.path().join("ofl/inter/Inter[wght].ttf")).unwrap();
    let mut b2 = all;
    b2[3] = ("apache/roboto/Roboto-Regular.ttf", "b4-new");
    let second = build(&BuildOptions { previous: Some(first.catalog.clone()), blob_ids: Some(blobs(&b2)), ..opts(t.path(), true) }).unwrap();
    assert_eq!((second.reused, second.hashed), (4, 1));
    assert_eq!(second.catalog.families[0].files[0], first.catalog.families[0].files[0]);
    let rob = &second.catalog.families[1].files[0];
    assert_ne!(rob.sha256, first.catalog.families[1].files[0].sha256);
    assert_eq!((rob.size, rob.blob_id.as_deref()), (10, Some("b4-new")));
}

#[test]
fn publish_check_refuses_shrinking_or_incomplete_catalogues() {
    use fontatlas_gfonts::build::check_publishable;
    let t = repo();
    let full = build(&opts(t.path(), true)).unwrap().catalog;
    assert!(check_publishable(&full, Some(&full), 2).is_ok());
    let mut shrunk = full.clone();
    shrunk.families.pop();
    assert!(check_publishable(&shrunk, Some(&full), 2).unwrap_err().contains("giảm"));
    assert!(check_publishable(&shrunk, Some(&full), 60).is_ok());
    let mut bad = full.clone();
    bad.families[0].files[0].sha256 = "xyz".into();
    assert!(check_publishable(&bad, None, 2).unwrap_err().contains("sha256"));
    let mut dangling = full.clone();
    dangling.families[0].styles[0].file = "nope.ttf".into();
    assert!(check_publishable(&dangling, None, 2).is_err());
}

#[test]
fn incremental_catalogue_equals_a_full_build_even_when_unchanged_files_are_absent_from_disk() {
    let t = repo();
    let all = [("ofl/inter/Inter[wght].ttf", "b1"), ("ofl/inter/Inter-Italic[wght].ttf", "b2"), ("ofl/inter/OFL.txt", "b3"), ("apache/roboto/Roboto-Regular.ttf", "b4"), ("apache/roboto/LICENSE.txt", "b5")];
    let full = build(&BuildOptions { previous: None, blob_ids: Some(blobs(&all)), ..opts(t.path(), true) }).unwrap().catalog;
    assert!(full.families.iter().all(|f| f.files.iter().chain(f.license_file.iter()).all(|e| e.blob_id.is_some())), "dựng đủ cũng ghi blob_id");
    assert!(full.families[0].license_file.is_some() && full.families[1].license_file.is_some());

    // clone blobless: họ không đổi chỉ còn METADATA trên đĩa (font + giấy phép chưa tải), danh sách blob vẫn đủ
    for p in ["ofl/inter/Inter[wght].ttf", "ofl/inter/Inter-Italic[wght].ttf", "ofl/inter/OFL.txt", "apache/roboto/LICENSE.txt"] {
        fs::remove_file(t.path().join(p)).unwrap();
    }
    let inc = build(&BuildOptions { previous: Some(full.clone()), blob_ids: Some(blobs(&all)), ..opts(t.path(), true) }).unwrap();
    assert_eq!((inc.reused, inc.hashed), (5, 0));
    assert_eq!(inc.catalog, full);
    // so theo họ, bỏ blob_id, với bản dựng đủ không dùng blob
    let strip = |c: &fontatlas_gfonts::Catalog| {
        let mut c = c.clone();
        for f in &mut c.families {
            for e in f.files.iter_mut().chain(f.license_file.iter_mut()) {
                e.blob_id = None;
            }
        }
        c.families
    };
    let fresh = repo();
    let nobl = build(&opts(fresh.path(), true)).unwrap().catalog;
    assert_eq!(strip(&inc.catalog), strip(&nobl));
}

#[test]
fn loading_rejects_catalogues_with_unsafe_or_malformed_values() {
    let t = repo();
    let good = build(&opts(t.path(), true)).unwrap().catalog;
    assert!(Catalog::from_gz(&good.to_gz()).is_ok());
    type Mutate = fn(&mut Catalog);
    let cases: [(&str, Mutate); 12] = [
        ("commit không phải 40 hex", |c| c.repo_commit = "main".into()),
        ("dir ngoài ofl|apache|ufl", |c| c.families[0].dir = "etc/inter".into()),
        ("dir có đoạn thừa", |c| c.families[0].dir = "ofl/inter/x".into()),
        ("path có ..", |c| c.families[0].files[0].path = "ofl/inter/../../x".into()),
        ("path ngoài dir của họ", |c| c.families[0].files[0].path = "ofl/other/Inter.ttf".into()),
        ("path tuyệt đối", |c| c.families[0].files[0].path = "/etc/passwd".into()),
        ("path quá nông", |c| c.families[0].files[0].path = "Inter.ttf".into()),
        ("tên file bắt đầu bằng dấu chấm", |c| c.families[0].files[0].path = "ofl/inter/.hidden".into()),
        ("sha256 không phải 64 hex", |c| c.families[0].files[0].sha256 = "abc".into()),
        ("licenseFile sai quy tắc", |c| c.families[0].license_file.as_mut().unwrap().path = "ofl/inter/sub/OFL.txt".into()),
        ("style trỏ file không có", |c| c.families[0].styles[0].file = "ofl/inter/nope.ttf".into()),
        ("họ không có file", |c| c.families[1].files.clear()),
    ];
    for (name, f) in cases {
        let mut c = good.clone();
        f(&mut c);
        assert!(matches!(Catalog::from_gz(&c.to_gz()), Err(fontatlas_gfonts::catalog::CatalogError::Invalid)), "{name}");
    }
}
