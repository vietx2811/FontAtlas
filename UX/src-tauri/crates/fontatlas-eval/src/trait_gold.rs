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

#[cfg(test)]
mod tests {
    use super::*;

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
