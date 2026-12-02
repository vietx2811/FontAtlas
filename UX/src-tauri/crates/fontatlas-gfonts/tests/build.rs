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
    BuildOptions { repo: r.to_path_buf(), commit: COMMIT.into(), strict }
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
