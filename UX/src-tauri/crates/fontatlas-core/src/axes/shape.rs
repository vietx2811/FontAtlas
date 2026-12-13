//! Trục hình dáng đo trực tiếp từ outline: Round–Angular, Craft, Ornament. Hàm thuần trên `BezPath`.
use kurbo::{BezPath, ParamCurve, ParamCurveArclen, PathSeg, Point, Vec2};

/// Góc nối lớn hơn mức này (radian) tính là góc sắc; nhỏ hơn là nối mượt.
const CORNER_RAD: f64 = 20.0 * std::f64::consts::PI / 180.0;
/// Góc quay nhỏ hơn mức này coi như thẳng (nhiễu làm tròn toạ độ) khi đếm đổi chiều uốn.
const BEND_NOISE_RAD: f64 = 2.0 * std::f64::consts::PI / 180.0;
/// Số mẫu tiếp tuyến trên mỗi đoạn cong.
const SAMPLES: usize = 8;

/// Góc có dấu từ `a` sang `b`, trong (−π, π].
fn angle(a: Vec2, b: Vec2) -> f64 {
    a.cross(b).atan2(a.dot(b))
}

/// Tiếp tuyến tại t (sai phân, bền với điểm điều khiển trùng đầu mút); `None` khi đoạn suy biến.
fn tangent(s: &PathSeg, t: f64) -> Option<Vec2> {
    let (t0, t1) = ((t - 1e-4).max(0.0), (t + 1e-4).min(1.0));
    let d = s.eval(t1) - s.eval(t0);
    (d.hypot() > 1e-9).then_some(d)
}

/// Các contour thành danh sách đoạn (bỏ đoạn dài ~0), luôn khép kín.
fn contours(path: &BezPath) -> Vec<Vec<PathSeg>> {
    let mut out: Vec<Vec<PathSeg>> = Vec::new();
    let mut cur: Vec<PathSeg> = Vec::new();
    let mut close = |cur: &mut Vec<PathSeg>| {
        if let (Some(first), Some(last)) = (cur.first().copied(), cur.last().copied()) {
            let (a, b): (Point, Point) = (last.end(), first.start());
            if (a - b).hypot() > 1e-6 {
                cur.push(PathSeg::Line(kurbo::Line::new(a, b)));
            }
            out.push(std::mem::take(cur));
        }
    };
    let mut start = Point::ZERO;
    let mut at = Point::ZERO;
    for el in path.elements() {
        use kurbo::PathEl::*;
        let seg = match *el {
            MoveTo(p) => {
                close(&mut cur);
                start = p;
                at = p;
                continue;
            }
            LineTo(p) => PathSeg::Line(kurbo::Line::new(at, p)),
            QuadTo(c, p) => PathSeg::Quad(kurbo::QuadBez::new(at, c, p)),
            CurveTo(c1, c2, p) => PathSeg::Cubic(kurbo::CubicBez::new(at, c1, c2, p)),
            ClosePath => {
                close(&mut cur);
                at = start;
                continue;
            }
        };
        at = seg.end();
        if seg.arclen(0.1) > 1e-3 {
            cur.push(seg);
        }
    }
    close(&mut cur);
    out
}

/// Góc quay theo dấu trong từng đoạn (mỗi mẫu một bước) và tại mỗi mối nối.
fn turns(c: &[PathSeg]) -> (Vec<f64>, Vec<f64>) {
    let (mut inner, mut joints) = (Vec::new(), Vec::new());
    for (i, s) in c.iter().enumerate() {
        let ts: Vec<Vec2> = (0..=SAMPLES).filter_map(|k| tangent(s, k as f64 / SAMPLES as f64)).collect();
        inner.extend(ts.windows(2).map(|w| angle(w[0], w[1])));
        let next = &c[(i + 1) % c.len()];
        if let (Some(&a), Some(b)) = (ts.last(), tangent(next, 0.0)) {
            joints.push(angle(a, b));
        }
    }
    (inner, joints)
}

