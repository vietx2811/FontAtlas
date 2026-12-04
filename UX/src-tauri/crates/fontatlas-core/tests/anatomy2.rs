//! Giải phẫu đợt 1 (SPEC anatomy2): lát đầu.
mod common;
use common::*;
use fontatlas_core::FontFile;
use fontatlas_core::anatomy2::{TraitValue, measure_traits};

fn traits(file: &str) -> Vec<TraitValue> {
    let f = FontFile::open(&fixture(file)).unwrap();
    let faces = f.faces().unwrap();
    measure_traits(faces[0].font())
}
fn get<'a>(t: &'a [TraitValue], id: &str) -> &'a TraitValue {
    t.iter().find(|x| x.id == id).unwrap_or_else(|| panic!("thiếu {id}"))
}

#[test]
fn zero_style_and_four_top_are_read_from_topology() {
    assert_eq!(get(&traits("roboto.ttf"), "zero_style").code, Some("plain"));
    assert_eq!(get(&traits("source_code_pro.ttf"), "zero_style").code, Some("dotted"));
    assert_eq!(get(&traits("roboto.ttf"), "four_top").code, Some("closed"));
    // VF có contour chồng không được làm sai phép đếm vùng kín
    assert_eq!(get(&traits("roboto_vf.ttf"), "zero_style").code, Some("plain"));
}

#[test]
fn numeric_proportions_are_plausible_on_real_fonts() {
    for file in ["roboto.ttf", "open_sans.ttf", "libre_baskerville.ttf"] {
        let t = traits(file);
        let e = get(&t, "e_crossbar_h_xh").num.unwrap();
        assert!((0.4..0.75).contains(&e), "{file} e {e}");
        let a = get(&t, "ascender_cap_ratio").num.unwrap();
        assert!((0.98..1.2).contains(&a), "{file} asc {a}");
        assert_eq!(get(&t, "figures_default").code, Some("lining"), "{file}");
    }
}

#[test]
fn missing_glyphs_give_no_value_and_never_panic() {
    let f = FontFile::open(&fixture("roboto.ttf")).unwrap();
    let faces = f.faces().unwrap();
    let t = fontatlas_core::anatomy2::measure_traits_filtered(faces[0].font(), Some(|c: char| !c.is_ascii_digit()));
    for id in ["zero_style", "four_top", "figures_default"] {
        let x = get(&t, id);
        assert!(x.code.is_none() && x.reason == Some("no_glyph"), "{id}: {x:?}");
    }
}

#[test]
fn cap_crossbars_overshoot_and_cap_i_bars_match_real_fonts() {
    for file in ["roboto.ttf", "open_sans.ttf"] {
        let t = traits(file);
        let a = get(&t, "a_cap_crossbar_h_cap").num.unwrap();
        let h = get(&t, "h_cap_crossbar_h_cap").num.unwrap();
        let o = get(&t, "o_overshoot_xh").num.unwrap();
        assert!((0.2..0.45).contains(&a), "{file} A {a}");
        assert!((0.42..0.62).contains(&h), "{file} H {h}");
        assert!((0.0..0.06).contains(&o), "{file} overshoot {o}");
        assert_eq!(get(&t, "cap_i_bars").code, Some("no"), "{file}");
    }
    for file in ["libre_baskerville.ttf", "source_code_pro.ttf"] {
        assert_eq!(get(&traits(file), "cap_i_bars").code, Some("yes"), "{file}");
    }
}

#[test]
fn vietnamese_mark_traits_are_measured_or_say_no_glyph() {
    let t = traits("roboto.ttf");
    let h = get(&t, "vi_mark_h_cap").num.unwrap();
    assert!((0.2..0.7).contains(&h), "{h}");
    assert!(get(&t, "vi_mark_over_asc_xh").num.is_some());
    assert!(matches!(get(&t, "vi_mark_collision").code, Some("none" | "over_ascender" | "clipped")));
    let f = FontFile::open(&fixture("roboto.ttf")).unwrap();
    let faces = f.faces().unwrap();
    let t = fontatlas_core::anatomy2::measure_traits_filtered(faces[0].font(), Some(|c: char| c.is_ascii()));
    for id in ["vi_mark_h_cap", "vi_mark_over_asc_xh", "vi_mark_collision"] {
        assert_eq!(get(&t, id).reason, Some("no_glyph"), "{id}");
    }
}

#[test]
fn figure_one_seven_and_m_legs_match_real_fonts() {
    for file in ["roboto.ttf", "open_sans.ttf"] {
        let t = traits(file);
        assert_eq!(get(&t, "seven_bar").code, Some("no"), "{file}");
        assert_eq!(get(&t, "m_legs").code, Some("vertical"), "{file}");
    }
    assert_eq!(get(&traits("roboto.ttf"), "one_flag").code, Some("flag"));
    assert_eq!(get(&traits("libre_baskerville.ttf"), "one_flag").code, Some("flag_foot"));
    for file in ["roboto.ttf", "open_sans.ttf", "libre_baskerville.ttf"] {
        let d = get(&traits(file), "dot_shape").clone();
        assert!(d.code.is_some() || d.reason == Some("low_confidence"), "{file}: {d:?}");
        println!("{file} dot {:?} {:?}", d.code, d.num);
    }
}
