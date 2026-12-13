//! Giải phẫu chữ đợt 1 (SPEC anatomy2, `traits_version` = "anatomy2-2"). Chưa nối vào phân tích/lưu trữ.
//! Không đo được thì KHÔNG có giá trị, kèm mã lý do (`no_glyph` | `low_confidence`).
use kurbo::{BezPath, PathEl, Shape};
use read_fonts::{FontRef, TableProvider};

use crate::anatomy::standard_location;
use crate::classify::Class;
use crate::geom::{GlyphCtx, GlyphShape, hline, vline};
use crate::metric::Quality;

pub const TRAITS_VERSION: &str = "anatomy2-4";
/// Version liền trước, còn ĐỌC được cho mặt chưa đo lại (facet, bộ lọc, panel không trống sau cập nhật). Chỉ ghi ở đây khi các đặc trưng
/// đã ship của nó mang cùng nghĩa; cập nhật mỗi lần tăng `TRAITS_VERSION`.
pub const TRAITS_VERSION_PREVIOUS: &str = "anatomy2-3";

#[derive(Debug, Clone, PartialEq)]
pub struct TraitValue {
    pub id: &'static str,
    pub code: Option<&'static str>,
    pub num: Option<f32>,
    pub quality: Quality,
    pub reason: Option<&'static str>,
}

