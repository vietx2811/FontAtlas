//! Bảng dẫn xuất `face_makers` (hãng chữ / người thiết kế).
mod common;
use common::*;
use fontatlas_store::{SourceKind, Store};

/// Mỗi phần tử: (manufacturer, designer, vendor_id) → một face riêng.
fn library(dir: &std::path::Path, faces: &[(&str, &str, &str)]) -> Store {
    let mut s = open_store(dir);
    let src = s.add_source(SourceKind::Directory, "x", Some(std::path::Path::new("/x"))).unwrap();
    let base = report("roboto.ttf");
    let items = faces
        .iter()
        .enumerate()
        .map(|(i, (m, d, v))| {
            let mut r = fake_report(&base, &format!("f{i}"), &format!("Fam{i}"));
            let meta = &mut r.faces[0].metadata;
            let opt = |x: &str| (!x.is_empty()).then(|| x.to_string());
            (meta.manufacturer, meta.designer, meta.vendor_id) = (opt(m), opt(d), opt(v));
            item(src, &format!("/x/{i}.ttf"), &r)
        })
        .collect();
    s.ingest(items, 1).unwrap();
    s
}

/// (family, kind, key, name, source)
fn rows(s: &Store) -> Vec<(String, String, String, String, String)> {
    s.conn()
        .prepare("SELECT f.family_name, m.kind, m.key, m.name, m.source FROM face_makers m JOIN faces f USING(face_id) ORDER BY 1,2,3")
        .unwrap()
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap()
}

fn row(f: &str, k: &str, key: &str, name: &str, src: &str) -> (String, String, String, String, String) {
    (f.into(), k.into(), key.into(), name.into(), src.into())
}

#[test]
fn ingest_writes_foundry_and_each_designer() {
    let d = tmp();
    let s = library(d.path(), &[("Monotype Imaging Inc.", "Đỗ Văn, B", "MONO")]);
    assert_eq!(
        rows(&s),
        [
            row("Fam0", "designer", "b", "B", "file"),
            row("Fam0", "designer", "do van", "Đỗ Văn", "file"),
            row("Fam0", "foundry", "monotype", "Monotype", "file"),
        ]
    );
    let v: Option<String> = s.conn().query_row("SELECT vendor_id FROM faces", [], |r| r.get(0)).unwrap();
    assert_eq!(v.as_deref(), Some("MONO"));
}

#[test]
fn backfill_fills_makers_for_faces_ingested_before_v10_without_reading_files() {
    let d = tmp();
    {
        let s = library(d.path(), &[("Linotype GmbH", "A", "LINO")]);
        s.conn()
            .execute_batch("DELETE FROM face_makers; UPDATE faces SET vendor_id=NULL; DELETE FROM meta WHERE key='makers_backfill';")
            .unwrap();
    }
    let s = open_store(d.path());
    assert_eq!(rows(&s), [row("Fam0", "designer", "a", "A", "file"), row("Fam0", "foundry", "linotype", "Linotype", "file")]);
    let v: Option<String> = s.conn().query_row("SELECT vendor_id FROM faces", [], |r| r.get(0)).unwrap();
    assert_eq!(v.as_deref(), Some("LINO"));
}

#[test]
fn vendor_fallback_borrows_only_from_a_unanimous_vendor_with_two_named_faces() {
    let d = tmp();
    let mut s = library(
        d.path(),
        &[
            // đồng nhất, 2 face có tên → mượn
            ("Alpha Inc.", "", "ALPH"), ("Alpha", "", "ALPH"), ("", "", "ALPH"),
            // hai hãng khác nhau → không mượn dù một bên nhiều hơn
            ("Beta", "", "MIXD"), ("Beta", "", "MIXD"), ("Gamma", "", "MIXD"), ("", "", "MIXD"),
            // chỉ 1 face có tên → không mượn
            ("Delta", "", "ONE1"), ("", "", "ONE1"),
            // mã không tra được → không rõ, không hiện mã
            ("", "", "ADBO"), ("", "", "pyrs"),
        ],
    );
    s.refresh_vendor_makers().unwrap();
    s.refresh_vendor_makers().unwrap(); // chạy lại không nhân đôi
    let got: Vec<_> = rows(&s).into_iter().filter(|r| r.4 == "vendor").collect();
    assert_eq!(got, [row("Fam2", "foundry", "alpha", "Alpha", "vendor")]);
}

#[test]
fn vendor_fallback_never_borrows_through_shared_or_junk_codes() {
    let d = tmp();
    let mut faces: Vec<(&str, &str, &str)> = Vec::new();
    for code in ["GOOG", "NONE", "UKWN", "ALTS", "PfEd", "pfed", "", "AB\0\0"] {
        faces.extend([("Colophon Foundry", "", code), ("Colophon Foundry", "", code), ("", "", code)]);
    }
    let mut s = library(d.path(), &faces);
    assert_eq!(s.refresh_vendor_makers().unwrap(), 0);
}

