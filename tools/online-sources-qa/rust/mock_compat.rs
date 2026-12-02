//! Chốt tương thích: catalogue do mock (gf_mock.py build) và bản thu nhỏ của catalogue thật phải đọc được bằng `Catalog::from_gz`.
//! Chép file này vào `UX/src-tauri/crates/fontatlas-gfonts/tests/` khi crate đã vào dev/mvp.
//!   FONTATLAS_MOCK_DIR=<thư mục `gf_mock.py build`> cargo test -p fontatlas-gfonts --test mock_compat
//! Không đặt FONTATLAS_MOCK_DIR thì test bỏ qua phần mock (vẫn kiểm bản thu nhỏ nếu đặt FONTATLAS_REAL_SUBSET).
use fontatlas_gfonts::Catalog;

fn check(path: &str) {
    let c = Catalog::from_gz(&std::fs::read(path).unwrap_or_else(|e| panic!("{path}: {e}"))).unwrap_or_else(|e| panic!("{path}: {e}"));
    assert!(!c.families.is_empty(), "{path}");
    for fam in &c.families {
        for s in &fam.styles {
            assert!(fam.files.iter().any(|x| x.path == s.file), "{path}: style của {} trỏ tới file không có trong files", fam.family);
        }
        assert!(fam.files.iter().all(|x| x.sha256.len() == 64 && x.size > 0), "{path}: {}", fam.family);
    }
}

#[test]
fn mock_and_real_subset_catalogues_parse() {
    if let Ok(d) = std::env::var("FONTATLAS_MOCK_DIR") {
        check(&format!("{d}/catalogue.v1.json.gz"));
        check(&format!("{d}/catalogue.v2.json.gz"));
    }
    if let Ok(p) = std::env::var("FONTATLAS_REAL_SUBSET") {
        check(&p);
    }
}