type Out = Result<(Option<&'static str>, Option<f64>), &'static str>;

fn value(id: &'static str, quality: Quality, out: Out) -> TraitValue {
    match out {
        Ok((code, num)) => TraitValue { id, code, num: num.map(|v| v as f32), quality, reason: None },
        Err(r) => TraitValue { id, code: None, num: None, quality, reason: Some(r) },
    }
}

/// Giá trị facet cho face mà đặc trưng không có nghĩa (script, display…).
pub const NOT_APPLICABLE: &str = "not_applicable";

/// Đặc trưng đã qua gold (SPEC mục 10): CHỈ những cái này được làm facet, lọc, đưa ra MCP. Mã lớp ổn định, không dịch.
pub const SHIPPED: &[(&str, &[&str])] = &[
    ("a_storey", &["single", "double"]),
    ("apex_a", &["pointed", "flat", "round"]),
    ("apex_m", &["pointed", "flat", "round"]),
    ("apex_v", &["pointed", "flat", "round"]),
    ("apex_w", &["pointed", "flat", "round"]),
    ("cap_i_bars", &["yes", "no"]),
    ("dot_shape", &["round", "square", "other"]),
    ("figures_default", &["lining", "oldstyle"]),
    ("four_top", &["open", "closed"]),
    ("g_storey", &["single", "double"]),
    ("m_legs", &["vertical", "splayed"]),
    ("one_flag", &["flag", "flag_foot", "bare"]),
    ("q_tail", &["outside", "crossing", "detached"]),
    ("seven_bar", &["yes", "no"]),
    ("zero_style", &["plain", "slashed", "dotted"]),
];

/// Kết quả tập kín (held-out, 200 family, SHA 69026723, SPEC mục 10): (đặc trưng, mã, số đúng, số mẫu) theo nhãn gold.
pub const HELDOUT: &[(&str, &str, u32, u32)] = &[
    // số tầng a/g (SHA ad13dd44, 2026-12-08): CHỈ nhóm chọn ngẫu nhiên 81 họ của tập kín, không tính nhóm làm giàu theo
    // dự đoán máy (docs/team/eval/anatomy-storeys.md)
    ("a_storey", "single", 4, 6),
    ("a_storey", "double", 68, 69),
    ("g_storey", "single", 27, 29),
    ("g_storey", "double", 45, 46),
    // đuôi Q (SHA 1ca6bab4, 2026-12-09, 149 họ chọn ngẫu nhiên phân tầng; docs/team/eval/anatomy-tails.md)
    ("q_tail", "outside", 90, 101),
    ("q_tail", "crossing", 37, 44),
    ("q_tail", "detached", 3, 4),
    // apex (SHA d557c642, tập kín 147–150 họ, 2026-12-06; nhãn mắt, bỏ unclear/not_applicable)
    ("apex_a", "flat", 91, 107),
    ("apex_a", "round", 16, 36),
    ("apex_a", "pointed", 4, 7),
    ("apex_m", "flat", 110, 116),
    ("apex_m", "round", 14, 28),
    ("apex_m", "pointed", 1, 3),
    ("apex_v", "flat", 80, 90),
    ("apex_v", "round", 18, 31),
    ("apex_v", "pointed", 7, 22),
    ("apex_w", "flat", 77, 89),
    ("apex_w", "round", 23, 38),
    ("apex_w", "pointed", 7, 17),
    ("cap_i_bars", "yes", 114, 124),
    ("cap_i_bars", "no", 69, 72),
    ("dot_shape", "round", 120, 124),
    ("dot_shape", "square", 34, 35),
    ("dot_shape", "other", 9, 11),
    ("figures_default", "lining", 155, 170),
    ("figures_default", "oldstyle", 23, 27),
    ("four_top", "open", 48, 51),
    ("four_top", "closed", 138, 145),
    ("m_legs", "vertical", 126, 132),
    ("m_legs", "splayed", 20, 23),
    ("one_flag", "flag", 56, 62),
    ("one_flag", "flag_foot", 104, 116),
    ("one_flag", "bare", 17, 18),
    ("seven_bar", "yes", 4, 4),
    ("seven_bar", "no", 184, 196),
    ("zero_style", "plain", 151, 161),
    ("zero_style", "slashed", 20, 22),
    ("zero_style", "dotted", 14, 15),
];

/// Cùng lượt chạy, CHỈ các họ chọn ngẫu nhiên (đợt 1: 98 họ kín; apex: 24 họ kín): HELDOUT có lẫn họ lấy theo dự đoán
/// máy nên recall lớp hiếm bị đẹp lên. a/g và q_tail không có ở đây vì HELDOUT của chúng đã là số ngẫu nhiên.
/// docs/team/eval/anatomy-random-recount.md
pub const HELDOUT_RANDOM: &[(&str, &str, u32, u32)] = &[
    ("apex_a", "flat", 14, 17),
    ("apex_a", "round", 2, 4),
    ("apex_a", "pointed", 0, 1),
    ("apex_m", "flat", 18, 18),
    ("apex_m", "round", 2, 3),
    ("apex_m", "pointed", 0, 1),
    ("apex_v", "flat", 15, 16),
    ("apex_v", "round", 2, 3),
    ("apex_v", "pointed", 0, 2),
    ("apex_w", "flat", 14, 16),
    ("apex_w", "round", 2, 4),
    ("apex_w", "pointed", 0, 0),
    ("cap_i_bars", "yes", 61, 66),
    ("cap_i_bars", "no", 30, 31),
    ("dot_shape", "round", 71, 75),
    ("dot_shape", "square", 16, 17),
    ("dot_shape", "other", 0, 0),
    ("figures_default", "lining", 83, 91),
    ("figures_default", "oldstyle", 3, 6),
    ("four_top", "open", 15, 17),
    ("four_top", "closed", 76, 80),
    ("m_legs", "vertical", 66, 69),
    ("m_legs", "splayed", 3, 4),
    ("one_flag", "flag", 26, 26),
    ("one_flag", "flag_foot", 63, 69),
    ("one_flag", "bare", 1, 2),
    ("seven_bar", "yes", 0, 0),
    ("seven_bar", "no", 93, 98),
    ("zero_style", "plain", 91, 96),
    ("zero_style", "slashed", 1, 2),
    ("zero_style", "dotted", 0, 0),
];

/// Giá trị còn ở mức beta khi MỘT trong hai điều đúng (độ tin cậy chưa đủ để giữ nguyên lời hứa):
/// cả tập kín (`HELDOUT`): recall lớp < 90% hoặc dưới 20 mẫu; nhóm ngẫu nhiên (`HELDOUT_RANDOM`): recall < 80% hoặc dưới 20 mẫu.
/// `not_applicable` và mã ngoài bảng: không beta (không phải lớp đo hình dạng).
pub fn is_beta(trait_id: &str, code: &str) -> bool {
    let fails = |table: &[(&str, &str, u32, u32)], pct: u32| {
        table.iter().find(|(t, c, _, _)| *t == trait_id && *c == code).is_some_and(|&(_, _, ok, n)| ok * 100 < n * pct || n < 20)
    };
    fails(HELDOUT, 90) || fails(HELDOUT_RANDOM, 80)
}

pub fn measure_traits(font: &FontRef) -> Vec<TraitValue> {
    measure_traits_filtered(font, None)
}

/// Display / script / viết tay / blackletter / symbol: số đo hình dạng không có nghĩa (SPEC: `not_applicable`).
pub fn shape_applicable(class: Class) -> bool {
    !matches!(class, Class::Display | Class::Script | Class::Handwriting | Class::Blackletter | Class::Symbol)
}

/// Như `measure_traits`, có cổng theo phân loại. Đặc trưng đọc từ GSUB vẫn giữ.
pub fn measure_traits_for(font: &FontRef, class: Class) -> Vec<TraitValue> {
    let mut out = measure_traits(font);
    if !shape_applicable(class) {
        for t in out.iter_mut().filter(|t| t.id != "figures_optional" && !t.id.starts_with("shape_")) {
            (t.code, t.num, t.reason) = (None, None, Some("not_applicable"));
        }
    }
    out
}

pub fn measure_traits_filtered(font: &FontRef, filter: Option<fn(char) -> bool>) -> Vec<TraitValue> {
    let mut ctx = GlyphCtx::new(font.clone(), standard_location(font));
    if let Some(f) = filter {
        ctx = ctx.with_char_filter(f);
    }
    vec![
        value("e_crossbar_h_xh", Quality::Measured, e_crossbar(&ctx)),
        value("ascender_cap_ratio", Quality::Measured, ascender_cap(&ctx)),
        value("four_top", Quality::Estimated, four_top(&ctx)),
        value("zero_style", Quality::Estimated, zero_style(&ctx)),
        value("figures_default", Quality::Estimated, figures_default(&ctx)),
        value("figures_optional", Quality::Measured, Ok((Some(figures_optional(&crate::metadata::feature_tags(font).0)), None))),
        value("a_cap_crossbar_h_cap", Quality::Measured, cap_bar(&ctx, 'A', 2)),
        value("h_cap_crossbar_h_cap", Quality::Measured, cap_bar(&ctx, 'H', 1)),
        value("o_overshoot_xh", Quality::Measured, o_overshoot(&ctx)),
        value("cap_i_bars", Quality::Estimated, cap_i_bars(&ctx)),
        value("vi_mark_h_cap", Quality::Measured, vi_mark_h(&ctx)),
        value("vi_mark_over_asc_xh", Quality::Measured, vi_over_ascender(&ctx).map(|v| (None, Some(v)))),
        value("vi_mark_collision", Quality::Estimated, vi_collision(&ctx)),
        value("one_flag", Quality::Estimated, one_flag(&ctx)),
        value("seven_bar", Quality::Estimated, seven_bar(&ctx)),
        value("m_legs", Quality::Estimated, m_legs(&ctx)),
        value("dot_shape", Quality::Estimated, dot_shape(&ctx)),
        value("apex_a", Quality::Estimated, apex(&ctx, 'A', true)),
        value("apex_m", Quality::Estimated, apex(&ctx, 'M', true)),
        value("apex_v", Quality::Estimated, apex(&ctx, 'V', false)),
        value("apex_w", Quality::Estimated, apex(&ctx, 'W', false)),
        value("apex_a_overshoot_cap", Quality::Measured, apex_overshoot(&ctx, 'A', true)),
        value("apex_m_overshoot_cap", Quality::Measured, apex_overshoot(&ctx, 'M', true)),
        value("apex_v_overshoot_cap", Quality::Measured, apex_overshoot(&ctx, 'V', false)),
        value("apex_w_overshoot_cap", Quality::Measured, apex_overshoot(&ctx, 'W', false)),
        value("vi_hat_h_w_ratio", Quality::Measured, vi_hat(&ctx)),
        value("a_storey", Quality::Estimated, storey(&ctx, 'a', 3)),
        value("g_storey", Quality::Estimated, storey(&ctx, 'g', 4)),
        value("q_tail", Quality::Estimated, glyph(&ctx, 'Q').and_then(|g| crate::tails::q_tail(&g))),
        value("r_leg", Quality::Estimated, glyph(&ctx, 'R').and_then(|g| crate::tails::r_leg(&g))),
        value("y_tail", Quality::Estimated, y_tail(&ctx)),
        value("shape_round", Quality::Estimated, shape_round(&ctx)),
        value("shape_inflections", Quality::Estimated, shape_inflections(&ctx, font)),
        value("shape_extra_contours", Quality::Estimated, shape_extra(&ctx)),
    ]
}

/// Bộ chữ mẫu cho trục hình dáng, kèm số contour kỳ vọng.
const SHAPE_SET: [(char, usize); 10] = [('n', 1), ('o', 2), ('e', 2), ('s', 1), ('H', 1), ('O', 2), ('E', 1), ('T', 1), ('L', 1), ('R', 2)];

fn shape_glyphs(ctx: &GlyphCtx) -> Vec<(BezPath, usize)> {
    SHAPE_SET.iter().filter_map(|&(c, n)| ctx.glyph(c, true).map(|g| (g.path, n))).collect()
}

fn number(v: Option<f64>) -> Out {
    v.map(|v| (None, Some(v))).ok_or("no_glyph")
}

fn shape_round(ctx: &GlyphCtx) -> Out {
    let p: Vec<BezPath> = shape_glyphs(ctx).into_iter().map(|g| g.0).collect();
    number(crate::axes::shape::roundness(&p))
}

fn shape_inflections(ctx: &GlyphCtx, font: &FontRef) -> Out {
    let upm = font.head().map(|h| f64::from(h.units_per_em())).map_err(|_| "low_confidence")?;
    let p: Vec<BezPath> = shape_glyphs(ctx).into_iter().map(|g| g.0).collect();
    if p.is_empty() {
        return Err("no_glyph");
    }
    number(crate::axes::shape::inflections_per_em(&p, upm))
}

fn shape_extra(ctx: &GlyphCtx) -> Out {
    number(crate::axes::shape::extra_contours(&shape_glyphs(ctx)))
}

fn glyph(ctx: &GlyphCtx, ch: char) -> Result<GlyphShape, &'static str> {
    ctx.glyph(ch, true).ok_or("no_glyph")
}

