//! Khoảng cách Similar: trục chuẩn hoá theo phân vị, trọng số nhóm, embedding tuỳ chọn.
use serde::{Deserialize, Serialize};

use crate::profile::{AxisId, FaceKey};

/// Số chiều tối thiểu cả hai bên cùng có để so được.
pub const MIN_SHARED_DIMS: usize = 8;
/// Trọng số phần ảnh khi cả hai có embedding. Chọn trên nửa tune của Google Fonts @47d54ca
/// (eval, R@1+R@5 cùng họ tăng đều tới trần: w 0,5 → 67,0/85,6 %; 0,8 → 70,7/89,1 %).
pub const EMBED_WEIGHT: f32 = 0.8;
/// Trần trọng số ảnh: phần trục luôn còn ≥ 1 − MAX_EMBED_WEIGHT.
pub const MAX_EMBED_WEIGHT: f32 = 0.8;

/// Khoảng cách kết hợp: (1 − w)·d_trục + w·(1 − cos)/2.
pub fn combine(d_axis: f32, cos: f32, w: f32) -> f32 {
    (1.0 - w) * d_axis + w * (1.0 - cos) / 2.0
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Group {
    Proportion,
    Weight,
    Structure,
    Detail,
}

impl AxisId {
    pub fn group(self) -> Group {
        match self {
            AxisId::XHeightEm
            | AxisId::XHeightCap
            | AxisId::AscenderEm
            | AxisId::Width
            | AxisId::MeanAdvance
            | AxisId::WidthCv
            | AxisId::Spacing => Group::Proportion,
            AxisId::StemNXh | AxisId::Darkness | AxisId::Contrast => Group::Weight,
            AxisId::Aperture | AxisId::ApertureE | AxisId::StressDeg | AxisId::Counter => {
                Group::Structure
            }
            AxisId::SerifFoot | AxisId::SlantDeg => Group::Detail,
        }
    }
}

/// Tuỳ chọn Similar theo yêu cầu. `embed_weight`: `None` = mặc định của Index; `Some(0.0)` = chỉ trục.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SimilarOptions {
    pub weights: GroupWeights,
    pub embed_weight: Option<f32>,
    pub k: usize,
}

