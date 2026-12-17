//! Họ Google chưa tải đi qua đúng bộ lọc và facet của Library, chỉ bằng metadata danh mục; điều không biết thì đếm riêng.

use std::sync::Arc;

use app_lib::dto::family_cards::*;
use app_lib::dto::langs::{LangFilterDto, LangLevelDto, LangModeDto};
use app_lib::dto::library::*;
use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, family_cards as fc, gf};
use app_lib::state::{AppDirs, AppState};
use fontatlas_gfonts::catalog::{Axis, Catalog, Family, FileEntry, Style};

#[allow(clippy::too_many_arguments)]
fn family(name: &str, category: &str, license: &str, styles: &[(u32, bool)], wght: Option<(f64, f64)>, vietnamese: bool, ext: &str, n: u32) -> Family {
    let dir = format!("ofl/f{n}");
    let files: Vec<FileEntry> = (0..styles.len()).map(|i| FileEntry { path: format!("{dir}/F{i}.{ext}"), sha256: format!("{n:032x}{i:032x}"), size: 1000, version: None, blob_id: None }).collect();
    Family {
        family: name.into(),
        dir,
        category: category.into(),
        designers: vec![],
        license: license.into(),
        date_added: None,
        axes: wght.map(|(min, max)| vec![Axis { tag: "wght".into(), min, max }]).unwrap_or_default(),
        subsets: if vietnamese { vec!["latin".into(), "vietnamese".into()] } else { vec!["latin".into()] },
        vietnamese,
        styles: styles.iter().enumerate().map(|(i, &(weight, italic))| Style { style: if italic { "italic".into() } else { "normal".into() }, weight, post_script_name: format!("P{n}-{i}"), full_name: format!("{name} {i}"), file: files[i].path.clone() }).collect(),
        files,
        license_file: None,
    }
}

fn state() -> (tempfile::TempDir, Arc<AppState>) {
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let families = vec![
        family("Alpha", "SANS_SERIF", "OFL", &[(400, false), (700, true)], None, true, "ttf", 1),
        family("Beta", "SERIF", "APACHE2", &[(300, false)], Some((300.0, 800.0)), false, "ttf", 2),
        family("Gamma", "HANDWRITING", "UFL", &[(400, false)], None, false, "otf", 3),
        family("Delta", "MONOSPACE", "OFL", &[(400, false)], None, false, "ttf", 4),
        family("Epsilon", "DISPLAY", "OFL", &[(900, false)], None, false, "ttf", 5),
    ];
    gf::set_catalog_for_test(&st, Catalog { schema_version: 1, repo_commit: "0".repeat(40), families });
    (d, st)
}

fn google(measured: Option<FaceQueryDto>) -> FamilyQueryDto {
    FamilyQueryDto { sources: vec![FamilySourceDto::Google], measured, ..Default::default() }
}

/// (tên các họ khớp, số họ bị loại vì không biết)
fn run(st: &AppState, m: FaceQueryDto) -> (Vec<String>, u32) {
    let r = fc::query_families(st, &google(Some(m))).unwrap();
    (r.items.into_iter().map(|c| c.family).collect(), r.excluded_unmeasured)
}

fn q() -> FaceQueryDto {
    FaceQueryDto::default()
}

#[test]
fn google_category_gives_the_class_until_the_font_is_measured() {
    let (_d, st) = state();
    let r = fc::query_families(&st, &google(None)).unwrap();
    let got: Vec<_> = r.items.iter().map(|c| (c.family.as_str(), c.class.as_deref(), c.measured)).collect();
    assert_eq!(got, [("Alpha", Some("sans"), false), ("Beta", Some("serif"), false), ("Delta", Some("mono"), false), ("Epsilon", Some("display"), false), ("Gamma", Some("handwriting"), false)]);
}

