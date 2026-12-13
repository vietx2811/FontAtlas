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

#[test]
fn apexes_and_vietnamese_hat_on_real_fonts() {
    for file in ["roboto.ttf", "open_sans.ttf"] {
        let t = traits(file);
        for id in ["apex_a", "apex_v", "apex_m", "apex_w"] {
            let x = get(&t, id);
            assert!(x.code.is_some() || x.reason == Some("low_confidence"), "{file} {x:?}");
            println!("{file} {id} {:?} {:?}", x.code, x.num);
        }
        assert_eq!(get(&t, "apex_a").code, Some("flat"), "{file}");
        let h = get(&t, "vi_hat_h_w_ratio").num.unwrap();
        assert!((0.2..0.9).contains(&h), "{file} hat {h}");
    }
}

#[test]
fn apex_shape_and_overshoot_are_separate_traits() {
    for file in ["roboto.ttf", "open_sans.ttf", "libre_baskerville.ttf", "roboto_vf.ttf"] {
        let t = traits(file);
        for l in ["a", "m", "v", "w"] {
            let shape = get(&t, &format!("apex_{l}"));
            let id = format!("apex_{l}_overshoot_cap");
            let over = get(&t, &id);
            // hình đỉnh không bao giờ trả "overshoot" nữa; chỉ pointed|flat hoặc low_confidence
            assert!(matches!(shape.code, Some("pointed" | "flat")) || shape.reason == Some("low_confidence"), "{file} {shape:?}");
            let x = over.num.unwrap_or_else(|| panic!("{file} {id} {over:?}"));
            assert!(over.code.is_none() && (-0.02..0.06).contains(&x), "{file} {id} {x}");
            println!("{file} apex_{l} {:?} ratio {:?} overshoot {x:.4}", shape.code, shape.num);
        }
    }
}

#[test]
fn overshoot_is_measured_separately_and_never_becomes_a_shape_code() {
    // Libre Baskerville: đáy V/W nhô ~1,3% cap; hình đỉnh chỉ do hình dạng quyết định (trước đây mã "overshoot" che mất)
    let t = traits("libre_baskerville.ttf");
    for id in ["apex_v", "apex_w"] {
        let s = get(&t, id);
        assert!(matches!(s.code, Some("pointed" | "round" | "flat")) || s.reason == Some("low_confidence"), "{id}: {s:?}");
    }
    let o = get(&t, "apex_v_overshoot_cap").num.unwrap();
    assert!((0.01..0.02).contains(&o), "{o}");
    // đỉnh phẳng của Roboto đúng cap: số bằng 0, không âm không (-0)
    let r = get(&traits("roboto.ttf"), "apex_v_overshoot_cap").num.unwrap();
    assert!(r.is_sign_positive() && r.abs() < 0.001, "{r}");
}

#[test]
fn display_and_script_faces_are_not_applicable_except_gsub_traits() {
    use fontatlas_core::anatomy2::{measure_traits_for, shape_applicable};
    use fontatlas_core::classify::Class;
    assert!(!shape_applicable(Class::Script) && !shape_applicable(Class::Display) && !shape_applicable(Class::Handwriting));
    assert!(shape_applicable(Class::Sans) && shape_applicable(Class::Uncertain));
    let f = FontFile::open(&fixture("roboto.ttf")).unwrap();
    let faces = f.faces().unwrap();
    let t = measure_traits_for(faces[0].font(), Class::Script);
    assert!(get(&t, "figures_optional").code.is_some());
    for x in t.iter().filter(|x| x.id != "figures_optional" && !x.id.starts_with("shape_")) {
        assert!(x.code.is_none() && x.num.is_none() && x.reason == Some("not_applicable"), "{x:?}");
    }
    assert_eq!(t.len(), measure_traits_for(faces[0].font(), Class::Sans).len());
}

