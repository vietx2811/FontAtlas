//! Đuôi `Q`, chân `R`, đuôi `y` (codebook anatomy5-tails). Đọc trên outline đã dựng thẳng.
use crate::anatomy2::NOT_APPLICABLE;
use crate::geom::{GlyphShape, hline};

type Out = Result<(Option<&'static str>, Option<f64>), &'static str>;

/// Cạnh lưới raster cho `Q` (cùng cỡ với phép đếm vùng kín của anatomy2).
const GRID: usize = 160;
/// Lòng chữ `Q` lõm hơn mức này (so với bao lồi) là có nét thọc vào.
const Q_INTRUSION: f64 = 0.03;
/// Thành phần mực rời nhỏ hơn tỉ lệ này của tổng mực thì bỏ qua (chấm, vụn).
const Q_PIECE_MIN: f64 = 0.02;
/// `R`: độ nghiêng chân (đơn vị ngang trên một đơn vị dọc) dưới mức này là chân đứng.
const R_VERTICAL_SLOPE: f64 = 0.12;
// Các ngưỡng sau tính theo bề rộng nét, chỉnh trên tập dev anatomy5 (không đụng tập kín).
const R_BOW: f64 = 0.075;
const R_END_INWARD: f64 = 0.3;
const R_END_SPUR: f64 = 0.8;
const R_END_FOOT: f64 = 0.3;
const Y_TURN: f64 = 0.25;

fn done(code: &'static str) -> Out {
    Ok((Some(code), None))
}

struct Piece {
    cells: Vec<(usize, usize)>,
    outer: bool,
}

/// Các thành phần liên thông (4 hướng) của những ô có `ink == want`, trên lưới `n×n` có viền trắng.
fn pieces(ink: &[bool], n: usize, want: bool) -> Vec<Piece> {
    let mut seen = vec![false; n * n];
    let mut out = Vec::new();
    for start in 0..n * n {
        if ink[start] != want || seen[start] {
            continue;
        }
        let (mut stack, mut cells, mut outer) = (vec![start], Vec::new(), false);
        seen[start] = true;
        while let Some(i) = stack.pop() {
            let (r, c) = (i / n, i % n);
            outer |= r == 0 || c == 0 || r == n - 1 || c == n - 1;
            cells.push((r, c));
            for j in [(r > 0).then(|| i - n), (r + 1 < n).then(|| i + n), (c > 0).then(|| i - 1), (c + 1 < n).then(|| i + 1)].into_iter().flatten() {
                if ink[j] == want && !seen[j] {
                    seen[j] = true;
                    stack.push(j);
                }
            }
        }
        out.push(Piece { cells, outer });
    }
    out
}

fn raster(g: &GlyphShape) -> (Vec<bool>, usize) {
    let b = g.bbox;
    let (dx, dy) = (b.width() / GRID as f64, b.height() / GRID as f64);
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
    (ink, n)
}

/// Diện tích bao lồi của các ô (tính theo góc ô).
fn hull_area(cells: &[(usize, usize)]) -> f64 {
    let mut pts: Vec<(i64, i64)> = cells.iter().flat_map(|&(r, c)| [(c, r), (c + 1, r), (c, r + 1), (c + 1, r + 1)]).map(|(x, y)| (x as i64, y as i64)).collect();
    pts.sort_unstable();
    pts.dedup();
    let cross = |o: (i64, i64), a: (i64, i64), b: (i64, i64)| (a.0 - o.0) * (b.1 - o.1) - (a.1 - o.1) * (b.0 - o.0);
    let half = |it: &mut dyn Iterator<Item = (i64, i64)>| {
        let mut h: Vec<(i64, i64)> = Vec::new();
        for p in it {
            while h.len() >= 2 && cross(h[h.len() - 2], h[h.len() - 1], p) <= 0 {
                h.pop();
            }
            h.push(p);
        }
        h.pop();
        h
    };
    let mut hull = half(&mut pts.iter().copied());
    hull.extend(half(&mut pts.iter().rev().copied()));
    let twice: i64 = (0..hull.len()).map(|i| {
        let (a, b) = (hull[i], hull[(i + 1) % hull.len()]);
        a.0 * b.1 - b.0 * a.1
    }).sum();
    twice.abs() as f64 / 2.0
}

pub(crate) fn q_tail(g: &GlyphShape) -> Out {
    let (ink, n) = raster(g);
    let total = ink.iter().filter(|v| **v).count().max(1);
    let mut parts: Vec<Piece> = pieces(&ink, n, true).into_iter().filter(|p| p.cells.len() as f64 >= total as f64 * Q_PIECE_MIN).collect();
    let rows = |p: &Piece| p.cells.iter().fold((usize::MAX, 0), |(lo, hi), &(r, _)| (lo.min(r), hi.max(r)));
    // vòng chữ: thành phần cao nhất
    parts.sort_by_key(|p| {
        let (lo, hi) = rows(p);
        std::cmp::Reverse((hi - lo, p.cells.len()))
    });
    let ring = parts.first().ok_or("low_confidence")?;
    let (lo, hi) = rows(ring);
    let quarter = lo + (hi - lo) / 4;
    // đuôi rời: mảnh khác nằm hẳn ở phần dưới. Hai nửa stencil cao ngang nhau không tính.
    if parts[1..].iter().any(|p| rows(p).1 < quarter) {
        return done("detached");
    }
    // lòng chữ: vùng trắng kín đủ lớn, nằm trên phần đáy (vòng xoắn dưới chân không phải lòng)
    let holes: Vec<Piece> = pieces(&ink, n, false).into_iter().filter(|p| !p.outer && p.cells.len() >= GRID * GRID / 250).collect();
    let largest = holes.iter().map(|p| p.cells.len()).max().ok_or("low_confidence")?;
    let counter: Vec<(usize, usize)> = holes.iter()
        .filter(|p| p.cells.len() * 8 >= largest && p.cells.iter().map(|c| c.0).sum::<usize>() / p.cells.len() > quarter)
        .flat_map(|p| p.cells.iter().copied())
        .collect();
    if counter.is_empty() {
        return Err("low_confidence");
    }
    let intrusion = 1.0 - counter.len() as f64 / hull_area(&counter);
    done(if intrusion > Q_INTRUSION { "crossing" } else { "outside" })
}

/// Đường thẳng bình phương tối thiểu `x = k·y + c`.
fn fit(pts: &[(f64, f64)]) -> (f64, f64) {
    let n = pts.len() as f64;
    let (my, mx) = (pts.iter().map(|p| p.0).sum::<f64>() / n, pts.iter().map(|p| p.1).sum::<f64>() / n);
    let var: f64 = pts.iter().map(|p| (p.0 - my).powi(2)).sum();
    let k = if var > 0.0 { pts.iter().map(|p| (p.0 - my) * (p.1 - mx)).sum::<f64>() / var } else { 0.0 };
    (k, mx - k * my)
}

pub(crate) fn r_leg(g: &GlyphShape) -> Out {
    let (y0, h) = (g.bbox.y0, g.bbox.height());
    let height = |i: usize| h * (0.005 + 0.022 * i as f64);
    // thân chân: đoạn mực ngoài cùng bên phải, từ trên chân đế đến chỗ dính bụng chữ
    let mut body: Vec<(f64, f64, f64)> = Vec::new();
    for i in 3..18 {
        let runs = hline(g, y0 + height(i));
        let Some(&(a, b)) = runs.last().filter(|_| runs.len() >= 2) else { break };
        if i > 6 && body.first().is_some_and(|first| b - a > first.2 * 1.5) {
            break;
        }
        body.push((height(i), (a + b) / 2.0, b - a));
    }
    if body.len() < 4 {
        return Err("low_confidence");
    }
    let mut widths: Vec<f64> = body.iter().map(|p| p.2).collect();
    widths.sort_by(f64::total_cmp);
    let width = widths[widths.len() / 2];
    if width <= 0.0 {
        return Err("low_confidence");
    }
    let pts: Vec<(f64, f64)> = body.iter().map(|p| (p.0, p.1)).collect();
    // chân đứng: nửa dưới gần như thẳng đứng (khúc vai phía trên được phép cong)
    if fit(&pts[..(pts.len() / 2).max(3)]).0.abs() < R_VERTICAL_SLOPE {
        return done("vertical");
    }
    let (k, c) = fit(&pts);
    let bow = pts.iter().map(|p| (p.1 - (k * p.0 + c)).abs() / width).fold(0.0, f64::max);
    // đầu cuối so với mép ngoại suy: `inward` = mép trong lùi ra ngoài, `outward`/`left` = phình phải/trái
    let (mut inward, mut left, mut outward) = (f64::MIN, f64::MIN, f64::MIN);
    for i in 0..3 {
        let Some(&(a, b)) = hline(g, y0 + height(i)).last() else { continue };
        let mid = k * height(i) + c;
        inward = inward.max((a - (mid - width / 2.0)) / width);
        left = left.max((mid - width / 2.0 - a) / width);
        outward = outward.max((b - (mid + width / 2.0)) / width);
    }
    // chân đế phình hai bên không phải đổi hướng; hất một bên về phải, hay mép trong chạy theo, thì có
    let turned = inward > R_END_INWARD || (outward > R_END_SPUR && left < R_END_FOOT);
    done(if bow > R_BOW || turned { "curved" } else { "straight" })
}

pub(crate) fn y_tail(g: &GlyphShape, x_height: f64) -> Out {
    let depth = -g.bbox.y0;
    if x_height <= 0.0 || depth < x_height * 0.15 {
        return Err(NOT_APPLICABLE);
    }
    // lấy trọn từ mép trái nhất đến mép phải nhất của lát
    let span = |y: f64| {
        let r = hline(g, y);
        r.first().zip(r.last()).map(|(a, b)| (a.0, b.1))
    };
    // hướng nét lấy ngay dưới đường chân chữ, trước khi móc bắt đầu
    let (top, bottom) = (-depth * 0.03, -depth * 0.23);
    let (a, b) = (span(top).ok_or("low_confidence")?, span(bottom).ok_or("low_confidence")?);
    let mid = |r: (f64, f64)| (r.0 + r.1) / 2.0;
    let width = a.1 - a.0;
    if width <= 0.0 {
        return Err("low_confidence");
    }
    let per_unit = (mid(b) - mid(a)) / (bottom - top);
    // không đọc lát sát đáy: chân đế mỏng không phải đổi hướng
    let turn = [0.89, 0.79, 0.69]
        .into_iter()
        .filter_map(|f| {
            let y = -depth * f;
            span(y).map(|r| (mid(r) - (mid(a) + per_unit * (y - top))) / width)
        })
        .fold(0.0_f64, |m, v| if v.abs() > m.abs() { v } else { m });
    done(if turn.abs() > Y_TURN { "curved" } else { "straight" })
}

#[cfg(test)]
mod tests {
    use super::*;
    use kurbo::{BezPath, Shape};

    fn shape(polys: &[&[(f64, f64)]]) -> GlyphShape {
        let mut path = BezPath::new();
        for p in polys {
            path.move_to(p[0]);
            for q in &p[1..] {
                path.line_to(*q);
            }
            path.close_path();
        }
        let bbox = path.bounding_box();
        GlyphShape { path, bbox, adv: bbox.x1 }
    }

    // vòng vuông: viền ngoài ngược chiều kim đồng hồ, lòng thuận chiều
    const OUTER: &[(f64, f64)] = &[(0.0, 0.0), (700.0, 0.0), (700.0, 700.0), (0.0, 700.0)];
    const COUNTER: &[(f64, f64)] = &[(120.0, 120.0), (120.0, 580.0), (580.0, 580.0), (580.0, 120.0)];

    #[test]
    fn q_tail_entering_the_counter_is_crossing() {
        let partial: &[(f64, f64)] = &[(640.0, -100.0), (740.0, -100.0), (450.0, 300.0), (350.0, 300.0)];
        assert_eq!(q_tail(&shape(&[OUTER, COUNTER, partial])), Ok((Some("crossing"), None)));
        // gạch xuyên hẳn qua lòng, chia lòng làm hai
        let through: &[(f64, f64)] = &[(300.0, -100.0), (400.0, -100.0), (400.0, 640.0), (300.0, 640.0)];
        assert_eq!(q_tail(&shape(&[OUTER, COUNTER, through])), Ok((Some("crossing"), None)));
        let below: &[(f64, f64)] = &[(500.0, -150.0), (620.0, -150.0), (520.0, 60.0), (400.0, 60.0)];
        assert_eq!(q_tail(&shape(&[OUTER, COUNTER, below])), Ok((Some("outside"), None)));
    }

    #[test]
    fn q_split_into_stencil_halves_is_not_called_detached() {
        let left: &[(f64, f64)] = &[(0.0, 0.0), (300.0, 0.0), (300.0, 120.0), (120.0, 120.0), (120.0, 580.0), (300.0, 580.0), (300.0, 700.0), (0.0, 700.0)];
        let right: &[(f64, f64)] = &[(400.0, 0.0), (700.0, 0.0), (700.0, 700.0), (400.0, 700.0), (400.0, 580.0), (580.0, 580.0), (580.0, 120.0), (400.0, 120.0)];
        assert_eq!(q_tail(&shape(&[left, right])), Err("low_confidence"));
    }

    // thân + gạch nối + chân chéo; hàng ngang thấp nhất của chân ở x 450..550
    const STEM: &[(f64, f64)] = &[(0.0, 0.0), (100.0, 0.0), (100.0, 700.0), (0.0, 700.0)];
    const BAR: &[(f64, f64)] = &[(90.0, 320.0), (320.0, 320.0), (320.0, 700.0), (90.0, 700.0)];
    const LEG: &[(f64, f64)] = &[(450.0, 0.0), (550.0, 0.0), (330.0, 350.0), (230.0, 350.0)];

    #[test]
    fn r_leg_with_symmetric_foot_or_plain_cut_is_straight_and_a_flick_is_curved() {
        assert_eq!(r_leg(&shape(&[STEM, BAR, LEG])), Ok((Some("straight"), None)));
        let serif: &[(f64, f64)] = &[(390.0, 0.0), (610.0, 0.0), (610.0, 25.0), (390.0, 25.0)];
        assert_eq!(r_leg(&shape(&[STEM, BAR, LEG, serif])), Ok((Some("straight"), None)));
        // đầu cuối quay ngang rồi hất lên
        let flick: &[(f64, f64)] = &[(480.0, 0.0), (700.0, 0.0), (700.0, 110.0), (660.0, 110.0), (640.0, 60.0), (500.0, 60.0)];
        assert_eq!(r_leg(&shape(&[STEM, BAR, LEG, flick])), Ok((Some("curved"), None)));
        let upright: &[(f64, f64)] = &[(260.0, 0.0), (360.0, 0.0), (360.0, 350.0), (260.0, 350.0)];
        assert_eq!(r_leg(&shape(&[STEM, BAR, upright])), Ok((Some("vertical"), None)));
    }

    // hai nhánh chữ y, x-height 500, đuôi thẳng cắt ngang ở y = -200 (x 20..120)
    const ARM: &[(f64, f64)] = &[(200.0, 0.0), (300.0, 0.0), (100.0, 500.0), (0.0, 500.0)];
    const DESC: &[(f64, f64)] = &[(20.0, -200.0), (120.0, -200.0), (400.0, 500.0), (300.0, 500.0)];

    #[test]
    fn y_descender_that_keeps_its_direction_is_straight_and_a_turned_end_is_curved() {
        assert_eq!(y_tail(&shape(&[ARM, DESC]), 500.0), Ok((Some("straight"), None)));
        let serif: &[(f64, f64)] = &[(-40.0, -200.0), (180.0, -200.0), (180.0, -175.0), (-40.0, -175.0)];
        assert_eq!(y_tail(&shape(&[ARM, DESC, serif]), 500.0), Ok((Some("straight"), None)));
        let hook: &[(f64, f64)] = &[(-130.0, -200.0), (60.0, -200.0), (60.0, -120.0), (-130.0, -120.0)];
        assert_eq!(y_tail(&shape(&[ARM, DESC, hook]), 500.0), Ok((Some("curved"), None)));
        // không có phần dưới đường chân chữ
        assert_eq!(y_tail(&shape(&[ARM]), 500.0), Err(crate::anatomy2::NOT_APPLICABLE));
    }
}
