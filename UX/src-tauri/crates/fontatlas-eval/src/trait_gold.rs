//! Chấm đặc trưng giải phẫu (anatomy2, SPEC mục 5): đúng trong số máy trả lời, recall từng lớp, tỉ lệ có trả lời.
//! Ngưỡng ship: đúng ≥ 90%, mỗi lớp recall ≥ 80%, trả lời ≥ 80% số face người chấm thấy áp dụng được.
use std::collections::BTreeMap;

use fontatlas_preview::{GrayLine, LineOpts, render_text};

/// Đặc trưng phân lớp của đợt 1 (số liên tục chấm riêng bằng đo tay).
pub const CATEGORICAL: &[&str] = &[
    "four_top", "zero_style", "figures_default", "cap_i_bars", "vi_mark_collision", "one_flag", "seven_bar", "m_legs", "dot_shape",
    "apex_a", "apex_m", "apex_v", "apex_w",
];

/// Cỡ chữ ảnh mẫu (1 em = ngần này điểm ảnh).
const SAMPLE_PX: f32 = 200.0;

/// Chữ cần nhìn để chấm một đặc trưng; mỗi phần tử là một dòng.
// apex: kèm `H` để thấy đỉnh có vượt cap-height/baseline không
fn sample_lines(trait_id: &str) -> &'static [&'static str] {
    match trait_id {
        "four_top" => &["4"],
        "zero_style" => &["0 O"],
        "figures_default" => &["Hx0123456789"],
        "cap_i_bars" => &["H I l"],
        // hai dòng cách nhau đúng 1 em: thấy được dấu đụng đuôi chữ dòng trên
        "vi_mark_collision" => &["pgypgy", "bh ắếổ"],
        "one_flag" => &["1"],
        "seven_bar" => &["7"],
        "m_legs" => &["M"],
        "dot_shape" => &["i j ."],
        "apex_a" => &["H A"],
        "apex_m" => &["H M"],
        "apex_v" => &["H V"],
        "apex_w" => &["H W"],
        _ => &[],
    }
}

/// Ảnh xám để người chấm nhìn; `None` khi font không vẽ được chữ nào.
pub fn sample_image(face: &fontatlas_core::Face<'_>, trait_id: &str) -> Option<GrayLine> {
    let lines: Vec<(usize, GrayLine)> = sample_lines(trait_id)
        .iter()
        .enumerate()
        .filter_map(|(i, text)| render_text(face, text, SAMPLE_PX, &LineOpts::default()).ok().map(|g| (i, g)))
        .collect();
    // vị trí mép trên mỗi dòng so với baseline dòng đầu
    let top = |i: usize, g: &GrayLine| (i as f32 * SAMPLE_PX - g.baseline).round() as i64;
    let min = lines.iter().map(|(i, g)| top(*i, g)).min()?;
    let max = lines.iter().map(|(i, g)| top(*i, g) + i64::from(g.height)).max()?;
    let pad = 16u32;
    let width = lines.iter().map(|(_, g)| g.width).max()? + 2 * pad;
    let height = (max - min) as u32 + 2 * pad;
    let mut pixels = vec![255u8; width as usize * height as usize];
    for (i, g) in &lines {
        let y0 = (top(*i, g) - min) as usize + pad as usize;
        for (y, row) in g.pixels.chunks_exact(g.width as usize).enumerate() {
            let start = (y0 + y) * width as usize + pad as usize;
            for (dst, &src) in pixels[start..start + row.len()].iter_mut().zip(row) {
                *dst = (*dst).min(src);
            }
        }
    }
    Some(GrayLine { width, height, pixels, baseline: pad as f32 - min as f32, missing: lines.iter().map(|(_, g)| g.missing).sum() })
}

/// Cỡ chữ ảnh crop đỉnh (giới hạn trên của `render_text`).
const APEX_PX: f32 = 512.0;

