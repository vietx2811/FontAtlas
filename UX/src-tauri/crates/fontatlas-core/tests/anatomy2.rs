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
