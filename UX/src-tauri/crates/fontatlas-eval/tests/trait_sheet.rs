//! Ảnh cho người chấm gold: mỗi đặc trưng phân lớp có ảnh glyph, phiếu không lộ số đo.
use std::path::Path;
use std::process::Command;

use fontatlas_eval::trait_gold::CATEGORICAL;

#[test]
fn export_writes_one_glyph_image_per_label_row_without_revealing_predictions() {
    let d = tempfile::tempdir().unwrap();
    let (fonts, out) = (d.path().join("fonts"), d.path().join("out"));
    std::fs::create_dir_all(&fonts).unwrap();
    std::fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("../fontatlas-core/tests/fixtures/roboto.ttf"), fonts.join("roboto.ttf")).unwrap();
    let st = Command::new(env!("CARGO_BIN_EXE_traits_gold")).arg("export").arg(&fonts).arg(&out).status().unwrap();
    assert!(st.success());
    let mut r = csv::Reader::from_path(out.join("labels.csv")).unwrap();
    assert_eq!(r.headers().unwrap().iter().collect::<Vec<_>>(), ["file", "face_index", "trait_id", "label", "image"]);
    let rows: Vec<csv::StringRecord> = r.records().map(Result::unwrap).collect();
    assert_eq!(rows.len(), CATEGORICAL.len());
    for row in &rows {
        assert_eq!(&row[3], "");
        let image = &row[4];
        // tên ảnh chỉ là số thứ tự
        assert!(image.starts_with("img/") && image[4..].trim_end_matches(".png").chars().all(|c| c.is_ascii_digit()), "{image}");
        let bytes = std::fs::read(out.join(image)).unwrap();
        assert!(bytes.starts_with(b"\x89PNG") && bytes.len() > 200, "{} {image}", &row[2]);
    }
}