/// Tỉ lệ góc quay "mượt" trên tổng góc quay: tròn ≈ 1, vuông sắc ≈ 0. Trung bình theo từng path (glyph).
pub fn roundness(paths: &[BezPath]) -> Option<f64> {
    let per: Vec<f64> = paths
        .iter()
        .filter_map(|p| {
            let (mut smooth, mut sharp) = (0.0f64, 0.0f64);
            for c in contours(p) {
                let (inner, joints) = turns(&c);
                smooth += inner.iter().map(|a| a.abs()).sum::<f64>();
                for j in joints {
                    if j.abs() > CORNER_RAD { sharp += j.abs() } else { smooth += j.abs() }
                }
            }
            (smooth + sharp > 0.0).then(|| smooth / (smooth + sharp))
        })
        .collect();
    (!per.is_empty()).then(|| per.iter().sum::<f64>() / per.len() as f64)
}

/// Số lần đổi chiều uốn trên mỗi em chu vi. Chỉ tính đổi chiều giữa các đoạn cong nối mượt (góc sắc đặt lại chiều).
pub fn inflections_per_em(paths: &[BezPath], upm: f64) -> Option<f64> {
    if upm <= 0.0 {
        return None;
    }
    let (mut flips, mut len) = (0usize, 0.0f64);
    for p in paths {
        for c in contours(p) {
            len += c.iter().map(|s| s.arclen(0.1)).sum::<f64>();
            let mut sign = 0.0f64;
            let mut first = 0.0f64;
            for (i, s) in c.iter().enumerate() {
                let ts: Vec<Vec2> = (0..=SAMPLES).filter_map(|k| tangent(s, k as f64 / SAMPLES as f64)).collect();
                for w in ts.windows(2) {
                    let a = angle(w[0], w[1]);
                    if a.abs() > BEND_NOISE_RAD {
                        let now = a.signum();
                        if sign != 0.0 && now != sign {
                            flips += 1;
                        }
                        if first == 0.0 {
                            first = now;
                        }
                        sign = now;
                    }
                }
                let next = &c[(i + 1) % c.len()];
                if let (Some(&a), Some(b)) = (ts.last(), tangent(next, 0.0))
                    && angle(a, b).abs() > CORNER_RAD
                {
                    sign = 0.0;
                }
            }
            // vòng kín: so chiều cuối với chiều đầu khi mối nối cuối mượt
            if sign != 0.0 && first != 0.0 && sign != first {
                flips += 1;
            }
        }
    }
    (len > 0.0).then(|| flips as f64 / (len / upm))
}

/// Đa tuyến (đã làm phẳng) của một contour.
fn flatten(c: &[PathSeg]) -> Vec<Point> {
    let mut p = BezPath::new();
    if let Some(f) = c.first() {
        p.move_to(f.start());
    }
    for s in c {
        p.push(s.as_path_el());
    }
    let mut out = Vec::new();
    kurbo::flatten(p, 1.0, |el| match el {
        kurbo::PathEl::MoveTo(q) | kurbo::PathEl::LineTo(q) => out.push(q),
        _ => {}
    });
    out
}

/// Hai đoạn thẳng cắt nhau (kể cả chạm chéo).
fn cross_segments(a: Point, b: Point, c: Point, d: Point) -> bool {
    let o = |p: Point, q: Point, r: Point| (q - p).cross(r - p);
    let (d1, d2, d3, d4) = (o(c, d, a), o(c, d, b), o(a, b, c), o(a, b, d));
    d1 * d2 < 0.0 && d3 * d4 < 0.0
}

/// Số khối của một glyph: các contour có biên cắt nhau (nét dựng chồng lên nhau) tính là một.
fn blobs(path: &BezPath) -> usize {
    let lines: Vec<Vec<Point>> = contours(path).iter().map(|c| flatten(c)).collect();
    let mut parent: Vec<usize> = (0..lines.len()).collect();
    fn root(p: &mut [usize], mut i: usize) -> usize {
        while p[i] != i {
            i = p[i];
        }
        i
    }
    for i in 0..lines.len() {
        for j in i + 1..lines.len() {
            if lines[i].windows(2).any(|x| lines[j].windows(2).any(|y| cross_segments(x[0], x[1], y[0], y[1]))) {
                let (a, b) = (root(&mut parent, i), root(&mut parent, j));
                parent[a] = b;
            }
        }
    }
    (0..lines.len()).filter(|&i| root(&mut parent, i) == i).count()
}