#[test]
fn a_and_g_storeys_are_read_from_real_lowercase_only() {
    use fontatlas_core::anatomy2::{SHIPPED, measure_traits_for};
    use fontatlas_core::classify::Class;
    let of = |file: &str, class: Class, id: &str| {
        let f = fontatlas_core::FontFile::open(&std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures").join(file)).unwrap();
        let faces = f.faces().unwrap();
        let t = measure_traits_for(faces[0].font(), class).into_iter().find(|t| t.id == id).expect(id);
        (t.code, t.reason)
    };
    assert_eq!(of("roboto.ttf", Class::Sans, "a_storey"), (Some("double"), None));
    assert_eq!(of("roboto.ttf", Class::Sans, "g_storey"), (Some("single"), None));
    assert_eq!(of("libre_baskerville.ttf", Class::Serif, "g_storey"), (Some("double"), None));
    assert_eq!(of("libre_baskerville_italic_vf.ttf", Class::Serif, "a_storey"), (Some("single"), None));
    // font chỉ có chữ hoa: chữ "thường" không phải chữ thường, không được gán 1 hay 2 tầng
    for id in ["a_storey", "g_storey"] {
        assert_eq!(of("bebas_neue.ttf", Class::Sans, id), (None, Some("not_applicable")), "{id}");
        assert_eq!(of("dancing_script_vf.ttf", Class::Script, id), (None, Some("not_applicable")), "{id}");
    }
    // qua tập kín (2026-12-08): được làm facet/lọc/MCP; a một tầng còn Beta (nhóm ngẫu nhiên chỉ 6 mẫu)
    for id in ["a_storey", "g_storey"] {
        let codes = SHIPPED.iter().find(|(t, _)| *t == id).expect(id).1;
        assert_eq!(codes, ["single", "double"], "{id}");
        for c in codes {
            assert_eq!(fontatlas_core::anatomy2::is_beta(id, c), (id, *c) == ("a_storey", "single"), "{id}/{c}");
        }
    }
}

#[test]
fn q_r_y_tails_are_read_from_real_fonts() {
    use fontatlas_core::anatomy2::{SHIPPED, measure_traits_for};
    use fontatlas_core::classify::Class;
    let of = |file: &str, id: &str| {
        let f = FontFile::open(&fixture(file)).unwrap();
        let faces = f.faces().unwrap();
        // ép Class::Sans để thử bộ dò cả trên font mẫu thuộc loại display
        let t = measure_traits_for(faces[0].font(), Class::Sans).into_iter().find(|t| t.id == id).expect(id);
        (t.code, t.reason)
    };
    for (file, id, code) in [
        ("open_sans.ttf", "q_tail", "outside"),
        ("roboto_vf.ttf", "q_tail", "outside"),
        ("libre_baskerville.ttf", "q_tail", "outside"),
        ("chonburi.ttf", "q_tail", "detached"),
        ("open_sans.ttf", "r_leg", "straight"),
        ("roboto.ttf", "r_leg", "straight"),
        ("public_sans_vf.ttf", "r_leg", "straight"),
        ("playfair_display.ttf", "r_leg", "curved"),
        ("chonburi.ttf", "r_leg", "curved"),
        ("bebas_neue.ttf", "r_leg", "vertical"),
        ("open_sans.ttf", "y_tail", "curved"),
        ("roboto.ttf", "y_tail", "curved"),
        ("playfair_display.ttf", "y_tail", "curved"),
        ("dm_serif_display.ttf", "y_tail", "curved"),
    ] {
        assert_eq!(of(file, id), (Some(code), None), "{file} {id}");
    }
    // y vẽ như chữ hoa: không có đuôi để chấm
    assert_eq!(of("bebas_neue.ttf", "y_tail"), (None, Some("not_applicable")));
    // tập kín 2026-12-09: chỉ q_tail đạt (facet/lọc/MCP), recall từng mã còn dưới 90% nên Beta; r_leg, y_tail giữ nội bộ
    let codes = SHIPPED.iter().find(|(t, _)| *t == "q_tail").expect("q_tail").1;
    assert_eq!(codes, ["outside", "crossing", "detached"]);
    for c in codes {
        assert!(fontatlas_core::anatomy2::is_beta("q_tail", c), "{c}");
    }
    for id in ["r_leg", "y_tail"] {
        assert!(!SHIPPED.iter().any(|(t, _)| *t == id), "{id}");
    }
    // đặc trưng mới ship → face đo ở anatomy2-2 phải đo lại
    assert_eq!(fontatlas_core::anatomy2::TRAITS_VERSION, "anatomy2-4");
}

#[test]
fn shape_axes_are_measured_as_raw_numbers_on_real_fonts() {
    for file in ["roboto.ttf", "open_sans.ttf", "libre_baskerville.ttf", "roboto_vf.ttf"] {
        let t = traits(file);
        let r = get(&t, "shape_round").num.unwrap();
        assert!((0.0..=1.0).contains(&r), "{file} round {r}");
        assert!(get(&t, "shape_inflections").num.unwrap() >= 0.0, "{file}");
        assert!(get(&t, "shape_extra_contours").num.unwrap() < 0.3, "{file}: font văn bản không có contour dư");
    }
}

#[test]
fn shape_axes_stay_applicable_to_script_and_display() {
    let f = FontFile::open(&fixture("roboto.ttf")).unwrap();
    let faces = f.faces().unwrap();
    let t = fontatlas_core::anatomy2::measure_traits_for(faces[0].font(), fontatlas_core::classify::Class::Script);
    assert!(get(&t, "shape_round").num.is_some());
    assert!(get(&t, "e_crossbar_h_xh").num.is_none());
}

#[test]
fn previous_traits_version_is_the_one_right_before() {
    let n = |v: &str| v.rsplit_once('-').and_then(|(_, n)| n.parse::<u32>().ok()).expect(v);
    assert_eq!(n(fontatlas_core::anatomy2::TRAITS_VERSION_PREVIOUS) + 1, n(fontatlas_core::anatomy2::TRAITS_VERSION), "tăng TRAITS_VERSION thì cập nhật cả PREVIOUS");
}