/// Chữ ở vị trí chữ thường có phải chữ thường thật? Font chỉ chữ hoa / small caps / unicase không có nét lên:
/// `b d h` cao bằng `x`. Ngưỡng: nét lên phải cao hơn x-height ít nhất 10%.
pub fn has_ascenders(x_height: f64, ascender: f64) -> bool {
    x_height > 0.0 && ascender >= x_height * 1.1
}

/// Một hay hai tầng, theo số đoạn mực trên đường dọc giữa chữ (`double_at` đoạn trở lên là hai tầng).
fn storey(ctx: &GlyphCtx, ch: char, double_at: usize) -> Out {
    let (g, x) = (glyph(ctx, ch)?, glyph(ctx, 'x')?.bbox.y1);
    let mut tops = ['b', 'd', 'h'].into_iter().map(|c| glyph(ctx, c).map(|g| g.bbox.y1)).collect::<Result<Vec<_>, _>>()?;
    tops.sort_by(f64::total_cmp);
    if !has_ascenders(x, tops[1]) {
        return Err(NOT_APPLICABLE);
    }
    match vline(&g, g.bbox.center().x).len() {
        n if n >= double_at => Ok((Some("double"), None)),
        2.. => Ok((Some("single"), None)),
        _ => Err("low_confidence"),
    }
}

/// Tâm thanh ngang của `e` (đoạn mực giữa trên đường dọc qua tâm) ÷ x-height.
fn e_crossbar(ctx: &GlyphCtx) -> Out {
    let (e, x) = (glyph(ctx, 'e')?, glyph(ctx, 'x')?);
    match vline(&e, e.bbox.center().x).as_slice() {
        [_, bar, _] if x.bbox.y1 > 0.0 => Ok((None, Some((bar.0 + bar.1) / 2.0 / x.bbox.y1))),
        _ => Err("low_confidence"),
    }
}

fn ascender_cap(ctx: &GlyphCtx) -> Out {
    let cap = glyph(ctx, 'H')?.bbox.y1;
    let mut tops = ['b', 'd', 'h'].map(|c| glyph(ctx, c).map(|g| g.bbox.y1));
    if tops.iter().any(Result::is_err) || cap <= 0.0 {
        return Err("no_glyph");
    }
    tops.sort_by(|a, b| a.unwrap_or(0.0).total_cmp(&b.unwrap_or(0.0)));
    Ok((None, Some(tops[1]? / cap)))
}

/// Tâm thanh ngang chữ hoa trên đường dọc giữa glyph ÷ cap-height. `A`: thanh + đỉnh (2 đoạn); `H`: chỉ thanh.
fn cap_bar(ctx: &GlyphCtx, ch: char, runs: usize) -> Out {
    let (g, cap) = (glyph(ctx, ch)?, glyph(ctx, 'H')?.bbox.y1);
    let v = vline(&g, g.bbox.center().x);
    match v.first() {
        Some(bar) if v.len() == runs && cap > 0.0 => Ok((None, Some((bar.0 + bar.1) / 2.0 / cap))),
        _ => Err("low_confidence"),
    }
}

