//! G4: điểm "hợp vai" và "phong cách pair". Hàm thuần trên số đo của analyzer, không I/O.
//!
//! Không có điểm số trong kết quả: chỉ mức `Fit` (good/ok/weak/unknown) cùng mã lý do `Reason { code, params }`
//! (frontend dịch vi/en). Điểm 0..1 chỉ tồn tại nội bộ để quyết định mức. Số đo thiếu thì bỏ tiêu chí đó; thiếu quá
//! nửa trọng số thì `Unknown` (không bao giờ điền mặc định). Mô hình và ngưỡng khởi điểm:
//! `docs/team/research/2026-11-12-g4-role-fit-and-pair-styles.md` (ngưỡng là giả thuyết, cần hiệu chuẩn bằng eval).
use serde::{Deserialize, Serialize};

use crate::classify::Class;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Fit {
    /// Không đủ số đo để kết luận.
    Unknown,
    Weak,
    Ok,
    Good,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Body,
    Caption,
    Heading,
    Display,
    Quote,
    Label,
    Numerals,
    /// Chữ giao diện (nút, menu, bảng): sans dễ đọc cỡ nhỏ, có số tabular, đủ weight.
    Ui,
    /// Chữ mã / dữ liệu cố định độ rộng.
    Mono,
    /// Chữ logo / wordmark: cá tính, đậm.
    Logo,
    /// Chữ nhấn dùng một lần (script/display/viết tay).
    Accent,
}

/// Mã lý do + tham số số, frontend dịch.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Reason {
    pub code: &'static str,
    pub params: Vec<(&'static str, f32)>,
}

impl Reason {
    fn new(code: &'static str) -> Self {
        Reason { code, params: vec![] }
    }
    fn with(code: &'static str, k: &'static str, v: f32) -> Self {
        Reason { code, params: vec![(k, v)] }
    }
}

/// Số đo một face (dựng từ `Anatomy` + phân loại + phủ tiếng Việt). `None` = chưa đo được.
#[derive(Debug, Clone)]
pub struct Traits {
    pub class: Class,
    /// Lớp tốt nhất bộ phân loại đoán khi `class = Uncertain` (Oswald → Sans, Pacifico → Script); dùng khi class chưa chắc.
    pub candidate: Option<Class>,
    pub subclass: Option<String>,
    pub x_height_em: Option<f32>,
    /// x-height ÷ cap-height (≥ 0.95: chữ hoa kiểu Bebas).
    pub x_height_cap: Option<f32>,
    pub aperture: Option<f32>,
    pub aperture_e: Option<f32>,
    pub contrast: Option<f32>,
    pub stem: Option<f32>,
    pub spacing: Option<f32>,
    pub width: Option<f32>,
    pub stress_deg: Option<f32>,
    pub a_storeys: Option<f32>,
    pub g_storeys: Option<f32>,
    /// OS/2 usWeightClass (100–900).
    pub weight_class: Option<u16>,
    /// Độ nghiêng đo được (độ).
    pub slant_deg: Option<f32>,
    /// Số ký tự tiếng Việt còn thiếu.
    pub vi_missing: Option<u32>,
    /// Có số tabular (`tnum`).
    pub has_tnum: Option<bool>,
    /// Họ của face có đủ Regular và Bold (`None` = chưa biết).
    pub family_rb: Option<bool>,
    /// Họ của face có kiểu nghiêng (`None` = chưa biết).
    pub family_italic: Option<bool>,
    /// Xác suất khung xương [dynamic, rational, geometric] (`skeleton`); của bản đại diện họ.
    pub skeleton: Option<[f32; 3]>,
}

impl Traits {
    /// Class hiệu lực: class đã chắc, nếu không thì candidate của bộ phân loại, nếu không thì Uncertain.
    pub fn eff(&self) -> Class {
        if self.class == Class::Uncertain { self.candidate.unwrap_or(Class::Uncertain) } else { self.class }
    }
}

