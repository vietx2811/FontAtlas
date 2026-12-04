//! Similar 3 tầng (PLAN2): đại diện Regular, tầng sau chỉ xếp lại trong top-K, chế độ.
mod common;
use common::*;
use fontatlas_index::{
    AxisId, FaceProfile, GroupWeights, Q, SimilarMode, SimilarOptions, Tier, TierParams,
    regularity, tiered_score,
};

/// Face có bộ trục dáng (width, x-height, contrast) cho trước, trong họ `family`.
fn face(family: &str, style: &str, wc: u16, width: f32, xh: f32, contrast: f32) -> FaceProfile {
    let mut p = synth_full(family, style, 0.15);
    p.weight_class = Some(wc);
    set_value(&mut p, AxisId::Width, width);
    set_value(&mut p, AxisId::XHeightEm, xh);
    set_value(&mut p, AxisId::Contrast, contrast);
    p
}

fn storeys(mut p: FaceProfile, a: f32) -> FaceProfile {
    p.a_storeys.value = Some(a);
    p.a_storeys.q = Q::Measured;
    p
}

fn names(v: &[fontatlas_index::FamilyGroup]) -> Vec<String> {
    v.iter().map(|g| g.family.clone()).collect()
}

#[test]
fn tiers_cover_all_axes_and_slant_is_not_shape() {
    for a in AxisId::ALL {
        let _ = a.tier();
    }
    assert_eq!(AxisId::SlantDeg.tier(), Tier::Finish);
    assert_eq!(AxisId::SerifFoot.tier(), Tier::Finish);
    assert_eq!(AxisId::Aperture.tier(), Tier::Feature);
    assert_eq!(AxisId::Contrast.tier(), Tier::Shape);
}

#[test]
fn regular_beats_bold_and_italic_as_representative() {
    let reg = regularity(Some(400), None, false, "Regular");
    let bold = regularity(Some(700), None, false, "Bold");
    let ital = regularity(Some(400), None, true, "Italic");
    let vf = regularity(Some(100), Some((100.0, 900.0)), false, "Thin");
    assert!(reg < bold && reg < ital && vf < bold);
    assert!(bold < ital, "đứng đậm vẫn trước nghiêng");
}

#[test]
fn query_bold_is_compared_through_its_regular() {
    // A Regular giống B Regular; A Bold (đang chọn) lại giống C.
    let ix = index_of(vec![
        face("A", "Regular", 400, 0.8, 0.45, 1.5),
        face("A", "Bold", 700, 1.2, 0.55, 6.0),
        face("B", "Regular", 400, 0.81, 0.45, 1.5),
        face("C", "Regular", 400, 1.2, 0.55, 6.0),
    ]);
    let all = |_: &FaceProfile| true;
    let tiered = ix
        .similar_families_tiered(&key_of("A", "Bold"), SimilarMode::Overall, &all, 0, 10)
        .unwrap();
    assert_eq!(names(&tiered), vec!["B", "C"]);
    // Bản hiện tại so đúng face đang chọn → C lên đầu (đây là khác biệt PLAN2 muốn).
    let o = SimilarOptions {
        weights: GroupWeights::default(),
        embed_weight: None,
        k: 10,
    };
    let old = ix
        .similar_families(&key_of("A", "Bold"), &o, &all, 0, 10)
        .unwrap();
    assert_eq!(old[0].family, "C");
}

#[test]
fn candidate_family_is_represented_by_its_regular() {
    // Họ B có Bold rất giống query, nhưng Regular khác; họ C Regular hơi giống. Tầng 1 so Regular↔Regular.
    let ix = index_of(vec![
        face("A", "Regular", 400, 0.8, 0.45, 1.5),
        face("B", "Regular", 400, 1.25, 0.58, 7.0),
        face("B", "Bold", 700, 0.8, 0.45, 1.5),
        face("C", "Regular", 400, 0.9, 0.47, 2.0),
    ]);
    let r = ix
        .similar_families_tiered(
            &key_of("A", "Regular"),
            SimilarMode::Overall,
            &|_| true,
            0,
            10,
        )
        .unwrap();
    assert_eq!(names(&r), vec!["C", "B"]);
    assert_eq!(r[1].representative.key, key_of("B", "Regular"));
    assert_eq!(r[1].count, 2);
}

