//! Chấm đặc trưng giải phẫu (anatomy2, SPEC mục 5): đúng trong số máy trả lời, recall từng lớp, tỉ lệ có trả lời.
//! Ngưỡng ship: đúng ≥ 90%, mỗi lớp recall ≥ 80%, trả lời ≥ 80% số face người chấm thấy áp dụng được.
use std::collections::BTreeMap;

/// Đặc trưng phân lớp của đợt 1 (số liên tục chấm riêng bằng đo tay).
pub const CATEGORICAL: &[&str] = &[
    "four_top", "zero_style", "figures_default", "cap_i_bars", "vi_mark_collision", "one_flag", "seven_bar", "m_legs", "dot_shape",
    "apex_a", "apex_m", "apex_v", "apex_w",
];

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