/// Trung bình phần `o` vượt trên và dưới so với `x`, ÷ x-height.
fn o_overshoot(ctx: &GlyphCtx) -> Out {
    let (o, x) = (glyph(ctx, 'o')?.bbox, glyph(ctx, 'x')?.bbox);
    if x.y1 <= 0.0 {
        return Err("low_confidence");
    }
    Ok((None, Some(((o.y1 - x.y1) + (x.y0 - o.y0)) / 2.0 / x.y1)))
}

/// `I` có ngạch/chân: bề rộng cả chữ ≥ 1,8 lần thân ở giữa.
fn cap_i_bars(ctx: &GlyphCtx) -> Out {
    let i = glyph(ctx, 'I')?;
    match hline(&i, i.bbox.center().y).as_slice() {
        [stem] if stem.1 > stem.0 => Ok((Some(if i.bbox.width() >= 1.8 * (stem.1 - stem.0) { "yes" } else { "no" }), None)),
        _ => Err("low_confidence"),
    }
}

fn figures_optional(gsub: &[String]) -> &'static str {
    let has = |t: &str| gsub.iter().any(|x| x == t);
    match (has("onum"), has("lnum")) {
        (true, true) => "onum_lnum",
        (true, false) => "onum",
        (false, true) => "lnum",
        (false, false) => "none",
    }
}

fn vi_mark_h(ctx: &GlyphCtx) -> Out {
    let (a, cap) = (glyph(ctx, 'Ấ')?.bbox.y1, glyph(ctx, 'H')?.bbox.y1);
    if cap <= 0.0 {
        return Err("low_confidence");
    }
    Ok((None, Some((a - cap) / cap)))
}

fn vi_lower_top(ctx: &GlyphCtx) -> Result<f64, &'static str> {
    ['ắ', 'ế', 'ổ'].into_iter().try_fold(f64::MIN, |top, c| Ok(top.max(glyph(ctx, c)?.bbox.y1)))
}

/// (đỉnh dấu chữ thường − đỉnh `b`) ÷ x-height.
fn vi_over_ascender(ctx: &GlyphCtx) -> Result<f64, &'static str> {
    let top = vi_lower_top(ctx)?;
    let (b, x) = (glyph(ctx, 'b')?.bbox.y1, glyph(ctx, 'x')?.bbox.y1);
    if x <= 0.0 {
        return Err("low_confidence");
    }
    Ok((top - b) / x)
}

/// `clipped`: dấu đè đuôi dòng trên ở line-height 1.0 (đỉnh dấu − đáy `p` > 1 em).
fn vi_collision(ctx: &GlyphCtx) -> Out {
    let over = vi_over_ascender(ctx)?;
    let upm = ctx.font().head().ok().map(|h| h.units_per_em() as f64).filter(|u| *u > 0.0).ok_or("low_confidence")?;
    let span = vi_lower_top(ctx)? - glyph(ctx, 'p')?.bbox.y0;
    let code = if span > upm { "clipped" } else if over > 0.0 { "over_ascender" } else { "none" };
    Ok((Some(code), None))
}

/// Cờ: mực nửa trên nhô trái hơn thân quá nửa bề dày thân. Chân: đáy rộng ≥ 1,8 thân.
/// Kiểu chữ I (serif nhô đều hai bên, không cờ) là `bare`.
fn one_flag(ctx: &GlyphCtx) -> Out {
    let g = glyph(ctx, '1')?;
    let at = |f: f64| hline(&g, g.bbox.y0 + g.bbox.height() * f);
    let [stem] = at(0.4)[..] else { return Err("low_confidence") };
    let span = |v: &[(f64, f64)]| v.first().zip(v.last()).map(|(a, z)| (a.0, z.1));
    let upper: Vec<(f64, f64)> = (11..=19).filter_map(|i| span(&at(i as f64 * 0.05))).collect();
    let base = at(0.02);
    let base_ink: f64 = base.iter().map(|r| r.1 - r.0).sum();
    classify_one(stem, &upper, span(&base).unwrap_or(stem), base_ink).map(|c| (Some(c), None)).ok_or("low_confidence")
}

/// `upper`, `base`: (mép trái, mép phải) của mực ở các dòng nửa trên và ở đáy.
fn classify_one(stem: (f64, f64), upper: &[(f64, f64)], base: (f64, f64), base_ink: f64) -> Option<&'static str> {
    let w = stem.1 - stem.0;
    let (left, right) = (|r: &(f64, f64)| stem.0 - r.0, |r: &(f64, f64)| r.1 - stem.1);
    let footed = base_ink >= 1.8 * w;
    // có chân đế mà đỉnh nhô cả hai bên: serif kiểu chữ I, không phải cờ
    let flag = upper.iter().any(|r| left(r) > 0.5 * w && !(footed && right(r) >= 0.5 * left(r)));
    match (flag, footed) {
        (true, true) => Some("flag_foot"),
        (true, false) => Some("flag"),
        (false, false) => Some("bare"),
        (false, true) => ((left(&base) - right(&base)).abs() <= 0.5 * w).then_some("bare"),
    }
}

/// Thanh ngang giữa thân `7`: một dòng ở khoảng giữa rộng ≥ 2 lần bề rộng điển hình.
fn seven_bar(ctx: &GlyphCtx) -> Out {
    let g = glyph(ctx, '7')?;
    let mut w: Vec<f64> = (30..=70)
        .map(|p| hline(&g, g.bbox.y0 + g.bbox.height() * p as f64 / 100.0).iter().map(|r| r.1 - r.0).sum())
        .collect();
    w.sort_by(f64::total_cmp);
    let (median, max) = (w[w.len() / 2], w[w.len() - 1]);
    if median <= 0.0 {
        return Err("low_confidence");
    }
    Ok((Some(if max >= 2.0 * median { "yes" } else { "no" }), None))
}

