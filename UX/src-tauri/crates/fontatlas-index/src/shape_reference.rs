//! Điểm 0–100 cho trục hình dáng (`shape_*`) theo bảng phân vị cố định, có phiên bản, từ Google Fonts.
use serde::{Deserialize, Serialize};

use crate::reference::MIN_SAMPLES;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ShapeQuantiles {
    pub id: String,
    pub n: u32,
    /// Đúng 101 giá trị (phân vị 0..100), không giảm.
    pub q: Vec<f32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ShapeReference {
    pub version: String,
    pub source: String,
    pub traits_version: String,
    pub quantiles: Vec<ShapeQuantiles>,
}

impl ShapeReference {
    pub fn from_json(s: &str) -> Result<Self, String> {
        let t: ShapeReference = serde_json::from_str(s).map_err(|e| e.to_string())?;
        for q in &t.quantiles {
            if q.q.len() != 101 || !q.q.iter().all(|v| v.is_finite()) || !q.q.windows(2).all(|w| w[0] <= w[1]) {
                return Err(format!("{}: cần 101 giá trị hữu hạn, không giảm", q.id));
            }
        }
        Ok(t)
    }

    pub fn bundled() -> Self {
        match Self::from_json(include_str!("../data/shape-reference-v1.json")) {
            Ok(t) => t,
            Err(e) => panic!("shape-reference-v1.json hỏng: {e}"),
        }
    }

    /// Phần trăm giá trị tham chiếu NHỎ HƠN `v` (0–100): giá trị 0 phổ biến (không hoa văn) cho điểm 0.
    pub fn score(&self, id: &str, v: f32) -> Option<u8> {
        if !v.is_finite() {
            return None;
        }
        let q = self.quantiles.iter().find(|q| q.id == id && q.n >= MIN_SAMPLES)?;
        let below = q.q.partition_point(|x| *x < v);
        Some((below.min(100)) as u8)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn table() -> ShapeReference {
        // 0..100 (đơn vị = điểm), riêng "zeros": 60 giá trị 0 rồi tăng
        let ramp: Vec<f32> = (0..=100).map(|i| i as f32).collect();
        let zeros: Vec<f32> = (0..=100).map(|i| if i <= 60 { 0.0 } else { (i - 60) as f32 }).collect();
        ShapeReference { version: "t".into(), source: "t".into(), traits_version: "t".into(), quantiles: vec![ShapeQuantiles { id: "ramp".into(), n: 500, q: ramp }, ShapeQuantiles { id: "zeros".into(), n: 500, q: zeros }, ShapeQuantiles { id: "few".into(), n: 3, q: (0..=100).map(|i| i as f32).collect() }] }
    }

    #[test]
    fn score_is_the_share_of_reference_strictly_below() {
        let t = table();
        assert_eq!(t.score("ramp", 0.0), Some(0));
        assert_eq!(t.score("ramp", 50.0), Some(50));
        assert_eq!(t.score("ramp", 1000.0), Some(100));
        assert_eq!(t.score("zeros", 0.0), Some(0), "giá trị phổ biến nhất vẫn là 0 điểm");
        assert_eq!(t.score("zeros", 0.5), Some(61));
    }

    #[test]
    fn score_is_none_when_it_cannot_be_trusted() {
        let t = table();
        assert_eq!(t.score("ramp", f32::NAN), None);
        assert_eq!(t.score("unknown", 1.0), None);
        assert_eq!(t.score("few", 1.0), None);
    }

    #[test]
    fn from_json_rejects_bad_tables() {
        let mut t = table();
        t.quantiles[0].q.pop();
        assert!(ShapeReference::from_json(&serde_json::to_string(&t).unwrap()).is_err());
        let mut t = table();
        t.quantiles[0].q.swap(1, 2);
        assert!(ShapeReference::from_json(&serde_json::to_string(&t).unwrap()).is_err());
        assert!(ShapeReference::from_json(&serde_json::to_string(&table()).unwrap()).is_ok());
    }

    #[test]
    fn bundled_table_is_valid_and_matches_the_trait_version() {
        let t = ShapeReference::bundled();
        assert_eq!(t.version, "shape-ref-v1");
        assert_eq!(t.traits_version, fontatlas_core::anatomy2::TRAITS_VERSION);
        for id in ["shape_round", "shape_inflections", "shape_extra_contours"] {
            assert!(t.score(id, 0.0).is_some(), "{id}");
        }
        assert!(t.score("shape_round", 0.95).unwrap() > t.score("shape_round", 0.3).unwrap());
    }
}