#[test]
fn maker_names_drop_nul_and_control_characters() {
    let d = tmp();
    let s = library(d.path(), &[("FTH\0", "Ann\0\u{1}", "")]);
    assert_eq!(rows(&s), [row("Fam0", "designer", "ann", "Ann", "file"), row("Fam0", "foundry", "fth", "FTH", "file")]);
}

fn q(foundries: &[&str], designers: &[&str]) -> fontatlas_store::FaceQuery {
    fontatlas_store::FaceQuery {
        foundries: foundries.iter().map(|s| s.to_string()).collect(),
        designers: designers.iter().map(|s| s.to_string()).collect(),
        include_missing: true,
        limit: 100,
        ..Default::default()
    }
}

fn families(s: &Store, q: &fontatlas_store::FaceQuery) -> Vec<String> {
    let mut v: Vec<String> = s.query_faces(q).unwrap().items.into_iter().map(|r| r.family).collect();
    v.sort();
    v
}

fn three(d: &std::path::Path) -> Store {
    library(d, &[("Alpha", "Ann", ""), ("Beta", "Ann, Bob", ""), ("", "", "")])
}

#[test]
fn maker_filters_are_or_within_a_kind_and_and_across_kinds() {
    let d = tmp();
    let s = three(d.path());
    assert_eq!(families(&s, &q(&["alpha", "beta"], &[])), ["Fam0", "Fam1"]);
    assert_eq!(families(&s, &q(&["alpha", "beta"], &["bob"])), ["Fam1"]);
    assert!(!q(&["alpha"], &[]).is_unfiltered() && !q(&[], &["ann"]).is_unfiltered());
}

#[test]
fn the_empty_key_selects_faces_without_a_maker() {
    let d = tmp();
    let s = three(d.path());
    assert_eq!(families(&s, &q(&[""], &[])), ["Fam2"]);
    assert_eq!(families(&s, &q(&["", "alpha"], &[])), ["Fam0", "Fam2"]);
    assert_eq!(families(&s, &q(&[], &[""])), ["Fam2"]);
}

#[test]
fn maker_facets_count_families_ignore_their_own_selection_and_put_unknown_last() {
    use fontatlas_store::MakerKind;
    let d = tmp();
    let s = three(d.path());
    let got = |q: &fontatlas_store::FaceQuery, kind| -> Vec<(String, String, u32)> {
        s.maker_facets(q, None, kind).unwrap().into_iter().map(|m| (m.key, m.name, m.families)).collect()
    };
    let t = |k: &str, n: &str, c: u32| (k.to_string(), n.to_string(), c);
    assert_eq!(got(&q(&[], &["bob"]), MakerKind::Designer), [t("ann", "Ann", 2), t("bob", "Bob", 1), t("", "", 1)]);
    assert_eq!(got(&q(&[], &["bob"]), MakerKind::Foundry), [t("beta", "Beta", 1)]);
}

#[test]
fn maker_facets_count_styles_and_sort_by_them() {
    use fontatlas_store::MakerKind;
    let d = tmp();
    let mut s = open_store(d.path());
    let src = s.add_source(SourceKind::Directory, "x", Some(std::path::Path::new("/x"))).unwrap();
    let base = report("roboto.ttf");
    // Alpha: 1 họ 3 kiểu; Beta: 2 họ 2 kiểu
    let items = [("Duo", "Alpha"), ("Duo", "Alpha"), ("Duo", "Alpha"), ("B1", "Beta"), ("B2", "Beta")]
        .iter()
        .enumerate()
        .map(|(i, (family, maker))| {
            let mut r = fake_report(&base, &format!("s{i}"), family);
            r.faces[0].metadata.manufacturer = Some(maker.to_string());
            r.faces[0].metadata.designer = None;
            r.faces[0].metadata.vendor_id = None;
            item(src, &format!("/x/{i}.ttf"), &r)
        })
        .collect();
    s.ingest(items, 1).unwrap();
    let got = |kind| -> Vec<(String, u32, u32)> {
        s.maker_facets(&q(&[], &[]), None, kind).unwrap().into_iter().map(|m| (m.key, m.faces, m.families)).collect()
    };
    assert_eq!(got(MakerKind::Foundry), [("alpha".to_string(), 3, 1), ("beta".to_string(), 2, 2)]);
    assert_eq!(got(MakerKind::Designer), [(String::new(), 5, 3)]);
}