/// Độ choãi của CHÂN ÍT NGHIÊNG HƠN trong hai mép ngoài `M` (độ, dương = choãi ra phía đáy).
fn m_legs(ctx: &GlyphCtx) -> Out {
    let g = glyph(ctx, 'M')?;
    let edges = |f: f64| {
        let v = hline(&g, g.bbox.y0 + g.bbox.height() * f);
        v.first().zip(v.last()).map(|(a, z)| (a.0, z.1)).ok_or("low_confidence")
    };
    let (low, high) = (edges(0.15)?, edges(0.65)?);
    let rise = g.bbox.height() * 0.5;
    let (left, right) = ((high.0 - low.0).atan2(rise).to_degrees(), (low.1 - high.1).atan2(rise).to_degrees());
    Ok((Some(classify_m(left, right)), Some(left.min(right))))
}

/// `splayed` khi cả hai chân choãi từ 2,5° (ngưỡng chỉnh trên gold dev).
fn classify_m(left: f64, right: f64) -> &'static str {
    if left.min(right) >= 2.5 { "splayed" } else { "vertical" }
}

fn y_tail(ctx: &GlyphCtx) -> Out {
    let (g, x) = (glyph(ctx, 'y')?, glyph(ctx, 'x')?.bbox.y1);
    crate::tails::y_tail(&g, x)
}

fn contours(path: &BezPath) -> Vec<BezPath> {
    let mut out: Vec<BezPath> = Vec::new();
    for el in path.elements() {
        if matches!(el, PathEl::MoveTo(_)) || out.is_empty() {
            out.push(BezPath::new());
        }
        if let Some(c) = out.last_mut() {
            c.push(*el);
        }
    }
    out
}

/// Dấu chấm `i`: contour cao nhất; diện tích ÷ bbox (tròn π/4, vuông 1, thấp hơn là `other`: thoi/nghiêng).
fn dot_shape(ctx: &GlyphCtx) -> Out {
    let g = glyph(ctx, 'i')?;
    let parts = contours(&g.path);
    let dot = parts.iter().max_by(|a, b| a.bounding_box().y0.total_cmp(&b.bounding_box().y0)).filter(|_| parts.len() >= 2).ok_or("low_confidence")?;
    let b = dot.bounding_box();
    if b.area() <= 0.0 {
        return Err("low_confidence");
    }
    let ratio = dot.area().abs() / b.area();
    classify_dot(ratio).map(|c| (Some(c), Some(ratio))).ok_or("low_confidence")
}

fn classify_dot(ratio: f64) -> Option<&'static str> {
    match ratio {
        r if r >= 0.86 => Some("square"),
        r if (0.735..=0.845).contains(&r) => Some("round"),
        // thoi + nghiêng gộp chung (gold không đủ mẫu để tách); `num` giữ tỉ số thô
        r if (0.45..0.735).contains(&r) => Some("other"),
        _ => None,
    }
}

/// Hình đầu đỉnh (A, M: đỉnh; V, W: đáy): `flat` | `round` | `pointed` | `low_confidence`. `num` = bề rộng mực cách mép 0,5% cap ÷ thân H.
/// Quy tắc theo `APEX_*` (chỉnh trên tập dev nhãn mắt, độ chính xác ưu tiên hơn độ phủ: vùng chưa chắc → `low_confidence`).
/// Độ nhô qua cap/baseline KHÔNG ảnh hưởng (xem `apex_overshoot`).
fn apex(ctx: &GlyphCtx, ch: char, top: bool) -> Out {
    glyph(ctx, ch)?;
    glyph(ctx, 'H')?;
    let _ = top; // hướng suy ra từ chữ (A, M: đỉnh; V, W: đáy) trong `apex_features_in`
    let f = apex_features_in(ctx, ch).ok_or("low_confidence")?;
    let code = classify_apex(&f)?;
    Ok((Some(code), Some(f.widths[1])))
}

/// Quyết định hình đỉnh từ đặc trưng (hàm thuần, có test riêng); `Err("low_confidence")` khi chưa chắc.
fn classify_apex(f: &ApexFeatures) -> Result<&'static str, &'static str> {
    let (tip, w05, w2) = (f.widths[0], f.widths[1], f.widths[3]);
    if f.flat_extent >= APEX_FLAT_EXTENT {
        Ok("flat")
    } else if tip <= APEX_POINTED_TIP_MAX && f.depth_half.is_some_and(|d| d >= APEX_POINTED_DEPTH_MIN) {
        Ok("pointed")
    } else if f.flat_extent < APEX_ROUND_EXTENT_MAX && w2 / w05.max(0.05) >= APEX_ROUND_GROWTH_MIN {
        Ok("round")
    } else {
        Err("low_confidence")
    }
}

// Ngưỡng hình đỉnh — chỉnh CHỈ trên tập dev anatomy3 (112 họ, nhãn mắt phân xử 2026-12-06); tập kín chưa chạm.
/// Dung sai thẳng của đường biên đỉnh (÷ cap).
pub const APEX_FLAT_TOL: f64 = 0.001;
/// Đoạn thẳng gần ngang ≥ ngưỡng này (÷ thân H) → `flat`.
pub const APEX_FLAT_EXTENT: f64 = 0.55;
/// `round`: không có đoạn thẳng đáng kể (< ngưỡng) và bề rộng tăng nhanh (w2%/w0,5% ≥ ngưỡng).
pub const APEX_ROUND_EXTENT_MAX: f64 = 0.3;
pub const APEX_ROUND_GROWTH_MIN: f64 = 1.3;
/// `pointed` (chặt, sai pointed tệ hơn bỏ sót): mũi hẹp (w0,25% ≤ 0,3 thân) và phải xuống sâu ≥ 4% cap mới rộng nửa thân.
pub const APEX_POINTED_TIP_MAX: f64 = 0.3;
pub const APEX_POINTED_DEPTH_MIN: f64 = 0.04;