/// Một họ trong kết quả Similar gom theo họ: face đại diện (gần nhất) + mọi face của họ.
#[derive(Debug, Clone, PartialEq)]
pub struct FamilyGroup {
    pub family: String,
    pub representative: SimilarHit,
    /// Mọi face của họ qua bộ lọc (kể cả đại diện), theo thứ tự thư viện.
    pub faces: Vec<FaceKey>,
    pub count: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct GroupWeights {
    pub proportion: f32,
    pub weight: f32,
    pub structure: f32,
    pub detail: f32,
}

impl Default for GroupWeights {
    fn default() -> Self {
        GroupWeights {
            proportion: 1.0,
            weight: 1.0,
            structure: 1.0,
            detail: 1.0,
        }
    }
}

impl GroupWeights {
    pub fn of(&self, g: Group) -> f32 {
        let w = match g {
            Group::Proportion => self.proportion,
            Group::Weight => self.weight,
            Group::Structure => self.structure,
            Group::Detail => self.detail,
        };
        if w.is_finite() && w > 0.0 { w } else { 0.0 }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SimilarSource {
    Axes,
    AxesAndImage,
    /// Chỉ ảnh: font gốc không so được theo trục (chỉ chữ hoa, không Latin…).
    Image,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SimilarHit {
    pub key: FaceKey,
    pub distance: f32,
    pub source: SimilarSource,
    /// "Giống ở": tối đa 3 trục gần nhất (|Δp| ≤ 0,10).
    pub same: Vec<AxisId>,
    /// "Khác ở": tối đa 3 trục xa nhất (|Δp| ≥ 0,25).
    pub differ: Vec<AxisId>,
}

/// d = √(Σ wᵢ (pa−pb)² / Σ wᵢ), wᵢ = trọng số nhóm × conf_a × conf_b; trả (d, số chiều chung).
/// Thiếu chiều chung (< MIN_SHARED_DIMS) hoặc Σw = 0 → None.
pub fn axis_distance(
    pa: &[Option<f32>; 16],
    ca: &[f32; 16],
    pb: &[Option<f32>; 16],
    cb: &[f32; 16],
    w: &GroupWeights,
) -> Option<(f32, usize)> {
    let (mut num, mut den, mut shared) = (0.0f32, 0.0f32, 0usize);
    for (i, axis) in AxisId::ALL.iter().enumerate() {
        if let (Some(x), Some(y)) = (pa[i], pb[i]) {
            shared += 1;
            let wi = w.of(axis.group()) * ca[i] * cb[i];
            num += wi * (x - y) * (x - y);
            den += wi;
        }
    }
    if shared < MIN_SHARED_DIMS || den <= 0.0 {
        return None;
    }
    let d = (num / den).sqrt();
    d.is_finite().then_some((d, shared))
}

/// cos giữa hai embedding; lệch chiều, chuẩn 0 hoặc không hữu hạn → None.
pub fn embed_cos(a: Option<&[f32]>, b: Option<&[f32]>) -> Option<f32> {
    let (a, b) = (a?, b?);
    if a.len() != b.len() || a.is_empty() {
        return None;
    }
    let dot: f32 = a.iter().zip(b).map(|(x, y)| x * y).sum();
    let na = a.iter().map(|x| x * x).sum::<f32>().sqrt();
    let nb = b.iter().map(|x| x * x).sum::<f32>().sqrt();
    if !(na > 0.0 && nb > 0.0) {
        return None;
    }
    let c = dot / (na * nb);
    c.is_finite().then_some(c.clamp(-1.0, 1.0))
}

// ---------------------------------------------------------------------------------------------
// Similar 3 tầng (PLAN2, 2026-12-04). CHƯA nối vào UI/mặc định: chỉ bật sau khi bộ tự động
// (similar_sets) và chấm mù đợt 2 cùng cho thấy có lợi. Hệ số dưới đây là số đoán ban đầu.
// ---------------------------------------------------------------------------------------------

/// Tầng của một đặc điểm trong Similar 3 tầng.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Tier {
    /// Tầng 1 — dáng tổng thể của bản Regular: tỉ lệ, độ đậm, tương phản, trục nhấn, độ tròn (+ ảnh).
    Shape,
    /// Tầng 2 — đặc điểm vừa: độ mở, a/g một hay hai tầng (crossbar, đuôi chờ anatomy2).
    Feature,
    /// Tầng 3 — chân và đầu nét (+ độ nghiêng, vì so trên bản đứng).
    Finish,
}

impl AxisId {
    pub fn tier(self) -> Tier {
        match self {
            AxisId::XHeightEm
            | AxisId::XHeightCap
            | AxisId::AscenderEm
            | AxisId::Width
            | AxisId::MeanAdvance
            | AxisId::WidthCv
            | AxisId::Spacing
            | AxisId::StemNXh
            | AxisId::Darkness
            | AxisId::Contrast
            | AxisId::StressDeg
            | AxisId::Counter => Tier::Shape,
            AxisId::Aperture | AxisId::ApertureE => Tier::Feature,
            AxisId::SerifFoot | AxisId::SlantDeg => Tier::Finish,
        }
    }
}

/// Số chiều tầng 1 tối thiểu cả hai bên cùng có (tầng 1 có 12 trục).
pub const MIN_SHAPE_DIMS: usize = 6;

/// "Gout" Similar cho người dùng. Mỗi chế độ là một bộ hệ số tầng.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SimilarMode {
    /// Giống tổng thể / Overall look (mặc định).
    Overall,
    /// Giống cấu trúc / Similar structure: tỉ lệ + khung chữ nặng hơn, ảnh nhẹ hơn.
    Structure,
    /// Giống chi tiết / Similar details: tầng 2–3 nặng hơn, vẫn chỉ xếp lại trong top-K tầng 1.
    Details,
}

impl SimilarMode {
    pub const ALL: [SimilarMode; 3] = [
        SimilarMode::Overall,
        SimilarMode::Structure,
        SimilarMode::Details,
    ];