#[test]
fn feature_tier_breaks_ties_inside_top_k() {
    let ix = index_of(vec![
        storeys(face("A", "Regular", 400, 0.8, 0.45, 1.5), 2.0),
        storeys(face("B", "Regular", 400, 0.8, 0.45, 1.5), 1.0),
        storeys(face("C", "Regular", 400, 0.8, 0.45, 1.5), 2.0),
    ]);
    let r = ix
        .similar_families_tiered(
            &key_of("A", "Regular"),
            SimilarMode::Overall,
            &|_| true,
            0,
            10,
        )
        .unwrap();
    assert_eq!(names(&r), vec!["C", "B"]);
}

#[test]
fn details_cannot_pull_a_family_from_outside_top_k() {
    // B: dáng gần nhưng a khác tầng; D: dáng xa, a giống. top_k = 1 → D không được xếp lại lên trên B.
    let ix = index_of(vec![
        storeys(face("A", "Regular", 400, 0.8, 0.45, 1.5), 2.0),
        storeys(face("B", "Regular", 400, 0.82, 0.45, 1.5), 1.0),
        storeys(face("D", "Regular", 400, 1.25, 0.58, 7.0), 2.0),
    ]);
    let p = TierParams {
        top_k: 1,
        feature: 10.0,
        finish: 10.0,
        ..SimilarMode::Details.params()
    };
    let r = ix
        .similar_families_tiered_with(&key_of("A", "Regular"), &p, &|_| true, 0, 10)
        .unwrap();
    assert_eq!(names(&r), vec!["B", "D"]);
}

#[test]
fn own_family_excluded_and_pages_are_consistent() {
    let ix = index_of(vec![
        face("A", "Regular", 400, 0.8, 0.45, 1.5),
        face("A", "Bold", 700, 0.8, 0.45, 2.0),
        face("B", "Regular", 400, 0.82, 0.45, 1.5),
        face("C", "Regular", 400, 0.9, 0.47, 2.0),
        face("D", "Regular", 400, 1.0, 0.5, 3.0),
    ]);
    let q = key_of("A", "Regular");
    let all = ix
        .similar_families_tiered(&q, SimilarMode::Overall, &|_| true, 0, 10)
        .unwrap();
    assert!(all.iter().all(|g| g.family != "A"));
    let p1 = ix
        .similar_families_tiered(&q, SimilarMode::Overall, &|_| true, 0, 2)
        .unwrap();
    let p2 = ix
        .similar_families_tiered(&q, SimilarMode::Overall, &|_| true, 2, 2)
        .unwrap();
    let joined: Vec<String> = names(&p1).into_iter().chain(names(&p2)).collect();
    assert_eq!(joined, names(&all));
}

#[test]
fn modes_have_ids_labels_and_sane_params() {
    for m in SimilarMode::ALL {
        let p = m.params();
        assert!(p.top_k >= 10);
        assert!(p.feature >= 0.0 && p.finish >= 0.0);
        assert!(p.finish <= p.feature || m == SimilarMode::Details);
        assert!(!m.label_vi().is_empty() && !m.label_en().is_empty() && !m.id().is_empty());
    }
    assert_eq!(SimilarMode::Overall.label_en(), "Overall look");
    let p = SimilarMode::Overall.params();
    assert!((tiered_score(1.0, 1.0, 1.0, &p) - 1.5).abs() < 1e-6);
}

#[test]
fn tier_parts_reports_each_tier() {
    let ix = index_of(vec![
        storeys(face("A", "Regular", 400, 0.8, 0.45, 1.5), 2.0),
        storeys(face("B", "Regular", 400, 0.8, 0.45, 1.5), 1.0),
    ]);
    let t = ix
        .tier_parts(
            &key_of("A", "Regular"),
            &key_of("B", "Regular"),
            SimilarMode::Overall,
        )
        .unwrap();
    assert!(t.shape.unwrap() < 1e-4);
    assert!(t.feature.unwrap() > 0.1, "a khác tầng → d₂ > 0");
    assert!(t.finish.unwrap() < 1e-4);
}