/// Độ sâu (÷ cap) lấy bề rộng mực từ đỉnh/đáy chữ hoa để mô tả hình đầu đỉnh.
pub const APEX_DEPTHS: [f64; 9] = [0.0025, 0.005, 0.01, 0.02, 0.03, 0.04, 0.06, 0.08, 0.12];

/// Đặc trưng hình đầu đỉnh của chữ hoa `A`/`M` (đỉnh) hoặc `V`/`W` (đáy), mọi độ dài ÷ cap hoặc ÷ bề dày thân H.
#[derive(Debug, Clone)]
pub struct ApexFeatures {
    /// Bề rộng mực ÷ thân ở `APEX_DEPTHS`.
    pub widths: Vec<f64>,
    /// Đoạn thẳng gần ngang dài nhất của đường biên đỉnh (độ lệch ≤ 0,1% cap, dốc ≤ 0,5), ÷ thân.
    pub flat_extent: f64,
    /// Độ sâu (÷ cap) từ đỉnh tới nơi bề rộng đạt 0,5 thân; `None` nếu không đạt trong 12% cap.
    pub depth_half: Option<f64>,
}

pub fn apex_features(font: &FontRef, letter: char) -> Option<ApexFeatures> {
    apex_features_in(&GlyphCtx::new(font.clone(), standard_location(font)), letter)
}

fn apex_features_in(ctx: &GlyphCtx, letter: char) -> Option<ApexFeatures> {
    let top = matches!(letter, 'A' | 'M');
    let (g, h) = (glyph(ctx, letter).ok()?, glyph(ctx, 'H').ok()?);
    let cap = h.bbox.y1;
    let stem = hline(&h, cap * 0.25).first().map(|r| r.1 - r.0).filter(|s| *s > 0.0 && cap > 0.0)?;
    let at = |d: f64| if top { g.bbox.y1 - cap * d } else { g.bbox.y0 + cap * d };
    let width = |d: f64| hline(&g, at(d)).iter().map(|r| r.1 - r.0).fold(0.0f64, f64::max) / stem;
    let widths: Vec<f64> = APEX_DEPTHS.iter().map(|&d| width(d)).collect();
    let depth_half = (0..=120).map(|i| i as f64 / 1000.0).find(|&d| width(d) >= 0.5);
    // đường biên đỉnh của run đầu tiên ở 4% cap
    let run = *hline(&g, at(0.04)).first()?;
    let n = 96usize;
    let depth_at = |x: f64| -> Option<f64> {
        let v = vline(&g, x);
        if top { v.iter().map(|r| r.1).fold(None, |m: Option<f64>, y| Some(m.map_or(y, |m| m.max(y)))).map(|y| (g.bbox.y1 - y) / cap) } else { v.iter().map(|r| r.0).fold(None, |m: Option<f64>, y| Some(m.map_or(y, |m| m.min(y)))).map(|y| (y - g.bbox.y0) / cap) }
    };
    let xs: Vec<f64> = (0..n).map(|i| run.0 + (run.1 - run.0) * (i as f64 + 0.5) / n as f64).collect();
    let us: Vec<Option<f64>> = xs.iter().map(|&x| depth_at(x)).collect();
    let extent = |tol: f64| -> f64 {
        let mut best = 0.0f64;
        for i in 0..n {
            let Some(ui) = us[i] else { continue };
            for j in (i + 1..n).rev() {
                let Some(uj) = us[j] else { continue };
                let slope = (uj - ui) * cap / (xs[j] - xs[i]);
                if slope.abs() > 0.5 || xs[j] - xs[i] <= best * stem {
                    continue;
                }
                if (i..=j).all(|k| us[k].is_some_and(|u| (u - (ui + (uj - ui) * (xs[k] - xs[i]) / (xs[j] - xs[i]))).abs() <= tol)) {
                    best = (xs[j] - xs[i]) / stem;
                    break;
                }
            }
        }
        best
    };
    let best = extent(APEX_FLAT_TOL);
    Some(ApexFeatures { widths, flat_extent: best, depth_half })
}

/// Độ nhô của đỉnh `A`/`M` qua cap-height, hoặc của đáy `V`/`W` qua đường chân, ÷ cap-height của `H`.
/// Số có dấu (âm = thấp hơn đường mốc), đo từ đường cong thật (`bounding_box` của kurbo là cực trị Bézier, không phải hộp điểm điều khiển).
fn apex_overshoot(ctx: &GlyphCtx, ch: char, top: bool) -> Out {
    let (g, cap) = (glyph(ctx, ch)?, glyph(ctx, 'H')?.bbox.y1);
    if cap.is_nan() || cap <= 0.0 {
        return Err("low_confidence");
    }
    Ok((None, Some((if top { g.bbox.y1 - cap } else { -g.bbox.y0 } / cap) + 0.0))) // +0.0: -0 → 0
}

/// Mũ `^` của `Â`: contour dấu duy nhất phía trên x-height lớn hơn thân chữ; cao ÷ rộng.
fn vi_hat(ctx: &GlyphCtx) -> Out {
    let a = glyph(ctx, 'Â')?;
    let cap = glyph(ctx, 'H')?.bbox.y1;
    let hat = crate::vietnamese::mark_contours(&a, cap).into_iter().max_by(|x, y| x.y0.total_cmp(&y.y0)).ok_or("low_confidence")?;
    Ok((None, Some(hat.height() / hat.width())))
}

const GRID: usize = 160;