/// Crop đỉnh (`top`: A, M) hoặc đáy (V, W) ở 512 px/em, vị trí đo chuẩn như engine. Một vạch nét đứt xám đánh dấu mốc:
/// cap-height của `H` (A, M) hoặc baseline (V, W). Dải cắt: 7% cap ngoài mốc … 17% cap vào trong; chiều ngang = mực trong dải + lề.
/// `None` khi thiếu `H` hoặc chữ cần chấm, hoặc dải không có mực.
pub fn apex_crop(face: &fontatlas_core::Face<'_>, ch: char, top: bool) -> Option<GrayLine> {
    let opts = LineOpts { location: fontatlas_core::standard_location(face.font()), ..LineOpts::default() };
    let render = |c: char| render_text(face, &c.to_string(), APEX_PX, &opts).ok().filter(|g| g.missing == 0);
    let (h, g) = (render('H')?, render(ch)?);
    let ink = |l: &GrayLine, y: usize| l.pixels[y * l.width as usize..(y + 1) * l.width as usize].iter().any(|&p| p < 128);
    // cap-height = hàng mực trên cùng của H, tính theo baseline của H (đơn vị: điểm ảnh phía trên baseline)
    let h_top = (0..h.height as usize).find(|&y| ink(&h, y))?;
    let cap = (h.baseline - h_top as f32).round();
    if cap < 50.0 {
        return None;
    }
    let up_to_row = |up: f32| (g.baseline - up).round() as i64;
    let (mark, a, b) = if top { (cap, cap + 0.07 * cap, cap - 0.17 * cap) } else { (0.0, 0.17 * cap, -0.07 * cap) };
    let (r0, r1) = (up_to_row(a).max(0), (up_to_row(b) + 1).min(g.height as i64));
    if r1 <= r0 {
        return None;
    }
    let w = g.width as usize;
    let cols: Vec<usize> = (0..w).filter(|&x| (r0..r1).any(|y| g.pixels[y as usize * w + x] < 200)).collect();
    let (c0, c1) = (cols.first()?.saturating_sub(24), (cols.last()? + 25).min(w));
    let (cw, ch_) = (c1 - c0, (r1 - r0) as usize);
    let mut pixels = vec![255u8; cw * ch_];
    for y in 0..ch_ {
        pixels[y * cw..(y + 1) * cw].copy_from_slice(&g.pixels[(r0 as usize + y) * w + c0..(r0 as usize + y) * w + c1]);
    }
    let mark_row = up_to_row(mark) - r0;
    if (0..ch_ as i64).contains(&mark_row) {
        for x in (0..cw).filter(|x| x % 12 < 7) {
            let p = &mut pixels[mark_row as usize * cw + x];
            *p = (*p).min(150);
        }
    }
    Some(GrayLine { width: cw as u32, height: ch_ as u32, pixels, baseline: (g.baseline - r0 as f32), missing: 0 })
}

/// Nhãn người chấm không tính vào mẫu.
fn excluded(label: &str) -> bool {
    matches!(label, "" | "unclear" | "not_applicable")
}

#[derive(Debug, Clone, PartialEq)]
pub struct TraitScore {
    pub applicable: usize,
    pub answered: usize,
    pub correct: usize,
    /// lớp (theo nhãn) → (đúng, số mẫu có nhãn lớp đó, kể cả máy không trả lời)
    pub per_class: BTreeMap<String, (usize, usize)>,
}

impl TraitScore {
    pub fn accuracy(&self) -> f64 {
        ratio(self.correct, self.answered)
    }
    pub fn answered_rate(&self) -> f64 {
        ratio(self.answered, self.applicable)
    }
    pub fn min_recall(&self) -> f64 {
        self.per_class.values().map(|&(c, n)| ratio(c, n)).fold(1.0, f64::min)
    }
    pub fn ships(&self) -> bool {
        self.applicable > 0 && self.accuracy() >= 0.9 && self.min_recall() >= 0.8 && self.answered_rate() >= 0.8
    }
}