#[test]
fn library_filters_work_on_catalogue_metadata() {
    let (_d, st) = state();
    let yes = |names: &[&str]| (names.iter().map(|s| s.to_string()).collect::<Vec<_>>(), 0u32);
    assert_eq!(run(&st, FaceQueryDto { classes: vec!["sans".into(), "mono".into()], ..q() }), yes(&["Alpha", "Delta"]));
    assert_eq!(run(&st, FaceQueryDto { variable: Some(true), ..q() }), yes(&["Beta"]));
    assert_eq!(run(&st, FaceQueryDto { italic: Some(true), ..q() }), yes(&["Alpha"]));
    assert_eq!(run(&st, FaceQueryDto { weight_class: Some([650, 750]), ..q() }), yes(&["Alpha", "Beta"]));
    assert_eq!(run(&st, FaceQueryDto { weight_class: Some([650, 750]), var_axis_match: VarAxisMatchDto { wght: false, wdth: false }, ..q() }), yes(&["Alpha"]));
    assert_eq!(run(&st, FaceQueryDto { license: vec!["apache".into()], ..q() }), yes(&["Beta"]));
    assert_eq!(run(&st, FaceQueryDto { license: vec!["other".into()], ..q() }), yes(&["Gamma"]));
    assert_eq!(run(&st, FaceQueryDto { formats: vec!["otf".into()], ..q() }), yes(&["Gamma"]));
    assert_eq!(run(&st, FaceQueryDto { style_count: Some([2, 4]), ..q() }), yes(&["Alpha"]));
    // không thuộc nguồn / Font List / Gần đây nào vì chưa có file: không khớp, và không tính là "chưa đo"
    assert_eq!(run(&st, FaceQueryDto { source_ids: vec![1], ..q() }), yes(&[]));
    assert_eq!(run(&st, FaceQueryDto { collection_id: Some(1), ..q() }), yes(&[]));
    assert_eq!(run(&st, FaceQueryDto { face_keys: Some(vec![]), ..q() }), yes(&[]));
}

#[test]
fn what_the_catalogue_cannot_say_is_excluded_and_counted() {
    let (_d, st) = state();
    let vie = LangFilterDto { code: "vie".into(), level: LangLevelDto::Full };
    let fra = LangFilterDto { code: "fra".into(), level: LangLevelDto::Full };
    let alpha = vec!["Alpha".to_string()];
    assert_eq!(run(&st, FaceQueryDto { vi: Some(ViFilterDto::Full), ..q() }), (alpha.clone(), 4));
    assert_eq!(run(&st, FaceQueryDto { langs: vec![vie.clone()], ..q() }), (alpha.clone(), 4));
    assert_eq!(run(&st, FaceQueryDto { langs: vec![vie.clone(), fra.clone()], ..q() }), (vec![], 5));
    assert_eq!(run(&st, FaceQueryDto { langs: vec![fra, vie], lang_mode: LangModeDto::Any, ..q() }), (alpha, 4));
    for m in [
        FaceQueryDto { subclasses: vec!["didone".into()], ..q() },
        FaceQueryDto { traits: vec!["stencil".into()], ..q() },
        FaceQueryDto { anatomy: vec![AnatomyFilterDto { trait_id: "zero_style".into(), codes: vec!["plain".into()] }], ..q() },
        FaceQueryDto { ot_features: vec!["smcp".into()], ..q() },
        FaceQueryDto { color: Some(true), ..q() },
        FaceQueryDto { width_class: Some([1, 3]), ..q() },
        FaceQueryDto { confident_only: true, ..q() },
        // trục ĐO (không phải trục fvar)
        FaceQueryDto { raw_axis_ranges: vec![RawAxisRangeDto { axis: fontatlas_index::AxisId::ALL[0].key().into(), range: [0.0, 1.0] }], ..q() },
    ] {
        assert_eq!(run(&st, m.clone()), (vec![], 5), "{m:?}");
    }
    // họ đã chắc chắn không khớp vì lý do khác thì không tính vào số "chưa biết"
    assert_eq!(run(&st, FaceQueryDto { classes: vec!["sans".into()], subclasses: vec!["geometric".into()], ..q() }), (vec![], 1));
}

#[test]
fn family_marks_filter_catalogue_families() {
    let (_d, st) = state();
    let key = FamilyKeyDto { source: FamilySourceDto::Google, family: "Delta".into() };
    let tag = app_lib::services::library::create_tag(&st, "poster").unwrap();
    fc::set_family_favorite(&st, &key, true).unwrap();
    fc::tag_families(&st, tag.id, std::slice::from_ref(&key), true).unwrap();
    assert_eq!(run(&st, FaceQueryDto { favorites_only: true, ..q() }), (vec!["Delta".to_string()], 0));
    assert_eq!(run(&st, FaceQueryDto { tag_ids: vec![tag.id], ..q() }), (vec!["Delta".to_string()], 0));
}