/// Số contour dư so với kỳ vọng, trung bình theo glyph (inline, hoa văn, outline kép).
pub fn extra_contours(glyphs: &[(BezPath, usize)]) -> Option<f64> {
    let per: Vec<f64> = glyphs.iter().map(|(p, want)| blobs(p).saturating_sub(*want) as f64).collect();
    (!per.is_empty()).then(|| per.iter().sum::<f64>() / per.len() as f64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use kurbo::{Circle, Point, Rect, RoundedRect, Shape};

    fn circle() -> BezPath {
        Circle::new((500.0, 500.0), 400.0).to_path(0.1)
    }
    fn square() -> BezPath {
        Rect::new(100.0, 100.0, 900.0, 900.0).to_path(0.1)
    }
    /// Đường lượn sóng khép kín (đổi chiều uốn nhiều lần).
    fn wavy(waves: usize) -> BezPath {
        let mut p = BezPath::new();
        p.move_to((0.0, 0.0));
        let step = 1000.0 / waves as f64;
        for i in 0..waves {
            let x = i as f64 * step;
            p.curve_to(Point::new(x + step / 3.0, 80.0), Point::new(x + 2.0 * step / 3.0, -80.0), Point::new(x + step, 0.0));
        }
        p.line_to((1000.0, -300.0));
        p.line_to((0.0, -300.0));
        p.close_path();
        p
    }

    #[test]
    fn roundness_of_circle_and_square() {
        assert!(roundness(&[circle()]).unwrap() > 0.95);
        assert!(roundness(&[square()]).unwrap() < 0.05);
    }

    #[test]
    fn rounded_rect_is_between_but_mostly_smooth() {
        let r = RoundedRect::new(100.0, 100.0, 900.0, 900.0, 200.0).to_path(0.1);
        let v = roundness(&[r]).unwrap();
        assert!(v > 0.9, "{v}");
    }

    #[test]
    fn roundness_averages_shapes_and_rejects_empty() {
        let v = roundness(&[circle(), square()]).unwrap();
        assert!((v - 0.5).abs() < 0.05, "{v}");
        assert!(roundness(&[]).is_none());
        assert!(roundness(&[BezPath::new()]).is_none());
    }

    #[test]
    fn inflections_grow_with_waves_and_are_zero_for_plain_shapes() {
        assert_eq!(inflections_per_em(&[circle()], 1000.0).unwrap(), 0.0);
        assert_eq!(inflections_per_em(&[square()], 1000.0).unwrap(), 0.0);
        let few = inflections_per_em(&[wavy(2)], 1000.0).unwrap();
        let many = inflections_per_em(&[wavy(8)], 1000.0).unwrap();
        assert!(few > 0.0 && many > 2.0 * few, "{few} {many}");
        assert!(inflections_per_em(&[circle()], 0.0).is_none());
    }

    #[test]
    fn extra_contours_counts_only_surplus() {
        let o = {
            let mut p = circle();
            p.extend(Circle::new((500.0, 500.0), 200.0).to_path(0.1));
            p
        };
        let inline = {
            let mut p = o.clone();
            p.extend(Circle::new((500.0, 500.0), 100.0).to_path(0.1));
            p.extend(Circle::new((500.0, 500.0), 50.0).to_path(0.1));
            p
        };
        assert_eq!(extra_contours(&[(o.clone(), 2)]), Some(0.0));
        assert_eq!(extra_contours(&[(inline, 2)]), Some(2.0));
        assert_eq!(extra_contours(&[(o, 2), (square(), 0)]), Some(0.5));
        assert!(extra_contours(&[]).is_none());
        // chữ dựng bằng nét chồng nhau (variable font) là một khối, không phải hoa văn
        let mut h = Rect::new(0.0, 0.0, 100.0, 700.0).to_path(0.1);
        h.extend(Rect::new(400.0, 0.0, 500.0, 700.0).to_path(0.1));
        h.extend(Rect::new(50.0, 300.0, 450.0, 400.0).to_path(0.1));
        assert_eq!(extra_contours(&[(h, 1)]), Some(0.0));
    }
}
