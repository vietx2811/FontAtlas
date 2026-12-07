mod common;
use common::*;
use fontatlas_core::Container;
use fontatlas_store::{FaceQuery, Store};

/// (family, container, gsub, gpos, color_tables, số file cùng family)
type Spec = (&'static str, Container, &'static [&'static str], &'static [&'static str], &'static [&'static str]);

fn seeded(specs: &[Spec]) -> (tempfile::TempDir, Store) {
    let d = tmp();
    let mut s = open_store(d.path());
    let base = report("roboto.ttf");
    let mut items = Vec::new();
    for (i, (fam, cont, gsub, gpos, color)) in specs.iter().enumerate() {
        let mut r = fake_report(&base, &format!("{fam}-{i}"), fam);
        r.container = *cont;
        for f in &mut r.faces {
            f.metadata.gsub_features = gsub.iter().map(|t| t.to_string()).collect();
            f.metadata.gpos_features = gpos.iter().map(|t| t.to_string()).collect();
            f.metadata.color_tables = color.iter().map(|t| t.to_string()).collect();
        }
        items.push(item(1, &format!("/lib/{fam}-{i}.ttf"), &r));
    }
    s.ingest(items, 10).unwrap();
    (d, s)
}

fn names(s: &Store, q: &FaceQuery) -> Vec<String> {
    let mut v: Vec<String> = s.query_faces(q).unwrap().items.into_iter().map(|r| r.family).collect();
    v.sort();
    v
}

fn lib() -> (tempfile::TempDir, Store) {
    seeded(&[
        ("Plain", Container::Sfnt, &["liga"], &["kern"], &[]),
        ("Swashy", Container::Sfnt, &["liga", "swsh", "ss01", "onum"], &["kern"], &[]),
        ("Emoji", Container::Sfnt, &[], &[], &["COLR", "SVG"]),
        ("Web", Container::Woff2, &["smcp", "liga"], &[], &[]),
        ("Coll", Container::Collection, &["lnum"], &["kern"], &[]),
    ])
}

#[test]
fn ot_features_all_and_any() {
    let (_d, s) = lib();
    let all = FaceQuery { ot_features: vec!["liga".into(), "ss01".into()], ..Default::default() };
    assert_eq!(names(&s, &all), vec!["Swashy"]);
    let any = FaceQuery { ot_features: vec!["smcp".into(), "swsh".into()], ot_any: true, ..Default::default() };
    assert_eq!(names(&s, &any), vec!["Swashy", "Web"]);
    // GPOS cũng tính; thẻ không có → rỗng
    assert_eq!(names(&s, &FaceQuery { ot_features: vec!["kern".into()], ..Default::default() }), vec!["Coll", "Plain", "Swashy"]);
    assert!(names(&s, &FaceQuery { ot_features: vec!["zzzz".into()], ..Default::default() }).is_empty());
    // Lining / Oldstyle figures = lnum / onum
    assert_eq!(names(&s, &FaceQuery { ot_features: vec!["onum".into()], ..Default::default() }), vec!["Swashy"]);
    assert_eq!(names(&s, &FaceQuery { ot_features: vec!["lnum".into()], ..Default::default() }), vec!["Coll"]);
}

#[test]
fn color_filter_tri_state() {
    let (_d, s) = lib();
    assert_eq!(names(&s, &FaceQuery { color: Some(true), ..Default::default() }), vec!["Emoji"]);
    assert_eq!(names(&s, &FaceQuery { color: Some(false), ..Default::default() }).len(), 4);
    assert_eq!(names(&s, &FaceQuery::default()).len(), 5);
}

#[test]
fn formats_filter_follows_container_and_outline() {
    let (_d, s) = lib();
    assert_eq!(names(&s, &FaceQuery { formats: vec!["woff2".into()], ..Default::default() }), vec!["Web"]);
    assert_eq!(names(&s, &FaceQuery { formats: vec!["TTC".into()], ..Default::default() }), vec!["Coll"], "không phân biệt hoa thường");
    assert_eq!(names(&s, &FaceQuery { formats: vec!["ttf".into(), "woff2".into()], ..Default::default() }).len(), 4);
    assert!(names(&s, &FaceQuery { formats: vec!["dfont".into()], ..Default::default() }).is_empty());
}

#[test]
fn style_count_filters_by_family_size() {
    let d = tmp();
    let mut s = open_store(d.path());
    let base = report("roboto.ttf");
    let mut items = Vec::new();
    for (fam, n) in [("Solo", 1), ("Trio", 3), ("Nine", 9)] {
        for i in 0..n {
            let mut r = fake_report(&base, &format!("{fam}{i}"), fam);
            for f in &mut r.faces {
                f.metadata.full_name = Some(format!("{fam} {i}"));
            }
            items.push(item(1, &format!("/lib/{fam}{i}.ttf"), &r));
        }
    }
    s.ingest(items, 10).unwrap();
    let q = |a, b| FaceQuery { style_count: Some([a, b]), ..Default::default() };
    assert_eq!(names(&s, &q(1, 1)), vec!["Solo"]);
    assert_eq!(names(&s, &q(2, 4)), vec!["Trio"; 3]);
    assert_eq!(names(&s, &q(9, 9999)).len(), 9);
    assert_eq!(names(&s, &q(4, 8)).len(), 0);
    assert_eq!(names(&s, &q(4, 2)), vec!["Trio"; 3], "khoảng ngược được chuẩn hoá");
}

#[test]
fn filter_facets_drop_their_own_filter_and_count_faces() {
    let (_d, s) = lib();
    let f = s.filter_facets(&FaceQuery::default(), None, 60).unwrap();
    let get = |t: &str| f.ot_features.iter().find(|(x, _)| x == t).map(|x| x.1);
    assert_eq!(get("liga"), Some(3));
    assert_eq!(get("kern"), Some(3));
    assert_eq!(get("swsh"), Some(1));
    assert_eq!(f.ot_features[0].1, 3, "phổ biến nhất trước");
    assert_eq!(f.color, [4, 1]);
    let w2 = f.formats.iter().find(|(x, _)| x == "woff2").map(|x| x.1);
    assert_eq!(w2, Some(1));
    // facet thẻ bỏ chính bộ lọc thẻ nhưng giữ bộ lọc khác
    let q = FaceQuery { ot_features: vec!["liga".into()], formats: vec!["ttf".into()], ..Default::default() };
    let f = s.filter_facets(&q, None, 60).unwrap();
    assert_eq!(f.ot_features.iter().find(|(x, _)| x == "liga").map(|x| x.1), Some(2), "chỉ ttf; liga không tự triệt tiêu");
    assert_eq!(f.formats.iter().find(|(x, _)| x == "woff2").map(|x| x.1), Some(1), "facet định dạng bỏ lọc định dạng, vẫn lọc liga");
    // giới hạn top
    assert_eq!(s.filter_facets(&FaceQuery::default(), None, 2).unwrap().ot_features.len(), 2);
}

#[test]
fn reanalysis_replaces_features_and_color() {
    let d = tmp();
    let mut s = open_store(d.path());
    let base = report("roboto.ttf");
    let mut r = fake_report(&base, "same", "Same");
    for f in &mut r.faces {
        f.metadata.gsub_features = vec!["liga".into(), "smcp".into()];
        f.metadata.color_tables = vec!["COLR".into()];
    }
    s.ingest(vec![item(1, "/lib/same.ttf", &r)], 10).unwrap();
    for f in &mut r.faces {
        f.metadata.gsub_features = vec!["liga".into()];
        f.metadata.color_tables = vec![];
    }
    s.ingest(vec![item(1, "/lib/same.ttf", &r)], 11).unwrap();
    assert!(names(&s, &FaceQuery { ot_features: vec!["smcp".into()], ..Default::default() }).is_empty());
    assert!(names(&s, &FaceQuery { color: Some(true), ..Default::default() }).is_empty());
    assert_eq!(names(&s, &FaceQuery { ot_features: vec!["liga".into()], ..Default::default() }), vec!["Same"]);
}