fn facet(f: &FamilyFacetsDto, id: &str) -> (Vec<(String, u32)>, u32) {
    let x = f.facets.iter().find(|x| x.id == id).unwrap_or_else(|| panic!("thiếu facet {id}"));
    let mut v: Vec<_> = x.values.iter().map(|v| (v.value.clone(), v.count)).collect();
    v.sort();
    (v, x.unmeasured)
}

fn pairs(v: &[(&str, u32)]) -> Vec<(String, u32)> {
    v.iter().map(|(a, b)| (a.to_string(), *b)).collect()
}

#[test]
fn facets_count_catalogue_families_and_ignore_their_own_filter() {
    let (_d, st) = state();
    let f = fc::facets_families(&st, &google(None)).unwrap();
    assert_eq!(facet(&f, "class"), (pairs(&[("display", 1), ("handwriting", 1), ("mono", 1), ("sans", 1), ("serif", 1)]), 0));
    assert_eq!(facet(&f, "format"), (pairs(&[("otf", 1), ("ttf", 4)]), 0));
    assert_eq!(facet(&f, "italic"), (pairs(&[("false", 5), ("true", 1)]), 0));
    assert_eq!(facet(&f, "variable"), (pairs(&[("false", 4), ("true", 1)]), 0));
    assert_eq!(facet(&f, "weight"), (pairs(&[("300", 1), ("400", 4), ("500", 1), ("600", 1), ("700", 2), ("800", 1), ("900", 1)]), 0));
    assert_eq!(facet(&f, "lang"), (pairs(&[("vie", 1)]), 4));

    // đang lọc sans: facet class vẫn cho thấy mọi class, các facet khác theo bộ lọc
    let f = fc::facets_families(&st, &google(Some(FaceQueryDto { classes: vec!["sans".into()], ..q() }))).unwrap();
    assert_eq!(f.total, 1);
    assert_eq!(facet(&f, "class").0.len(), 5);
    assert_eq!(facet(&f, "format").0, pairs(&[("ttf", 1)]));
    // lọc sans + variable: facet class chỉ bỏ bộ lọc class
    let f = fc::facets_families(&st, &google(Some(FaceQueryDto { classes: vec!["sans".into()], variable: Some(true), ..q() }))).unwrap();
    assert_eq!(facet(&f, "class").0, pairs(&[("serif", 1)]));
    assert_eq!(facet(&f, "variable").0, pairs(&[("false", 1)]));
    // lọc otf: facet format vẫn đếm ttf
    let f = fc::facets_families(&st, &google(Some(FaceQueryDto { formats: vec!["otf".into()], ..q() }))).unwrap();
    assert_eq!((f.total, facet(&f, "format").0), (1, pairs(&[("otf", 1), ("ttf", 4)])));
}

#[test]
fn text_search_ignores_vietnamese_marks_in_names_and_designers() {
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let mut dep = family("Đẹp Chữ", "SERIF", "OFL", &[(400, false)], None, true, "ttf", 1);
    dep.designers = vec!["Nguyễn Văn Á".into()];
    let plain = family("Alpha Sans", "SANS_SERIF", "OFL", &[(400, false)], None, false, "ttf", 2);
    gf::set_catalog_for_test(&st, Catalog { schema_version: 1, repo_commit: "0".repeat(40), families: vec![dep, plain] });
    let names = |text: &str| -> Vec<String> {
        let q = FamilyQueryDto { text: Some(text.into()), ..Default::default() };
        fc::query_families(&st, &q).unwrap().items.into_iter().map(|c| c.family).collect()
    };
    for text in ["dep", "DEP CHU", "depchu", "đẹp", "nguyen van a", "Nguyễn"] {
        assert_eq!(names(text), ["Đẹp Chữ"], "{text}");
    }
    assert_eq!(names("alphasans"), ["Alpha Sans"]);
    assert_eq!(names("zzz"), Vec::<String>::new());
    assert_eq!(names("  ").len(), 2);
}
