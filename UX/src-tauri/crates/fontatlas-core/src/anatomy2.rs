//! Giải phẫu chữ đợt 1 (SPEC anatomy2, `traits_version` = "anatomy2-1"). Chưa nối vào phân tích/lưu trữ.
//! Không đo được thì KHÔNG có giá trị, kèm mã lý do (`no_glyph` | `low_confidence`).
use kurbo::Shape;
use read_fonts::FontRef;

use crate::anatomy::standard_location;
use crate::geom::{GlyphCtx, GlyphShape, hline, vline};
use crate::metric::Quality;

pub const TRAITS_VERSION: &str = "anatomy2-1";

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

pub fn measure_traits(font: &FontRef) -> Vec<TraitValue> {
    measure_traits_filtered(font, None)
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
    ]
}

fn glyph(ctx: &GlyphCtx, ch: char) -> Result<GlyphShape, &'static str> {
    ctx.glyph(ch, true).ok_or("no_glyph")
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
    use super::classify_figures;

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
