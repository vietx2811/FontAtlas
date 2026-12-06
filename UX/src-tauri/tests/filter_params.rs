//! Bộ lọc nhóm kiểu RightFont (0.8.0): thẻ OpenType, font màu, định dạng, số kiểu — qua service thật trên fixture.
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use app_lib::dto::family_cards::*;
use app_lib::dto::langs::LangModeDto;
use app_lib::dto::library::*;
use app_lib::index_bundle::wait_rebuilt;
use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, family_cards, library, sources};
use app_lib::state::{AppDirs, AppState};

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name)
}

const FILES: [&str; 6] = ["roboto.ttf", "bebas_neue.ttf", "open_sans.ttf", "open_sans.woff", "open_sans.woff2", "libre_baskerville.ttf"];

fn state(root: &Path) -> Arc<AppState> {
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = root.join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    for f in FILES {
        std::fs::copy(fixture(f), dir.join(f)).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));
    st
}

fn count(st: &Arc<AppState>, q: &FaceQueryDto) -> u64 {
    let mut q = q.clone();
    q.limit = 1;
    library::query_faces(st, &q).unwrap().total
}

#[test]
fn facets_match_what_each_filter_returns() {
    let td = tempfile::tempdir().unwrap();
    let st = state(td.path());
    let all = count(&st, &FaceQueryDto::default());
    assert_eq!(all, FILES.len() as u64);
    let f = library::filter_facets(&st, &FaceQueryDto::default()).unwrap();
    assert!(!f.ot_features.is_empty(), "fixture có GSUB/GPOS");
    for v in f.ot_features.iter().take(5) {
        let q = FaceQueryDto { ot_features: vec![v.value.clone()], ..Default::default() };
        assert_eq!(count(&st, &q), v.count as u64, "thẻ {}", v.value);
    }
    assert_eq!(f.color_yes, 0);
    assert_eq!(f.color_no as u64, all);
    assert_eq!(count(&st, &FaceQueryDto { color: Some(false), ..Default::default() }), all);
    assert_eq!(count(&st, &FaceQueryDto { color: Some(true), ..Default::default() }), 0);
}

#[test]
fn formats_split_ttf_woff_woff2() {
    let td = tempfile::tempdir().unwrap();
    let st = state(td.path());
    let by = |f: &str| count(&st, &FaceQueryDto { formats: vec![f.into()], ..Default::default() });
    assert_eq!(by("woff"), 1);
    assert_eq!(by("woff2"), 1);
    assert_eq!(by("ttf"), 4);
    assert_eq!(count(&st, &FaceQueryDto { formats: vec!["woff".into(), "woff2".into()], ..Default::default() }), 2);
    let f = library::filter_facets(&st, &FaceQueryDto::default()).unwrap();
    let n = |v: &str| f.formats.iter().find(|x| x.value == v).map(|x| x.count);
    assert_eq!((n("ttf"), n("woff"), n("woff2")), (Some(4), Some(1), Some(1)));
}

#[test]
fn ot_mode_all_is_narrower_than_any() {
    let td = tempfile::tempdir().unwrap();
    let st = state(td.path());
    let f = library::filter_facets(&st, &FaceQueryDto::default()).unwrap();
    let tags: Vec<String> = f.ot_features.iter().take(3).map(|v| v.value.clone()).collect();
    let all = FaceQueryDto { ot_features: tags.clone(), ..Default::default() };
    let any = FaceQueryDto { ot_features: tags, ot_mode: LangModeDto::Any, ..Default::default() };
    assert!(count(&st, &all) <= count(&st, &any));
    assert!(count(&st, &any) >= f.ot_features[0].count as u64);
}

#[test]
fn style_count_filters_faces_and_families() {
    let td = tempfile::tempdir().unwrap();
    let st = state(td.path());
    // Open Sans có 3 file cùng family (ttf, woff, woff2) → họ 3 kiểu; các họ còn lại 1 kiểu.
    let three = FaceQueryDto { style_count: Some([2, 4]), ..Default::default() };
    assert_eq!(count(&st, &three), 3);
    assert_eq!(count(&st, &FaceQueryDto { style_count: Some([1, 1]), ..Default::default() }), 3);
    family_cards::invalidate();
    let fam = |r: [u32; 2]| {
        let q = FamilyQueryDto { style_count: Some(r), ..Default::default() };
        let page = family_cards::query_families(&st, &q).unwrap();
        (page.total, page.items.iter().map(|c| c.style_count).collect::<Vec<_>>())
    };
    let (n, counts) = fam([2, 4]);
    assert_eq!(n, 1);
    assert_eq!(counts, vec![3]);
    assert_eq!(fam([1, 1]).0, 3);
    assert_eq!(fam([5, 99]).0, 0);
    let facets = family_cards::facets_families(&st, &FamilyQueryDto::default()).unwrap();
    let sc = facets.facets.iter().find(|f| f.id == "styleCount").expect("facet styleCount");
    assert_eq!(sc.values.iter().map(|v| v.count).sum::<u32>(), 4, "4 họ");
    // measured.style_count (qua FamilyQueryDto.measured) cũng lọc được
    let mq = FamilyQueryDto { measured: Some(FaceQueryDto { style_count: Some([2, 4]), ..Default::default() }), ..Default::default() };
    assert_eq!(family_cards::query_families(&st, &mq).unwrap().total, 1);
}