/// Số vùng trắng KÍN (không thông ra ngoài) trên lưới scanline; contour chồng của VF được gộp theo nonzero.
/// Bỏ vùng nhỏ hơn 0,4% diện tích bbox.
fn enclosed_regions(g: &GlyphShape) -> usize {
    let b = g.path.bounding_box();
    let (dx, dy) = (b.width() / GRID as f64, b.height() / GRID as f64);
    // viền một ô quanh lưới luôn trắng để nền thông nhau
    let n = GRID + 2;
    let mut ink = vec![false; n * n];
    for row in 0..GRID {
        for (a, z) in hline(g, b.y0 + dy * (row as f64 + 0.5)) {
            for col in 0..GRID {
                let x = b.x0 + dx * (col as f64 + 0.5);
                if x >= a && x <= z {
                    ink[(row + 1) * n + col + 1] = true;
                }
            }
        }
    }
    let mut seen = ink.clone();
    let mut fill = |start: usize| {
        let (mut stack, mut size) = (vec![start], 0usize);
        seen[start] = true;
        while let Some(i) = stack.pop() {
            size += 1;
            let (r, c) = (i / n, i % n);
            let next = [(r > 0).then(|| i - n), (r + 1 < n).then(|| i + n), (c > 0).then(|| i - 1), (c + 1 < n).then(|| i + 1)];
            for j in next.into_iter().flatten() {
                if !seen[j] {
                    seen[j] = true;
                    stack.push(j);
                }
            }
        }
        size
    };
    fill(0);
    let min = GRID * GRID / 250;
    let mut visited = vec![false; n * n];
    let mut count = 0;
    for start in 0..n * n {
        if ink[start] || visited[start] {
            continue;
        }
        // gom vùng trắng chứa `start`
        let (mut stack, mut size, mut outer) = (vec![start], 0usize, false);
        visited[start] = true;
        while let Some(i) = stack.pop() {
            size += 1;
            let (r, c) = (i / n, i % n);
            outer |= r == 0 || c == 0 || r == n - 1 || c == n - 1;
            for j in [(r > 0).then(|| i - n), (r + 1 < n).then(|| i + n), (c > 0).then(|| i - 1), (c + 1 < n).then(|| i + 1)].into_iter().flatten() {
                if !ink[j] && !visited[j] {
                    visited[j] = true;
                    stack.push(j);
                }
            }
        }
        if !outer && size >= min {
            count += 1;
        }
    }
    count
}

fn four_top(ctx: &GlyphCtx) -> Out {
    Ok((Some(if enclosed_regions(&glyph(ctx, '4')?) > 0 { "closed" } else { "open" }), None))
}

/// 0 trơn: một vùng kín, tâm trắng. Chấm: tâm có mực, vẫn một vùng. Gạch: counter bị chia đôi.
fn zero_style(ctx: &GlyphCtx) -> Out {
    let z = glyph(ctx, '0')?;
    let c = z.bbox.center();
    let center_ink = hline(&z, c.y).iter().any(|(a, b)| c.x >= *a && c.x <= *b);
    match (enclosed_regions(&z), center_ink) {
        (1, false) => Ok((Some("plain"), None)),
        (1, true) => Ok((Some("dotted"), None)),
        (2, _) => Ok((Some("slashed"), None)),
        _ => Err("low_confidence"),
    }
}

fn figures_default(ctx: &GlyphCtx) -> Out {
    let cap = glyph(ctx, 'H')?.bbox.y1;
    let mut boxes = Vec::with_capacity(10);
    for d in '0'..='9' {
        let g = glyph(ctx, d)?;
        boxes.push((g.bbox.y0 / cap, g.bbox.y1 / cap));
    }
    classify_figures(&boxes).map(|c| (Some(c), None)).ok_or("low_confidence")
}

/// `(đáy, đỉnh)` của 0–9 tính theo cap-height.
fn classify_figures(b: &[(f64, f64)]) -> Option<&'static str> {
    if b.len() != 10 {
        return None;
    }
    if b.iter().all(|&(lo, hi)| lo > -0.08 && hi > 0.9) {
        return Some("lining");
    }
    let short_012 = [0, 1, 2].iter().all(|&i| b[i].1 < 0.85);
    let descending = [3, 4, 5, 7, 9].iter().filter(|&&i| b[i].0 < -0.1).count() >= 4;
    (short_012 && descending).then_some("oldstyle")
}

#[cfg(test)]
mod tests {
    use super::{classify_apex, is_beta, ApexFeatures, HELDOUT, HELDOUT_RANDOM, NOT_APPLICABLE, SHIPPED};
    fn feat(widths: [f64; 4], flat_extent: f64, depth_half: Option<f64>) -> ApexFeatures {
        let mut w = vec![0.0; 9];
        w[..4].copy_from_slice(&widths);
        ApexFeatures { widths: w, flat_extent, depth_half }
    }

    #[test]
    fn apex_decision_follows_the_dev_tuned_thresholds() {
        // phẳng: đoạn thẳng gần ngang dài ≥ 0,55 thân, dù mũi hẹp hay đỉnh nghiêng
        assert_eq!(classify_apex(&feat([1.0, 1.0, 1.1, 1.2], 0.9, Some(0.0))), Ok("flat"));
        assert_eq!(classify_apex(&feat([0.1, 0.2, 0.45, 0.9], 1.2, Some(0.011))), Ok("flat"));
        // tròn: không có đoạn thẳng, bề rộng tăng nhanh (≥ 1,3× từ 0,5% đến 2%)
        assert_eq!(classify_apex(&feat([0.28, 0.39, 0.55, 0.72], 0.17, Some(0.009))), Ok("round"));
        // nhọn chặt: mũi hẹp và rộng nửa thân chỉ khi xuống ≥ 4% cap
        assert_eq!(classify_apex(&feat([0.09, 0.12, 0.16, 0.22], 0.07, Some(0.056))), Ok("pointed"));
        // mũi hẹp nhưng nửa thân đạt ở 2% cap → không chắc là nhọn (và không có đoạn thẳng)
        assert_ne!(classify_apex(&feat([0.2, 0.3, 0.4, 0.5], 0.2, Some(0.02))), Ok("pointed"));
        // vùng giữa: đoạn thẳng 0,3–0,55 thân → low_confidence; không bao giờ trả "overshoot"
        assert_eq!(classify_apex(&feat([0.4, 0.45, 0.5, 0.55], 0.4, Some(0.002))), Err("low_confidence"));
        // không bao giờ đạt nửa thân trong 12% cap (độ sâu None) thì không thể là pointed
        assert_ne!(classify_apex(&feat([0.02, 0.03, 0.05, 0.08], 0.05, None)), Ok("pointed"));
    }