    pub fn id(self) -> &'static str {
        match self {
            SimilarMode::Overall => "overall",
            SimilarMode::Structure => "structure",
            SimilarMode::Details => "details",
        }
    }

    pub fn label_vi(self) -> &'static str {
        match self {
            SimilarMode::Overall => "Giống tổng thể",
            SimilarMode::Structure => "Giống cấu trúc",
            SimilarMode::Details => "Giống chi tiết",
        }
    }

    pub fn label_en(self) -> &'static str {
        match self {
            SimilarMode::Overall => "Overall look",
            SimilarMode::Structure => "Similar structure",
            SimilarMode::Details => "Similar details",
        }
    }

    /// Hệ số ban đầu (đoán, PLAN2). Sẽ thay bằng số học từ chấm mù đợt 2.
    pub fn params(self) -> TierParams {
        match self {
            SimilarMode::Overall => TierParams {
                shape_weights: GroupWeights::default(),
                embed_weight: EMBED_WEIGHT,
                top_k: 50,
                feature: 0.35,
                finish: 0.15,
            },
            SimilarMode::Structure => TierParams {
                shape_weights: GroupWeights {
                    proportion: 1.5,
                    weight: 1.0,
                    structure: 1.5,
                    detail: 1.0,
                },
                embed_weight: 0.5,
                top_k: 50,
                feature: 0.5,
                finish: 0.1,
            },
            SimilarMode::Details => TierParams {
                shape_weights: GroupWeights::default(),
                embed_weight: EMBED_WEIGHT,
                top_k: 50,
                feature: 0.7,
                finish: 0.5,
            },
        }
    }
}

/// Hệ số của Similar 3 tầng.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct TierParams {
    /// Trọng số nhóm trong tầng 1 (chỉ áp lên trục thuộc `Tier::Shape`).
    pub shape_weights: GroupWeights,
    /// Trọng số ảnh trong tầng 1 (kẹp vào [0, MAX_EMBED_WEIGHT]).
    pub embed_weight: f32,
    /// Tầng 2–3 chỉ xếp lại trong `top_k` họ đầu của tầng 1 — chi tiết nhỏ không lấn dáng tổng thể.
    pub top_k: usize,
    /// λ₂: hệ số khoảng cách tầng 2.
    pub feature: f32,
    /// λ₃: hệ số khoảng cách tầng 3.
    pub finish: f32,
}

/// Điểm cuối của một ứng viên trong top-K: d₁ + λ₂·d₂ + λ₃·d₃.
pub fn tiered_score(d1: f32, d2: f32, d3: f32, p: &TierParams) -> f32 {
    let l = |x: f32| if x.is_finite() && x > 0.0 { x } else { 0.0 };
    d1 + l(p.feature) * d2 + l(p.finish) * d3
}

/// Khoảng cách RMS có trọng số trên các trục của một tầng: √(Σ wᵢ(pa−pb)² / Σ wᵢ),
/// wᵢ = trọng số nhóm × conf_a × conf_b, chỉ trục `tier`. Ít hơn `min_dims` chiều chung → None.
pub fn tier_axis_distance(
    pa: &[Option<f32>; 16],
    ca: &[f32; 16],
    pb: &[Option<f32>; 16],
    cb: &[f32; 16],
    tier: Tier,
    w: &GroupWeights,
    min_dims: usize,
) -> Option<(f32, usize)> {
    let (mut num, mut den, mut shared) = (0.0f32, 0.0f32, 0usize);
    for (i, axis) in AxisId::ALL.iter().enumerate() {
        if axis.tier() != tier {
            continue;
        }
        if let (Some(x), Some(y)) = (pa[i], pb[i]) {
            shared += 1;
            let wi = w.of(axis.group()) * ca[i] * cb[i];
            num += wi * (x - y) * (x - y);
            den += wi;
        }
    }
    if shared < min_dims.max(1) || den <= 0.0 {
        return None;
    }
    let d = (num / den).sqrt();
    d.is_finite().then_some((d, shared))
}