fn ratio(a: usize, b: usize) -> f64 {
    if b == 0 { 0.0 } else { a as f64 / b as f64 }
}

/// Cận dưới Wilson 95%.
pub fn wilson_low(correct: usize, n: usize) -> f64 {
    if n == 0 {
        return 0.0;
    }
    let (n, p, z) = (n as f64, ratio(correct, n), 1.96f64);
    (p + z * z / (2.0 * n) - z * (p * (1.0 - p) / n + z * z / (4.0 * n * n)).sqrt()) / (1.0 + z * z / n)
}

/// `rows`: (trait_id, mã máy đoán hoặc None, nhãn người).
pub fn score<'a>(rows: impl IntoIterator<Item = (&'a str, Option<&'a str>, &'a str)>) -> BTreeMap<String, TraitScore> {
    let mut out: BTreeMap<String, TraitScore> = BTreeMap::new();
    for (id, predicted, label) in rows {
        if excluded(label) {
            continue;
        }
        let s = out.entry(id.to_string()).or_insert_with(|| TraitScore { applicable: 0, answered: 0, correct: 0, per_class: BTreeMap::new() });
        let hit = predicted == Some(label);
        s.applicable += 1;
        s.answered += usize::from(predicted.is_some());
        s.correct += usize::from(hit);
        let c = s.per_class.entry(label.to_string()).or_default();
        c.0 += usize::from(hit);
        c.1 += 1;
    }
    out
}

/// Một chữ cái cỡ lớn ở vị trí đo chuẩn như engine, có lề; `None` khi font thiếu chữ hoặc chữ không có mực.
pub fn letter_image(face: &fontatlas_core::Face<'_>, ch: char) -> Option<GrayLine> {
    let opts = LineOpts { location: fontatlas_core::standard_location(face.font()), ..LineOpts::default() };
    let g = render_text(face, &ch.to_string(), LETTER_PX, &opts).ok().filter(|g| g.missing == 0 && g.pixels.iter().any(|&p| p < 128))?;
    let pad = 24u32;
    let (width, height) = (g.width + 2 * pad, g.height + 2 * pad);
    let mut pixels = vec![255u8; width as usize * height as usize];
    for (y, row) in g.pixels.chunks_exact(g.width as usize).enumerate() {
        let start = (y + pad as usize) * width as usize + pad as usize;
        pixels[start..start + row.len()].copy_from_slice(row);
    }
    Some(GrayLine { width, height, pixels, baseline: g.baseline + pad as f32, missing: 0 })
}

const LETTER_PX: f32 = 360.0;

const CELL_W: usize = 300;
const CELL_H: usize = 340;
const NUM_H: usize = 40;
/// Số ô mỗi trang phiếu ghép.
pub const PAGE_CELLS: usize = 20;
const PAGE_COLS: usize = 5;