    #[test]
    fn heldout_table_covers_every_shipped_code_and_marks_beta_values() {
        for (id, codes) in SHIPPED {
            for c in *codes {
                assert!(HELDOUT.iter().any(|(t, k, _, _)| t == id && k == c), "thiếu số liệu held-out cho {id}/{c}");
            }
        }
        assert_eq!(HELDOUT.len(), SHIPPED.iter().map(|(_, c)| c.len()).sum::<usize>());
        let mut beta: Vec<String> = HELDOUT.iter().filter(|(t, c, _, _)| is_beta(t, c)).map(|(t, c, _, _)| format!("{t}/{c}")).collect();
        beta.sort();
        assert_eq!(
            beta,
            [
                "a_storey/single", "apex_a/flat", "apex_a/pointed", "apex_a/round", "apex_m/flat", "apex_m/pointed", "apex_m/round", "apex_v/flat", "apex_v/pointed", "apex_v/round", "apex_w/flat",
                "apex_w/pointed", "apex_w/round", "dot_shape/other", "dot_shape/square", "figures_default/oldstyle", "four_top/open", "m_legs/splayed", "one_flag/bare", "one_flag/flag_foot",
                "q_tail/crossing", "q_tail/detached", "q_tail/outside", "seven_bar/yes", "zero_style/dotted", "zero_style/slashed"
            ]
        );
        assert!(!is_beta("zero_style", NOT_APPLICABLE) && !is_beta("nope", "x"));
        // apex_m=flat đạt trên cả tập (110/116) nhưng nhóm ngẫu nhiên chỉ 18 mẫu → beta
        assert!(is_beta("apex_m", "flat"));
        // mọi giá trị đã ship của đợt 1 + apex phải có số nhóm ngẫu nhiên; a/g và q_tail đã dùng số ngẫu nhiên ngay trong HELDOUT
        for (t, c, _, _) in HELDOUT.iter().filter(|(t, ..)| !t.ends_with("_storey") && *t != "q_tail") {
            assert!(HELDOUT_RANDOM.iter().any(|(a, b, _, _)| a == t && b == c), "thiếu số ngẫu nhiên cho {t}/{c}");
        }
    }

    // ngưỡng chỉnh trên 100 họ dev của gold anatomy2 (2026-12-05)
    #[test]
    fn dot_bands_follow_the_dev_gold_set() {
        for (ratio, code) in [(0.5, Some("other")), (0.71, Some("other")), (0.76, Some("round")), (0.844, Some("round")), (0.853, None), (0.868, Some("square")), (1.0, Some("square")), (0.4, None)] {
            assert_eq!(classify_dot(ratio), code, "{ratio}");
        }
    }

    #[test]
    fn m_is_splayed_only_when_both_outer_legs_lean() {
        assert_eq!(classify_m(3.0, 2.9), "splayed");
        assert_eq!(classify_m(8.0, 1.0), "vertical");
        assert_eq!(classify_m(2.2, 2.2), "vertical");
    }

    #[test]
    fn one_with_symmetric_serifs_is_bare_but_a_left_only_protrusion_is_a_flag() {
        let (stem, foot) = ((40.0, 60.0), (20.0, 80.0));
        // kiểu chữ I: serif đỉnh nhô đều hai bên
        assert_eq!(classify_one(stem, &[(40.0, 60.0), (20.0, 80.0)], foot, 60.0), Some("bare"));
        // serif đỉnh mỏng nằm trên mọi dòng quét: chỉ thấy chân đối xứng
        assert_eq!(classify_one(stem, &[(40.0, 60.0)], foot, 60.0), Some("bare"));
        assert_eq!(classify_one(stem, &[(15.0, 60.0)], foot, 60.0), Some("flag_foot"));
        assert_eq!(classify_one(stem, &[(15.0, 60.0)], stem, 20.0), Some("flag"));
        assert_eq!(classify_one(stem, &[(40.0, 60.0)], stem, 20.0), Some("bare"));
        // không chân thì không phải kiểu chữ I: thân nghiêng làm đỉnh lệch cả phải vẫn là cờ
        assert_eq!(classify_one(stem, &[(15.0, 85.0)], stem, 20.0), Some("flag"));
        // chân lệch một bên, không cờ: không đoán
        assert_eq!(classify_one(stem, &[(40.0, 60.0)], (40.0, 90.0), 50.0), None);
    }

    use super::{classify_one, classify_dot, classify_m, classify_figures, figures_optional};

    #[test]
    fn dot_ratio_bands_leave_gaps_unanswered() {
        assert_eq!(classify_dot(1.0), Some("square"));
        assert_eq!(classify_dot(std::f64::consts::FRAC_PI_4), Some("round"));
        assert_eq!(classify_dot(0.5), Some("other"));
        assert_eq!(classify_dot(0.853), None);
    }

    #[test]
    fn optional_figures_come_from_gsub_tags() {
        let t = |v: &[&str]| figures_optional(&v.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        assert_eq!(t(&["kern", "onum", "lnum"]), "onum_lnum");
        assert_eq!(t(&["onum"]), "onum");
        assert_eq!(t(&["liga"]), "none");
    }

    #[test]
    fn oldstyle_needs_short_012_and_descending_odd_figures() {
        let mut b = vec![(0.0, 0.7); 10];
        for i in [3, 4, 5, 7, 9] {
            b[i] = (-0.25, 0.7);
        }
        for i in [6, 8] {
            b[i] = (0.0, 1.0);
        }
        assert_eq!(classify_figures(&b), Some("oldstyle"));
        assert_eq!(classify_figures(&[(-0.01, 1.0); 10]), Some("lining"));
        assert_eq!(classify_figures(&[(0.0, 0.7); 10]), None, "thấp mà không tụt: không đoán");
    }
}