/// Một thành phần khoảng cách ngoài 16 trục (a/g storeys, đầu nét): (bình phương sai khác ∈ [0,1], trọng số).
pub fn extra_term(
    a: Option<f32>,
    ca: f32,
    b: Option<f32>,
    cb: f32,
    kind: ExtraKind,
) -> Option<(f32, f32)> {
    let (x, y) = (a?, b?);
    if !(x.is_finite() && y.is_finite()) {
        return None;
    }
    let w = ca * cb;
    if w <= 0.0 {
        return None;
    }
    let diff = match kind {
        // Số tầng a/g: 1 hoặc 2 → khác = 1.
        ExtraKind::Storeys => {
            if x.round() == y.round() {
                0.0
            } else {
                1.0
            }
        }
        // Tỉ số dương (đầu nét): sai khác tương đối |x−y| / (|x|+|y|) ∈ [0,1].
        ExtraKind::Ratio => {
            let s = x.abs() + y.abs();
            if s > 0.0 { (x - y).abs() / s } else { 0.0 }
        }
    };
    Some((diff * diff, w))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExtraKind {
    Storeys,
    Ratio,
}

/// Gộp khoảng cách trục của một tầng với các thành phần ngoài: RMS chung theo trọng số.
pub fn merge_terms(axis: Option<(f32, f32)>, extras: &[(f32, f32)]) -> Option<f32> {
    let (mut num, mut den) = (0.0f32, 0.0f32);
    if let Some((sq, w)) = axis {
        num += sq * w;
        den += w;
    }
    for (sq, w) in extras {
        num += sq * w;
        den += w;
    }
    (den > 0.0).then(|| (num / den).sqrt())
}

/// Mức "gần Regular" của một face để làm đại diện họ cho tầng 1 (nhỏ hơn = gần hơn).
/// Face nghiêng bị phạt nặng; VF có dải wght chứa 400 coi như đúng 400.
pub fn regularity(
    weight_class: Option<u16>,
    wght_range: Option<(f32, f32)>,
    italic: bool,
    style: &str,
) -> f32 {
    let w = match (wght_range, weight_class) {
        (Some((lo, hi)), _) if lo <= 400.0 && hi >= 400.0 => 400.0,
        (_, Some(wc)) => f32::from(wc),
        _ => {
            if style.eq_ignore_ascii_case("regular") || style.eq_ignore_ascii_case("book") {
                400.0
            } else {
                // Không biết độ đậm: xếp sau mọi face biết là gần 400.
                550.0
            }
        }
    };
    let named = if style.eq_ignore_ascii_case("regular") {
        0.0
    } else {
        1.0
    };
    (w - 400.0).abs() + if italic { 1000.0 } else { 0.0 } + named
}

/// Các thành phần khoảng cách 3 tầng giữa hai face (eval, chấm mù, giải thích). None = không đo được.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct TierParts {
    /// Khoảng cách trục tầng 1 (chưa trộn ảnh).
    pub shape_axes: Option<f32>,
    /// cos embedding ảnh (int8).
    pub cos: Option<f32>,
    /// d₁ = trộn trục tầng 1 với ảnh theo `embed_weight`.
    pub shape: Option<f32>,
    /// d₂ — độ mở, a/g.
    pub feature: Option<f32>,
    /// d₃ — chân, nghiêng, đầu nét.
    pub finish: Option<f32>,
}