/// Ghép tối đa `PAGE_CELLS` ảnh thành một trang; mỗi ô có số dòng phiếu (`number`) ở trên và viền xám.
pub fn contact_page(cells: &[(&GrayLine, Option<&GrayLine>)]) -> GrayLine {
    let (width, height) = (CELL_W * PAGE_COLS, CELL_H * PAGE_CELLS.div_ceil(PAGE_COLS));
    let mut pixels = vec![255u8; width * height];
    // thu nhỏ vừa ô (không phóng to), canh giữa; lấy mẫu điểm gần nhất
    let mut paste = |g: &GrayLine, x0: usize, y0: usize, w: usize, h: usize| {
        let (gw, gh) = (g.width as usize, g.height as usize);
        let k = (w as f32 / gw as f32).min(h as f32 / gh as f32).min(1.0);
        let (dw, dh) = ((gw as f32 * k) as usize, (gh as f32 * k) as usize);
        for y in 0..dh {
            for x in 0..dw {
                let src = g.pixels[((y as f32 / k) as usize).min(gh - 1) * gw + ((x as f32 / k) as usize).min(gw - 1)];
                pixels[(y0 + (h - dh) / 2 + y) * width + x0 + (w - dw) / 2 + x] = src;
            }
        }
    };
    for (i, (image, number)) in cells.iter().take(PAGE_CELLS).enumerate() {
        let (x0, y0) = (i % PAGE_COLS * CELL_W, i / PAGE_COLS * CELL_H);
        if let Some(n) = number {
            paste(n, x0 + 4, y0 + 4, CELL_W - 8, NUM_H - 4);
        }
        paste(image, x0 + 4, y0 + NUM_H, CELL_W - 8, CELL_H - NUM_H - 4);
    }
    for y in 0..height {
        for x in 0..width {
            if x % CELL_W == 0 || y % CELL_H == 0 {
                pixels[y * width + x] = 160;
            }
        }
    }
    GrayLine { width: width as u32, height: height as u32, pixels, baseline: 0.0, missing: 0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn letter_image_has_ink_inside_a_white_margin() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../fontatlas-core/tests/fixtures");
        let file = fontatlas_core::FontFile::open(&dir.join("roboto.ttf")).unwrap();
        let faces = file.faces().unwrap();
        let g = letter_image(&faces[0], 'g').expect("ảnh g");
        assert!(g.pixels.iter().any(|&p| p < 128));
        assert!(g.pixels[..g.width as usize].iter().all(|&p| p == 255), "lề trên trắng");
        assert!(letter_image(&faces[0], '\u{10FFFD}').is_none());
        let page = contact_page(&[(&g, None)]);
        assert_eq!((page.width, page.height), (1500, 1360));
        assert!(page.pixels.iter().any(|&p| p < 128));
    }

    #[test]
    fn apex_crop_is_a_thin_band_with_a_dashed_reference_line_and_none_for_missing_glyphs() {
        use fontatlas_core::FontFile;
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../fontatlas-core/tests/fixtures");
        let file = FontFile::open(&dir.join("libre_baskerville.ttf")).unwrap();
        let faces = file.faces().unwrap();
        for (ch, top) in [('A', true), ('V', false)] {
            let g = apex_crop(&faces[0], ch, top).expect("crop");
            // dải ≈ 24% cap (cap ≈ 0,7 em × 512 px): thấp hơn 150 px, rộng hơn cao
            assert!((40..150).contains(&g.height) && g.width > g.height / 2, "{ch}: {}x{}", g.width, g.height);
            // có đúng một hàng chứa vạch nét đứt xám (150) dài gần hết bề ngang
            let dashed = g.pixels.chunks_exact(g.width as usize).filter(|r| r.iter().filter(|&&p| p == 150).count() > g.width as usize / 3).count();
            assert_eq!(dashed, 1, "{ch}");
        }
        // chữ không có trong font (Hán) → không có ảnh, không panic
        assert!(apex_crop(&faces[0], '\u{4e2d}', true).is_none());
    }

    #[test]
    fn apex_samples_show_a_flat_capital_to_judge_overshoot_against() {
        for id in ["apex_a", "apex_m", "apex_v", "apex_w"] {
            assert!(sample_lines(id)[0].starts_with("H "), "{id}");
        }
    }

    #[test]
    fn counts_accuracy_over_answered_and_recall_over_every_labelled_sample() {
        let rows = [
            ("z", Some("plain"), "plain"),
            ("z", Some("plain"), "plain"),
            ("z", Some("plain"), "dotted"),
            ("z", None, "dotted"),
            ("z", Some("plain"), "unclear"),
        ];
        let s = &score(rows)["z"];
        assert_eq!((s.applicable, s.answered, s.correct), (4, 3, 2));
        assert!((s.accuracy() - 2.0 / 3.0).abs() < 1e-9 && (s.answered_rate() - 0.75).abs() < 1e-9);
        assert_eq!(s.min_recall(), 0.0, "đoán toàn lớp đa số bị lộ ở recall");
        assert!(!s.ships());
        assert!((0.79..0.81).contains(&wilson_low(54, 60)));
    }
}