impl Default for Traits {
    fn default() -> Self {
        Traits {
            class: Class::Uncertain,
            candidate: None,
            subclass: None,
            x_height_em: None,
            x_height_cap: None,
            aperture: None,
            aperture_e: None,
            contrast: None,
            stem: None,
            spacing: None,
            width: None,
            stress_deg: None,
            a_storeys: None,
            g_storeys: None,
            weight_class: None,
            slant_deg: None,
            vi_missing: None,
            has_tnum: None,
            family_rb: None,
            family_italic: None,
            skeleton: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct RoleFit {
    pub fit: Fit,
    /// Tối đa 3, đã sắp theo mức quan trọng (cổng trước, rồi tiêu chí kém nhất).
    pub reasons: Vec<Reason>,
}

/// `[lo, hi]` điểm 1; ra ngoài giảm tuyến tính về 0 sau `margin`.
fn band(v: f32, lo: f32, hi: f32, margin: f32) -> f32 {
    let d = if v < lo {
        lo - v
    } else if v > hi {
        v - hi
    } else {
        0.0
    };
    (1.0 - d / margin).clamp(0.0, 1.0)
}

struct Crit {
    code: &'static str,
    weight: f32,
    score: Option<f32>,
    /// Mã khi quá thấp / quá cao (v < lo / v > hi) hoặc chung.
    low: &'static str,
    high: &'static str,
    value: Option<f32>,
    lo: f32,
    /// Lệch XA: ngoài [p1, p99] của chữ đọc (`far_bounds`). Dùng để hạ trần mức (P2/P4), không pha loãng vào trung bình.
    far: bool,
    /// Chỉ tham gia trung bình khi kéo điểm XUỐNG (điểm thấp hơn trung bình của các tiêu chí còn lại). Tiêu chí thêm sau (width của
    /// Body/Caption) dùng cách này để không nâng mức của font nào so với trước (bản đầu từng nâng 47 họ Body, 64 họ Caption).
    penalty_only: bool,
}

/// x-height trên mức này (em) là số đo đáng ngờ, không phải chữ: font "Guides" (Playwrite…Guides, Edu… Guides) có đường kẻ hướng
/// dẫn bị đo vào hộp bao nên x-height > 0,8 em (53/53 họ Guides, 0/51 họ Playwrite khác trong 2014 họ OFL; 8 họ khác đều là font trang trí).
const MAX_PLAUSIBLE_X_HEIGHT: f32 = 0.8;

/// Dải p1–p99 của chữ đọc: 1259 họ Sans+Serif OFL (`classify-small-serif/after_core-0.9.0_regular.csv`), mặt Regular.
/// Hiệu chuẩn theo dân số, không theo thẻ nào của bộ mù. Ngoài dải này = lệch xa.
fn far_bounds(code: &str) -> Option<(f32, f32)> {
    Some(match code {
        "x_height" => (0.36, 0.72),
        "aperture" => (25.0, 131.0),
        "aperture_e" => (0.035, 0.42),
        "contrast" => (1.02, 8.4),
        "spacing" => (0.027, 0.294),
        "stem" => (0.048, 0.478),
        "width" => (0.52, 1.38),
        _ => return None,
    })
}

#[allow(clippy::too_many_arguments)] // bảng khai báo tiêu chí; tuple hoá chỉ làm bảng khó đọc hơn
fn crit(
    code: &'static str,
    weight: f32,
    v: Option<f32>,
    lo: f32,
    hi: f32,
    margin: f32,
    low: &'static str,
    high: &'static str,
) -> Crit {
    let far = v.is_some_and(|x| far_bounds(code).is_some_and(|(a, b)| x < a || x > b));
    Crit { code, weight, score: v.map(|x| band(x, lo, hi, margin)), low, high, value: v, lo, far, penalty_only: false }
}

fn penalty(c: Crit) -> Crit {
    Crit { penalty_only: true, ..c }
}

fn expressive_class(c: Class) -> bool {
    matches!(c, Class::Display | Class::Script | Class::Blackletter | Class::Handwriting)
}

/// 0..1: độ cá tính (dùng cho Display và `display_vs_neutral`). `None` nếu không có dữ kiện.
fn distinctiveness(t: &Traits) -> Option<f32> {
    if expressive_class(t.eff()) {
        return Some(1.0);
    }
    // Class hay là Uncertain với font cá tính (Pacifico, Bebas): lấy thêm dấu hiệu từ số đo, cái nào mạnh nhất.
    let parts = [
        t.contrast.map(|c| (c - 2.0) / 4.0),
        t.stem.map(|s| (s - 0.22) / 0.12),
        t.aperture_e.map(|a| (0.12 - a) / 0.08),
        t.x_height_cap.map(|r| if r >= 0.95 { 0.8 } else { 0.0 }),
    ];
    parts.into_iter().flatten().reduce(f32::max).map(|v| v.clamp(0.0, 1.0))
}

/// Chữ hoa kiểu Bebas: "x-height" bằng chiều cao chữ hoa (không có chữ thường thật).
fn caps_only(t: &Traits) -> bool {
    t.x_height_cap.is_some_and(|r| r >= 0.95)
}

fn level(score: f32) -> Fit {
    if score >= 0.75 {
        Fit::Good
    } else if score >= 0.5 {
        Fit::Ok
    } else {
        Fit::Weak
    }
}

/// Cách xử lý font thiếu ký tự tiếng Việt khi chấm hợp vai.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ViPolicy {
    /// Case/Desk bật "Đủ tiếng Việt": thiếu ký tự thì hạ trần mức (Body/Caption/Label → Weak, Heading/Quote/Display → Ok)
    /// kèm lý do `vi_missing`. Đây là hành vi của `role_fit`.
    Require,
    /// Không đòi tiếng Việt: chấm theo hình dạng, không hạ mức; chỉ thêm lý do ghi chú `missing_vietnamese` (đứng đầu,
    /// tham số `count`) để UI hiện NoteMark "!". Cổng khác (lớp không hợp, tnum) vẫn áp.
    Note,
}

/// Hợp vai, đòi đủ tiếng Việt (`ViPolicy::Require`). Bộ vàng và bộ kiểm mù dùng hàm này.
pub fn role_fit(t: &Traits, role: Role) -> RoleFit {
    role_fit_with(t, role, ViPolicy::Require)
}

pub fn role_fit_with(t: &Traits, role: Role, vi: ViPolicy) -> RoleFit {
    // P1: số đo vô lý thì không chấm (font "Guides"): `unknown` nên không lọt danh sách gợi ý (chỉ hiện good/ok). Vẫn đi qua các
    // cổng (tiếng Việt, lớp không hợp, tnum) để lệnh roleFit đơn lẻ nói đủ; trả về ngay sau cổng, trước phần chấm tiêu chí.
    let doubtful = t.x_height_em.filter(|x| *x > MAX_PLAUSIBLE_X_HEIGHT);
    let mut cs: Vec<Crit> = match role {
        Role::Body => vec![
            // Vùng đích hiệu chuẩn theo phân vị 10–90 của 1722 họ OFL (Serif+Sans, mặt Regular), docs/team/eval/pairing/README.md.
            crit("x_height", 3.0, t.x_height_em, 0.46, 0.56, 0.08, "x_height_low", "x_height_high"),
            crit("aperture", 2.0, t.aperture, 66.0, 110.0, 25.0, "aperture_low", "aperture_high"),
            crit("aperture_e", 2.0, t.aperture_e, 0.17, 0.37, 0.10, "aperture_low", "aperture_high"),
            crit("contrast", 2.0, t.contrast, 1.0, 3.5, 3.0, "contrast_low", "contrast_high"),
            crit("spacing", 1.0, t.spacing, 0.08, 0.20, 0.06, "spacing_tight", "spacing_loose"),
            crit("stem", 1.0, t.stem, 0.13, 0.20, 0.05, "stem_light", "stem_heavy"),
            // P2: chữ thân không quá rộng/hẹp (Lexend Peta/Tera). Dải = p10–p90 width của chữ đọc (0,805–1,063).
            penalty(crit("width", 1.0, t.width, 0.80, 1.06, 0.25, "width_narrow", "width_wide")),
        ],
        Role::Caption => vec![
            crit("x_height", 3.0, t.x_height_em, 0.50, 0.60, 0.06, "x_height_low", "x_height_high"),
            crit("aperture", 2.0, t.aperture, 75.0, 110.0, 25.0, "aperture_low", "aperture_high"),
            crit("contrast", 2.0, t.contrast, 1.0, 3.0, 3.0, "contrast_low", "contrast_high"),
            crit("spacing", 2.0, t.spacing, 0.10, 0.22, 0.06, "spacing_tight", "spacing_loose"),
            crit("stem", 2.0, t.stem, 0.14, 0.22, 0.05, "stem_light", "stem_heavy"),
            penalty(crit("width", 1.0, t.width, 0.80, 1.06, 0.25, "width_narrow", "width_wide")),
        ],
        Role::Heading => vec![
            crit("stem", 2.0, t.stem, 0.12, 0.30, 0.08, "stem_light", "stem_heavy"),
            crit("contrast", 2.0, t.contrast, 1.0, 6.0, 4.0, "contrast_low", "contrast_high"),
            crit("spacing", 1.0, t.spacing, 0.05, 0.22, 0.06, "spacing_tight", "spacing_loose"),
        ],
        Role::Display => vec![
            Crit {
                code: "distinctiveness",
                weight: 3.0,
                score: distinctiveness(t),
                low: "distinctiveness_low",
                high: "distinctiveness_low",
                value: distinctiveness(t),
                lo: 0.7,
                far: false,
                penalty_only: false,
            },
            crit("spacing", 1.0, t.spacing, 0.0, 0.20, 0.06, "spacing_tight", "spacing_loose"),
        ],
        Role::Quote => vec![
            crit("x_height", 1.0, t.x_height_em, 0.42, 0.56, 0.08, "x_height_low", "x_height_high"),
            crit("contrast", 2.0, t.contrast, 1.5, 5.0, 3.0, "contrast_low", "contrast_high"),
            crit("spacing", 1.0, t.spacing, 0.06, 0.18, 0.06, "spacing_tight", "spacing_loose"),
        ],
        Role::Label => vec![
            crit("aperture", 2.0, t.aperture, 66.0, 110.0, 25.0, "aperture_low", "aperture_high"),
            crit("stem", 2.0, t.stem, 0.13, 0.26, 0.06, "stem_light", "stem_heavy"),
            crit("width", 1.0, t.width, 0.70, 1.10, 0.20, "width_narrow", "width_wide"),
        ],
        Role::Numerals => vec![
            crit("stem", 2.0, t.stem, 0.12, 0.26, 0.06, "stem_light", "stem_heavy"),
            crit("spacing", 1.0, t.spacing, 0.08, 0.20, 0.06, "spacing_tight", "spacing_loose"),
        ],
        // Giả thuyết v2 (chưa qua blind test): dải lấy từ Body/Label, siết contrast vì nét mảnh vỡ ở cỡ nhỏ trên màn hình.
        Role::Ui => vec![
            crit("x_height", 3.0, t.x_height_em, 0.48, 0.58, 0.07, "x_height_low", "x_height_high"),
            crit("aperture", 2.0, t.aperture, 70.0, 110.0, 25.0, "aperture_low", "aperture_high"),
            crit("contrast", 2.0, t.contrast, 1.0, 2.8, 3.0, "contrast_low", "contrast_high"),
            crit("stem", 2.0, t.stem, 0.13, 0.24, 0.05, "stem_light", "stem_heavy"),
            crit("spacing", 1.0, t.spacing, 0.08, 0.22, 0.06, "spacing_tight", "spacing_loose"),
            penalty(crit("width", 1.0, t.width, 0.75, 1.10, 0.25, "width_narrow", "width_wide")),
        ],
        Role::Mono => vec![
            crit("x_height", 2.0, t.x_height_em, 0.45, 0.60, 0.07, "x_height_low", "x_height_high"),
            crit("aperture", 2.0, t.aperture, 66.0, 110.0, 25.0, "aperture_low", "aperture_high"),
            crit("contrast", 1.0, t.contrast, 1.0, 3.0, 3.0, "contrast_low", "contrast_high"),
            crit("stem", 2.0, t.stem, 0.12, 0.24, 0.06, "stem_light", "stem_heavy"),
        ],
        Role::Logo => vec![
            Crit {
                code: "distinctiveness",
                weight: 3.0,
                score: distinctiveness(t),
                low: "distinctiveness_low",
                high: "distinctiveness_low",
                value: distinctiveness(t),
                lo: 0.5,
                far: false,
                penalty_only: false,
            },
            crit("stem", 2.0, t.stem, 0.18, 0.45, 0.08, "stem_light", "stem_heavy"),
        ],
        Role::Accent => vec![
            Crit {
                code: "distinctiveness",
                weight: 3.0,
                score: distinctiveness(t),
                low: "distinctiveness_low",
                high: "distinctiveness_low",
                value: distinctiveness(t),
                lo: 0.6,
                far: false,
                penalty_only: false,
            },
            crit("spacing", 1.0, t.spacing, 0.0, 0.22, 0.06, "spacing_tight", "spacing_loose"),
        ],
    };

    // `penalty_only` không tính vào tổng/khả dụng (không đổi ngưỡng "quá thiếu dữ kiện → unknown")
    let total: f32 = cs.iter().filter(|c| !c.penalty_only).map(|c| c.weight).sum();
    let avail: f32 = cs.iter().filter(|c| !c.penalty_only && c.score.is_some()).map(|c| c.weight).sum();
    let mut reasons: Vec<Reason> = vec![];

    // Cổng: mức trần + lý do đứng đầu.
    let mut cap = Fit::Good;
    if let Some(n) = t.vi_missing.filter(|n| *n > 0) {
        match vi {
            ViPolicy::Require => {
                let c = match role {
                    Role::Body | Role::Caption | Role::Label | Role::Ui => Fit::Weak,
                    Role::Heading | Role::Quote | Role::Display | Role::Logo | Role::Accent | Role::Mono => Fit::Ok,
                    Role::Numerals => Fit::Good,
                };
                if c < Fit::Good {
                    cap = cap.min(c);
                    reasons.push(Reason::with("vi_missing", "count", n as f32));
                }
            }
            // chữ số không cần dấu tiếng Việt: không ghi chú (như nhánh Require không hạ Numerals)
            ViPolicy::Note if role != Role::Numerals => reasons.push(Reason::with("missing_vietnamese", "count", n as f32)),
            ViPolicy::Note => {}
        }
    }
    let unfit = match role {
        Role::Body | Role::Caption => expressive_class(t.eff()) || t.eff() == Class::Symbol || caps_only(t),
        Role::Label => expressive_class(t.eff()) || t.eff() == Class::Symbol,
        Role::Ui => expressive_class(t.eff()) || t.eff() == Class::Symbol || caps_only(t),
        // Mono: chỉ nhận lớp Mono (hoặc chưa phân loại được); font tỉ lệ thường không phải chữ mã.
        Role::Mono => !matches!(t.eff(), Class::Mono | Class::Uncertain),
        Role::Heading | Role::Quote => t.eff() == Class::Symbol,
        _ => false,
    };
    if unfit {
        cap = cap.min(Fit::Weak);
        reasons.push(Reason::new("class_unfit"));
    }
    // Chữ thân cần họ đủ Regular + Bold (chữ đậm giả/nghiêng giả làm hỏng nhịp đọc); thiếu italic chỉ là ghi chú.
    if matches!(role, Role::Body | Role::Caption | Role::Ui) {
        if t.family_rb == Some(false) {
            cap = cap.min(Fit::Ok);
            reasons.push(Reason::new("family_incomplete"));
        }
        if t.family_italic == Some(false) {
            reasons.push(Reason::new("no_italic"));
        }
    }
    if matches!(role, Role::Numerals | Role::Ui) && t.has_tnum == Some(false) {
        cap = cap.min(Fit::Ok);
        reasons.push(Reason::new("tnum_missing"));
    }
    if let Some(x) = doubtful {
        reasons.insert(0, Reason::with("measure_doubtful", "x_height", x));
        reasons.truncate(3);
        return RoleFit { fit: Fit::Unknown, reasons };
    }
    // P2/P3/P4: một tiêu chí lệch XA (ngoài p1/p99 chữ đọc) không được bị trung bình pha loãng. Chữ thân (Body/Caption/Label): một
    // tiêu chí → trần ok, hai trở lên → weak. Heading/Quote (chỗ cho phép cá tính): chỉ hạ xuống ok. Nhờ đó lý do `far` không bao giờ
    // đi cùng mức good. Display/Numerals không áp (Display cần cá tính; Numerals chỉ có hai tiêu chí).
    let far_n = cs.iter().filter(|c| c.far).count();
    let far_active = matches!(role, Role::Body | Role::Caption | Role::Label | Role::Heading | Role::Quote | Role::Ui);
    if far_active && far_n > 0 {
        let c = match role {
            Role::Heading | Role::Quote => Fit::Ok,
            _ if far_n >= 2 => Fit::Weak,
            _ => Fit::Ok,
        };
        cap = cap.min(c);
    }

    if avail * 2.0 < total {
        return RoleFit { fit: Fit::Unknown, reasons };
    }
    let mut sum: f32 = cs.iter().filter(|c| !c.penalty_only).filter_map(|c| c.score.map(|s| s * c.weight)).sum();
    let mut wsum = avail;
    let mean = sum / avail;
    for c in cs.iter().filter(|c| c.penalty_only) {
        // chỉ phạt: tiêu chí điểm cao không được nâng trung bình
        if let Some(s) = c.score.filter(|s| *s < mean) {
            sum += s * c.weight;
            wsum += c.weight;
        }
    }
    let base = level(sum / wsum);
    let fit = base.min(cap);

    // Lý do tiêu chí: kém nhất trước (< 0.75); nếu không có thì hai tiêu chí tốt nhất.
    cs.retain(|c| c.score.is_some());
    // lệch xa đứng trước (chính nó là lý do bị hạ trần), rồi theo điểm tăng dần
    cs.sort_by(|a, b| {
        let (fa, fb) = (far_active && a.far, far_active && b.far);
        fb.cmp(&fa).then(a.score.partial_cmp(&b.score).unwrap_or(std::cmp::Ordering::Equal))
    });
    let weak: Vec<&Crit> = cs.iter().filter(|c| c.score.unwrap_or(1.0) < 0.75 || (far_active && c.far)).collect();
    if weak.is_empty() {
        for c in cs.iter().rev().take(2) {
            reasons.push(Reason::with(ok_code(c.code), "value", c.value.unwrap_or(0.0)));
        }
    } else {
        for c in weak {
            let v = c.value.unwrap_or(0.0);
            let code = if v < c.lo { c.low } else { c.high };
            let mut r = Reason::with(code, "value", v);
            if far_active && c.far {
                r.params.push(("far", 1.0));
            }
            reasons.push(r);
        }
    }
    reasons.truncate(3);
    RoleFit { fit, reasons }
}

fn ok_code(c: &'static str) -> &'static str {
    match c {
        "x_height" => "x_height_ok",
        "aperture" | "aperture_e" => "aperture_open",
        "contrast" => "contrast_ok",
        "spacing" => "spacing_ok",
        "stem" => "stem_ok",
        "width" => "width_ok",
        "distinctiveness" => "distinctive",
        _ => "criterion_ok",
    }
}

// ---------------------------------------------------------------- vai tuỳ ý (G3)

fn fold(s: &str) -> String {
    s.trim()
        .to_lowercase()
        .chars()
        .map(|c| match c {
            'à' | 'á' | 'ạ' | 'ả' | 'ã' | 'â' | 'ầ' | 'ấ' | 'ậ' | 'ẩ' | 'ẫ' | 'ă' | 'ằ' | 'ắ' | 'ặ' | 'ẳ' | 'ẵ' => 'a',
            'è' | 'é' | 'ẹ' | 'ẻ' | 'ẽ' | 'ê' | 'ề' | 'ế' | 'ệ' | 'ể' | 'ễ' => 'e',
            'ì' | 'í' | 'ị' | 'ỉ' | 'ĩ' => 'i',
            'ò' | 'ó' | 'ọ' | 'ỏ' | 'õ' | 'ô' | 'ồ' | 'ố' | 'ộ' | 'ổ' | 'ỗ' | 'ơ' | 'ờ' | 'ớ' | 'ợ' | 'ở' | 'ỡ' => 'o',
            'ù' | 'ú' | 'ụ' | 'ủ' | 'ũ' | 'ư' | 'ừ' | 'ứ' | 'ự' | 'ử' | 'ữ' => 'u',
            'ỳ' | 'ý' | 'ỵ' | 'ỷ' | 'ỹ' => 'y',
            'đ' => 'd',
            c => c,
        })
        .collect()
}

/// Tên vai tự do → hồ sơ vai gần nhất (bảng đồng nghĩa; không nhận ra → `None`, UI hỏi hồ sơ hoặc `fit = unknown`).
pub fn role_from_name(name: &str) -> Option<Role> {
    let f = fold(name);
    let f = f.trim_end_matches(|c: char| c.is_ascii_digit() || c == ' ');
    let table: &[(&[&str], Role)] = &[
        (&["body", "paragraph", "text", "noi dung", "doan van", "van ban"], Role::Body),
        (&["caption", "note", "footnote", "chu thich", "ghi chu"], Role::Caption),
        (&["heading", "subhead", "subheading", "sub heading", "title", "subtitle", "tagline", "tieu de", "tieu de phu"], Role::Heading),
        (&["display", "hero", "headline", "tieu de lon"], Role::Display),
        (&["quote", "pull quote", "pullquote", "trich dan"], Role::Quote),
        (&["label", "eyebrow", "tag", "button", "nhan", "nut"], Role::Label),
        (&["numerals", "numbers", "number", "figures", "price", "gia", "so"], Role::Numerals),
        (&["ui", "interface", "menu", "giao dien"], Role::Ui),
        (&["mono", "monospace", "code", "ma"], Role::Mono),
        (&["logo", "wordmark", "logotype", "brand", "thuong hieu"], Role::Logo),
        (&["accent", "highlight", "nhan manh", "diem nhan"], Role::Accent),
    ];
    table.iter().find(|(ks, _)| ks.contains(&f)).map(|(_, r)| *r)
}

// ---------------------------------------------------------------- phong cách pair

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PairStyle {
    /// Cùng hệ chữ, khác weight hoặc bề ngang.
    WeightWidth,
    /// Một mono đi phụ cho một font chữ thường.
    MonoCompanion,
    Superfamily,
    Contrast,
    DisplayVsNeutral,
    SameStructure,
    SameEra,
    Harmony,
}

impl PairStyle {
    /// Thứ tự = độ cụ thể: khi một cặp đạt nhiều kiểu cùng mức, kiểu đứng trước làm nhãn và lý do.
    pub const ALL: [PairStyle; 8] = [
        PairStyle::WeightWidth,
        PairStyle::MonoCompanion,
        PairStyle::Superfamily,
        PairStyle::Contrast,
        PairStyle::DisplayVsNeutral,
        PairStyle::SameStructure,
        PairStyle::SameEra,
        PairStyle::Harmony,
    ];
    pub fn id(self) -> &'static str {
        match self {
            PairStyle::WeightWidth => "weight_width",
            PairStyle::MonoCompanion => "mono_companion",
            PairStyle::Contrast => "contrast",
            PairStyle::Superfamily => "superfamily",
            PairStyle::SameStructure => "same_structure",
            PairStyle::SameEra => "same_era",
            PairStyle::DisplayVsNeutral => "display_vs_neutral",
            PairStyle::Harmony => "harmony",
        }
    }
    pub fn from_id(id: &str) -> Option<PairStyle> {
        PairStyle::ALL.into_iter().find(|s| s.id() == id)
    }
}

/// Dữ kiện của cặp mà số đo từng font không có.
#[derive(Debug, Clone, Default)]
pub struct PairCtx {
    /// Cùng superfamily (`fontatlas_index::SuperfamilyTable::related`; công cụ eval dùng `family_root`).
    pub same_family_root: bool,
    /// Đúng cùng một họ (khác face).
    pub same_family: bool,
    /// Cùng nhà thiết kế (tên designer khớp).
    pub same_designer: bool,
    /// Cùng hãng phát hành (manufacturer). Chỉ cộng nhẹ vào điểm xếp hạng, không thành lý do.
    pub same_foundry: bool,
    /// Độ giống ảnh (embedding, cosine). `None` khi chưa có embedding.
    pub embed_cos: Option<f32>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct StyleFit {
    pub fit: Fit,
    pub reasons: Vec<Reason>,
    /// Lưu ý không chặn (`xheight_mismatch`, `too_close_not_same`).
    pub warnings: Vec<Reason>,
}

/// Gốc tên họ: bỏ chữ chỉ vai/kiểu (Sans, Serif, Mono, Display, Text…) và số phiên bản.
pub fn family_root(name: &str) -> String {
    const DROP: &[&str] = &[
        "sans", "serif", "mono", "display", "text", "condensed", "narrow", "wide", "slab", "rounded", "ui", "soft",
        "headline", "caption", "std", "pro", "variable", "vf", "semi", "extra", "ultra", "expanded", "compressed", "code",
    ];
    let root = name
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty() && !DROP.contains(w) && !w.chars().all(|c| c.is_ascii_digit()))
        .collect::<Vec<_>>()
        .join(" ");
    // tên chỉ gồm từ bị bỏ ("Display Pro"): giữ nguyên tên, kẻo mọi tên như vậy thành cùng gốc rỗng
    if root.is_empty() { name.trim().to_lowercase() } else { root }
}

/// Thời kỳ theo KIỂU DÁNG GỐC của subclass (không phải năm phát hành font): 0 Phục hưng, 1 thế kỷ 18,
/// 2 thế kỷ 19, 3 thế kỷ 20 trở đi. Không chắc thì để trống (pair-kinds.md §8).
fn era(sub: &str) -> Option<u8> {
    Some(match sub {
        "venetian_oldstyle" | "garalde" | "humanist_oldstyle" => 0,
        "transitional" | "formal_copperplate" => 1,
        "didone" | "clarendon" | "egyptian" | "grotesque" | "slab" | "typewriter" => 2,
        "neo_grotesque" | "geometric" | "humanist" | "flared" | "rounded" | "squarish" | "humanist_slab" | "sans_mono"
        | "coding" | "brush" | "casual_brush" | "signature" | "handwritten" => 3,
        _ => return None,
    })
}

fn serifish(c: Class) -> bool {
    matches!(c, Class::Serif | Class::Slab)
}

/// Nghiêng rõ (italic/oblique) theo độ nghiêng đo được.
fn slanted(t: &Traits) -> bool {
    t.slant_deg.is_some_and(|s| s.abs() >= 4.0)
}

// Ngưỡng của hai kiểu dưới là GIẢ THUYẾT, chưa kiểm mù: docs/team/research/pair-kinds.md.
/// Cách nhau từ 300 (Regular–Bold) là rõ; 200 (Regular–SemiBold) tạm được.
const WEIGHT_STEP: (u16, u16) = (300, 200);
/// Tỉ số bề ngang chữ o ÷ x-height giữa hai font: rõ / tạm.
const WIDTH_RATIO: (f32, f32) = (1.2, 1.1);
/// Mono phụ trợ khác bộ: độ lệch tối đa (x-height em, stem) cho good / ok.
const MONO_GOOD: (f32, f32) = (0.025, 0.02);
const MONO_OK: (f32, f32) = (0.041, 0.04);

/// Cùng hệ chữ (cùng bộ, cùng vỏ, cùng đứng hoặc cùng nghiêng), phân cấp bằng weight hoặc bề ngang.
fn weight_width(a: &Traits, b: &Traits, ctx: &PairCtx, reasons: &mut Vec<Reason>) -> Fit {
    let (x, y) = (a.eff(), b.eff());
    let other_shell = !ctx.same_family && x != Class::Uncertain && y != Class::Uncertain && x != y;
    if !ctx.same_family_root || other_shell {
        reasons.push(Reason::new("not_same_family"));
        return Fit::Weak;
    }
    if slanted(a) != slanted(b) {
        reasons.push(Reason::new("weight_width_similar"));
        return Fit::Weak;
    }
    let (Some(wa), Some(wb)) = (a.weight_class, b.weight_class) else {
        return Fit::Unknown;
    };
    let step = wa.abs_diff(wb);
    if step >= WEIGHT_STEP.1 {
        reasons.push(Reason::with("weight_contrast", "delta", f32::from(step)));
        return if step >= WEIGHT_STEP.0 { Fit::Good } else { Fit::Ok };
    }
    // weight gần nhau: xét bề ngang (chữ đậm hơn cũng rộng hơn đôi chút, nên chỉ xét sau weight)
    let ratio = a.width.zip(b.width).filter(|(p, q)| *p > 0.0 && *q > 0.0).map(|(p, q)| p.max(q) / p.min(q));
    match ratio {
        Some(r) if r >= WIDTH_RATIO.1 => {
            reasons.push(Reason::with("width_contrast", "ratio", r));
            if r >= WIDTH_RATIO.0 { Fit::Good } else { Fit::Ok }
        }
        _ => {
            reasons.push(Reason::new("weight_width_similar"));
            Fit::Weak
        }
    }
}

/// Đúng một bên là mono; hợp khi cùng bộ, hoặc x-height và độ đậm nét khớp.
fn mono_companion(a: &Traits, b: &Traits, ctx: &PairCtx, reasons: &mut Vec<Reason>) -> Fit {
    let (x, y) = (a.eff(), b.eff());
    if x == Class::Uncertain || y == Class::Uncertain {
        return Fit::Unknown;
    }
    match (x == Class::Mono, y == Class::Mono) {
        (false, false) => {
            reasons.push(Reason::new("no_mono_side"));
            Fit::Weak
        }
        (true, true) => {
            reasons.push(Reason::new("both_mono"));
            Fit::Weak
        }
        _ if ctx.same_family_root => {
            reasons.push(Reason::new("mono_companion_family"));
            Fit::Good
        }
        _ => {
            let (Some(xa), Some(xb), Some(sa), Some(sb)) = (a.x_height_em, b.x_height_em, a.stem, b.stem) else {
                return Fit::Unknown;
            };
            let (dx, ds) = ((xa - xb).abs(), (sa - sb).abs());
            let within = |t: (f32, f32)| dx <= t.0 && ds <= t.1;
            let fit = if within(MONO_GOOD) {
                Fit::Good
            } else if within(MONO_OK) {
                Fit::Ok
            } else {
                Fit::Weak
            };
            reasons.push(Reason::new(if fit == Fit::Weak { "mono_companion_mismatch" } else { "mono_companion_match" }));
            fit
        }
    }
}

pub fn pair_style(a: &Traits, b: &Traits, ctx: &PairCtx, style: PairStyle) -> StyleFit {
    let mut reasons = vec![];
    let mut warnings = vec![];
    let mut cap = Fit::Good;

    // Kiểm chung: x-height (không áp khi một bên cá tính) và vùng "gần giống mà không giống".
    if style != PairStyle::DisplayVsNeutral
        && !expressive_class(a.eff())
        && !expressive_class(b.eff())
        && let (Some(x), Some(y)) = (a.x_height_em, b.x_height_em)
        && (x - y).abs() > 0.041
    {
        warnings.push(Reason::with("xheight_mismatch", "delta", (x - y).abs()));
        cap = cap.min(Fit::Ok);
    }
    if style != PairStyle::Harmony
        && !ctx.same_family_root
        && let Some(c) = ctx.embed_cos
        && (0.55..0.85).contains(&c)
    {
        warnings.push(Reason::with("too_close_not_same", "cosine", c));
        cap = cap.min(Fit::Ok);
    }

    let base = match style {
        PairStyle::WeightWidth => weight_width(a, b, ctx, &mut reasons),
        PairStyle::MonoCompanion => mono_companion(a, b, ctx, &mut reasons),
        PairStyle::Contrast => {
            if a.eff() == Class::Uncertain || b.eff() == Class::Uncertain {
                Fit::Unknown
            } else if (serifish(a.eff()) && b.eff() == Class::Sans) || (serifish(b.eff()) && a.eff() == Class::Sans) {
                reasons.push(Reason::new("serif_vs_sans"));
                Fit::Good
            } else {
                reasons.push(Reason::new("class_not_contrasting"));
                Fit::Weak
            }
        }
        PairStyle::Superfamily => {
            if ctx.same_family_root {
                let (x, y) = (a.eff(), b.eff());
                let other_serif = x != Class::Uncertain && y != Class::Uncertain && serifish(x) != serifish(y);
                reasons.push(Reason::new(if ctx.same_family {
                    "same_family"
                } else if other_serif {
                    "same_superfamily"
                } else {
                    "same_family_extended"
                }));
                Fit::Good
            } else if ctx.same_designer {
                reasons.push(Reason::new("same_designer"));
                Fit::Ok
            } else {
                reasons.push(Reason::new("not_same_family"));
                Fit::Weak
            }
        }
        PairStyle::SameStructure => {
            let dims: [(Option<f32>, Option<f32>, f32); 7] = [
                (a.x_height_em, b.x_height_em, 0.06),
                (a.contrast, b.contrast, 3.0),
                (a.aperture_e, b.aperture_e, 0.12),
                (a.stem, b.stem, 0.05),
                (a.stress_deg, b.stress_deg, 20.0),
                (a.a_storeys, b.a_storeys, 1.0),
                (a.g_storeys, b.g_storeys, 1.0),
            ];
            let ds: Vec<f32> = dims
                .iter()
                .filter_map(|(x, y, s)| Some(((*x)? - (*y)?).abs() / s))
                .map(|d| d.min(1.0))
                .collect();
            if ds.len() < 3 {
                Fit::Unknown
            } else {
                let mean = ds.iter().sum::<f32>() / ds.len() as f32;
                reasons.push(Reason::with("same_structure", "distance", mean));
                if mean < 0.25 {
                    Fit::Good
                } else if mean < 0.5 {
                    Fit::Ok
                } else {
                    Fit::Weak
                }
            }
        }
        PairStyle::SameEra => match (a.subclass.as_deref().and_then(era), b.subclass.as_deref().and_then(era)) {
            (Some(x), Some(y)) => {
                let d = x.abs_diff(y);
                reasons.push(Reason::with("same_era", "era", x as f32));
                match d {
                    0 => Fit::Good,
                    1 => Fit::Ok,
                    _ => Fit::Weak,
                }
            }
            _ => Fit::Unknown,
        },
        PairStyle::DisplayVsNeutral => match (distinctiveness(a), distinctiveness(b)) {
            (Some(da), Some(db)) => {
                let (ea, eb) = (da >= 0.7, db >= 0.7);
                if ea && eb {
                    reasons.push(Reason::new("both_expressive"));
                    Fit::Weak
                } else if !ea && !eb {
                    reasons.push(Reason::new("no_expressive_side"));
                    Fit::Weak
                } else {
                    let (d, n) = if ea { (a, b) } else { (b, a) };
                    reasons.push(Reason::new("display_vs_neutral"));
                    let f = role_fit(d, Role::Display).fit.min(role_fit(n, Role::Body).fit);
                    if f == Fit::Unknown { Fit::Ok } else { f.min(Fit::Good) }
                }
            }
            _ => Fit::Unknown,
        },
        PairStyle::Harmony => match ctx.embed_cos {
            None => Fit::Unknown,
            Some(c) => {
                reasons.push(Reason::with("image_close", "cosine", c));
                if ctx.same_family_root {
                    Fit::Ok
                } else if c >= 0.85 {
                    Fit::Good
                } else if c >= 0.75 {
                    Fit::Ok
                } else {
                    Fit::Weak
                }
            }
        },
    };
    let fit = if base == Fit::Unknown { base } else { base.min(cap) };
    StyleFit { fit, reasons, warnings }
}

// ---------------------------------------------------------------- khung xương và điểm liên tục (đợt 2)

/// Đầu vào `skeleton`, đúng thứ tự: Aperture, ApertureE, StressDeg, Contrast, Counter, WidthCv, Width, XHeightCap.
pub const SKEL_AXES_LEN: usize = 8;
// Đo trên 62 family quen, nhãn do AI gán, CHƯA có người kiểm; tính lại khi có nhãn người.
const SKEL_MEAN: [f32; SKEL_AXES_LEN] = [78.2419, 0.24727, 6.5, 1.93838, 0.48881, 0.27706, 0.97290, 0.70768];
const SKEL_STD: [f32; SKEL_AXES_LEN] = [18.0623, 0.08027, 6.8228, 1.54300, 0.05154, 0.01821, 0.06653, 0.04862];
const SKEL_CENTROIDS: [[f32; SKEL_AXES_LEN]; 3] = [
    [0.872, 0.834, 0.419, 0.017, -0.139, -0.239, -0.110, -0.031],  // dynamic
    [-0.615, -0.136, -0.400, 0.448, 0.116, -0.402, -0.560, 0.104], // rational
    [-0.252, -0.765, 0.0, -0.537, 0.019, 0.729, 0.769, -0.087],    // geometric
];
/// Nhiệt độ softmax: đoán, chưa hiệu chỉnh.
const SKEL_T: f32 = 2.0;
/// Từ ngần này giá trị thiếu thì không đoán khung.
const SKEL_MAX_MISSING: usize = 2;

/// Chỉ serif, sans, slab có khung xương theo nghĩa này.
pub fn skeleton_class(c: Class) -> bool {
    matches!(c, Class::Serif | Class::Sans | Class::Slab)
}

/// Xác suất [dynamic, rational, geometric]. Giá trị thiếu tính như trung bình.
pub fn skeleton(values: &[Option<f32>; SKEL_AXES_LEN]) -> Option<[f32; 3]> {
    let v = values.map(|x| x.filter(|x| x.is_finite()));
    if v.iter().filter(|x| x.is_none()).count() > SKEL_MAX_MISSING {
        return None;
    }
    let d2 = SKEL_CENTROIDS.map(|c| (0..SKEL_AXES_LEN).map(|i| (v[i].map_or(0.0, |x| (x - SKEL_MEAN[i]) / SKEL_STD[i]) - c[i]).powi(2)).sum::<f32>());
    let best = d2.into_iter().fold(f32::MAX, f32::min);
    let e = d2.map(|d| (-(d - best) / SKEL_T).exp());
    let sum: f32 = e.iter().sum();
    Some(e.map(|x| x / sum))
}

fn near(delta: Option<f32>, t: f32) -> f32 {
    delta.map_or(0.0, |d| (1.0 - d.abs() / t).max(0.0))
}

fn far(delta: Option<f32>, t: f32) -> f32 {
    delta.map_or(0.0, |d| (d.abs() / t).min(1.0))
}

/// Điểm ghép liên tục 0..1: max theo kỹ thuật rồi cộng/trừ. Mọi hằng số là giá trị khởi đầu, chưa đo.
pub fn pair_score(a: &Traits, b: &Traits, ctx: &PairCtx) -> f32 {
    let diff = |x: Option<f32>, y: Option<f32>| Some(y? - x?);
    let (ca, cb) = (a.eff(), b.eff());
    let other_serif = ca != Class::Uncertain && cb != Class::Uncertain && serifish(ca) != serifish(cb);
    let dct = diff(a.contrast, b.contrast);
    let dxr = diff(a.x_height_cap, b.x_height_cap);
    // "khác vỏ": khác serif hoặc khác tương phản
    let shell = if other_serif { 1.0 } else { far(dct, 0.8) };
    // cùng khung 0..1; `None` khi một bên không có khung
    let same = a.skeleton.zip(b.skeleton).map(|(x, y)| x.iter().zip(y).map(|(p, q)| p * q).sum::<f32>());
    let same_shell = ca != Class::Uncertain && cb != Class::Uncertain && serifish(ca) == serifish(cb) && dct.is_some_and(|d| d.abs() < 0.2);

    let mut s = 0.0f32;
    if ctx.same_family_root {
        // mọi anh em cùng gốc (kể cả cùng vỏ: Nunito/Nunito Sans, bản width) đều là cặp superfamily
        s = s.max(0.5 * same.unwrap_or(0.5) + 0.5 * near(dxr, 0.06));
    } else if let Some(same) = same {
        if shell > 0.0 && !same_shell {
            let width = a.width.zip(b.width).filter(|(x, _)| *x > 0.0).map(|(x, y)| y / x - 1.0);
            s = s.max(same * (0.5 * near(dxr, 0.08) + 0.3 * near(width, 0.2) + 0.2 * shell));
        }
        if other_serif && same < 0.5 {
            // "một bên trung tính": tạm lấy sans ít tương phản (đợt 2b thay bằng độ nổi bật từ vector ảnh)
            let neutral = |t: &Traits| t.eff() == Class::Sans && t.contrast.is_some_and(|c| c <= 1.2);
            let n = if neutral(a) != neutral(b) { 1.0 } else { 0.0 };
            s = s.max((1.0 - same) * shell * (0.6 * near(dxr, 0.08) + 0.4 * n));
        }
    }
    if ctx.same_foundry || ctx.same_designer {
        s += 0.08;
    }
    if same_shell && same.is_some_and(|x| x < 0.3) {
        s -= 0.25;
    }
    if !ctx.same_family_root && ctx.embed_cos.is_some_and(|c| c > 0.92) {
        s -= 0.3;
    }
    s.clamp(0.0, 1.0)
}

/// Dựng `Traits` từ báo cáo phân tích một face (phân loại bằng `classify_v2`). `has_tnum`/độ đầy đủ họ để `None`: báo cáo một face không biết cả họ.
pub fn traits_from_face(face: &crate::FaceReport) -> Option<Traits> {
    use crate::classify::{ClassifyInput, classify_v2};
    let meta = serde_json::to_value(&face.metadata).ok()?;
    let an = serde_json::to_value(&face.anatomy).ok()?;
    let inp = ClassifyInput::from_json(&meta, &an);
    let c = classify_v2(&inp);
    let m = &inp.m;
    Some(Traits {
        class: c.class,
        candidate: c.candidate,
        subclass: c.subclass.clone(),
        x_height_em: m.x_height_em,
        x_height_cap: face.anatomy.x_height_cap.value,
        aperture: m.aperture,
        aperture_e: m.aperture_e,
        contrast: m.contrast,
        stem: m.stem,
        spacing: m.spacing,
        width: m.width,
        stress_deg: m.stress_abs,
        a_storeys: m.a_storeys,
        g_storeys: m.g_storeys,
        weight_class: face.metadata.weight_class,
        slant_deg: face.anatomy.slant_deg.value,
        vi_missing: Some(face.vietnamese.missing.len() as u32),
        has_tnum: None,
        family_rb: None,
        family_italic: None,
        skeleton: if skeleton_class(c.class) {
            let an = &face.anatomy;
            skeleton(&[an.aperture, an.aperture_e, an.stress_deg, an.contrast, an.counter, an.width_cv, an.width, an.x_height_cap].map(|m| m.value))
        } else {
            None
        },
    })
}


// ---------------------------------------------------------------- luật số họ trong một bộ ghép (mềm)

/// Mức phạt vì nhiều họ: không / nhẹ / mạnh. Không bao giờ loại hẳn một bộ vì số họ.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FamilyLevel {
    None,
    Light,
    Strong,
}

/// Ngưỡng "không phạt" theo template: Editorial/Poster/Packaging ≤ 3; Brand, UI, Book, Signage và mọi id khác ≤ 2.
/// Quá ngưỡng tới `+1` họ → nhẹ; hơn nữa → mạnh. (Nguồn: hướng dẫn nghề + mẫu nhỏ 10 dự án đọc tay; giả thuyết, chưa blind test.)
pub fn family_free_limit(template: Option<&str>) -> f32 {
    match template.map(|t| t.trim().to_lowercase()).as_deref() {
        Some("editorial" | "poster" | "packaging") => 3.0,
        _ => 2.0,
    }
}

pub fn family_level(count: f32, free: f32) -> FamilyLevel {
    if count <= free {
        FamilyLevel::None
    } else if count <= free + 1.0 {
        FamilyLevel::Light
    } else {
        FamilyLevel::Strong
    }
}

/// Số họ đếm được của một bộ. Mỗi phần tử = (vai, nhóm siêu họ do người gọi gom: các face cùng siêu họ chung một nhóm).
/// Một nhóm tính 1; nhóm chỉ gồm vai Mono/Ui tính 0; nhóm chỉ gồm vai Accent tính 0,5. Không đếm weight/width.
pub fn family_count(picks: &[(Role, usize)]) -> f32 {
    let mut groups: Vec<usize> = picks.iter().map(|p| p.1).collect();
    groups.sort_unstable();
    groups.dedup();
    groups
        .into_iter()
        .map(|g| {
            let roles: Vec<Role> = picks.iter().filter(|p| p.1 == g).map(|p| p.0).collect();
            if roles.iter().all(|r| matches!(r, Role::Mono | Role::Ui)) {
                0.0
            } else if roles.iter().all(|r| *r == Role::Accent) {
                0.5
            } else {
                1.0
            }
        })
        .sum()
}
