//! Gợi ý đối tác / nguồn cột 2 / combo (G4–G6). Mô hình ở `fontatlas_core::pairing`; ở đây chỉ quét, lọc, xếp hạng tất định.
//! Xếp hạng lexicographic (không điểm số): cổng Pairs → mức phong cách → mức hợp vai → số phong cách khớp → ít cảnh báo → băm ổn định
//! theo (neo, ứng viên) — KHÔNG phá hoà theo tên. Mỗi family chỉ góp một ứng viên.
use std::collections::{HashMap, HashSet};

use fontatlas_core::classify::Class;
use fontatlas_core::pairing::{self, Fit, PairCtx, PairStyle, Reason, Role, Traits};
use fontatlas_index::{FaceKey as IxKey, FaceProfile, Gate, Role as IxRole};
use unicode_normalization::UnicodeNormalization;

use crate::dto::library::FaceQueryDto;
use crate::dto::library::FaceKeyDto;
use crate::dto::suggest::*;
use crate::error::CmdError;
use crate::index_bundle::IndexBundle;
use crate::services::analysis::{bundle, dto_key, ix_of, rows_of};
use crate::services::library::{EffMap, effective_classes, matching_keys};
use crate::services::suggest::{fit_dto, reason_dto, resolve_role, role_id, traits_of, vi_policy, with_tnum_note};
use crate::state::AppState;

fn ix_role(r: Role) -> IxRole {
    match r {
        Role::Body | Role::Caption | Role::Label | Role::Numerals | Role::Ui | Role::Mono => IxRole::Body,
        Role::Heading | Role::Display | Role::Quote | Role::Logo | Role::Accent => IxRole::Heading,
    }
}

fn parse_styles(ids: &[String]) -> Result<Vec<PairStyle>, CmdError> {
    if ids.is_empty() {
        return Ok(PairStyle::ALL.to_vec());
    }
    let wanted: Vec<PairStyle> = ids.iter().map(|s| PairStyle::from_id(s).ok_or_else(|| coded("style_unknown", s))).collect::<Result<_, _>>()?;
    // thứ tự người gọi gửi không đổi nhãn: luôn xét kiểu cụ thể trước
    Ok(PairStyle::ALL.into_iter().filter(|s| wanted.contains(s)).collect())
}

fn gate_rank(g: Gate) -> u8 {
    match g {
        Gate::Safe => 0,
        Gate::Controlled => 1,
        Gate::Experimental => 2,
        Gate::Blocked => 3,
    }
}

fn gate_str(g: Gate) -> &'static str {
    match g {
        Gate::Safe => "safe",
        Gate::Controlled => "controlled",
        Gate::Experimental => "experimental",
        Gate::Blocked => "blocked",
    }
}

struct Cand<'a> {
    p: &'a FaceProfile,
    gate: Gate,
    role_fit: Fit,
    role_reasons: Vec<Reason>,
    style_fit: Fit,
    styles: Vec<PairStyle>,
    /// Điểm ghép liên tục 0..1 (`pairing::pair_score`).
    score: f32,
    style_reasons: Vec<Reason>,
    warnings: Vec<Reason>,
    /// Mức tương phản đo được so với neo.
    basis: BasisDto,
    /// Phá hoà: băm của (seed, neo, ứng viên).
    tie: u64,
}

/// Số ứng viên mỗi vai đưa vào bước chọn đa dạng.
const TOP_N: usize = 8;
/// Có ít nhất chừng này family hợp vai mức `good` thì bỏ mức `ok`.
const ENOUGH_GOOD: usize = 3;

fn body_like(r: Role) -> bool {
    ix_role(r) == IxRole::Body
}

const CLASS_MODERATE: [(Class, Class); 4] = [(Class::Serif, Class::Slab), (Class::Script, Class::Handwriting), (Class::Script, Class::Display), (Class::Handwriting, Class::Display)];
/// Ngưỡng tương phản (chưa đo, chỉnh sau khi có dữ liệu): độ đậm theo bậc 100, x-height theo em.
const WEIGHT_MODERATE_STEPS: f32 = 1.5;
const WEIGHT_CONTRAST_STEPS: f32 = 2.5;
const XH_MODERATE_EM: f32 = 0.03;
const XH_CONTRAST_EM: f32 = 0.07;

fn level_by(v: f32, moderate: f32, contrast: f32) -> ContrastLevelDto {
    if v >= contrast {
        ContrastLevelDto::Contrast
    } else if v >= moderate {
        ContrastLevelDto::Moderate
    } else {
        ContrastLevelDto::Similar
    }
}

/// Cơ sở ghép đo được giữa hai font: trục nào thiếu số đo thì `None`.
fn basis_of(a: &Traits, c: &Traits) -> BasisDto {
    let (ea, ec) = (a.eff(), c.eff());
    let class = (ea != Class::Uncertain && ec != Class::Uncertain).then(|| {
        let level = if ea == ec {
            ContrastLevelDto::Similar
        } else if CLASS_MODERATE.iter().any(|(x, y)| (ea, ec) == (*x, *y) || (ea, ec) == (*y, *x)) {
            ContrastLevelDto::Moderate
        } else {
            ContrastLevelDto::Contrast
        };
        AxisBasisDto { level, value: None }
    });
    let weight = a.weight_class.zip(c.weight_class).map(|(x, y)| {
        let steps = (f32::from(x) - f32::from(y)).abs() / 100.0;
        AxisBasisDto { level: level_by(steps, WEIGHT_MODERATE_STEPS, WEIGHT_CONTRAST_STEPS), value: Some(steps) }
    });
    let x_height = a.x_height_em.zip(c.x_height_em).map(|(x, y)| {
        let d = (x - y).abs();
        AxisBasisDto { level: level_by(d, XH_MODERATE_EM, XH_CONTRAST_EM), value: Some(d) }
    });
    let mut reasons = Vec::new();
    let r = |code: &str, value: f32, unit: &str| BasisReasonDto { code: code.into(), value, unit: unit.into() };
    let (sa, sc) = (matches!(ea, Class::Serif | Class::Slab), matches!(ec, Class::Serif | Class::Slab));
    if (sa && ec == Class::Sans) || (ea == Class::Sans && sc) {
        reasons.push(r("serif_vs_sans", 1.0, "bool"));
    }
    if let Some((x, y)) = a.x_height_em.zip(c.x_height_em) {
        reasons.push(r("x_height_delta", (x - y).abs() * 100.0, "pct"));
    }
    if let Some((x, y)) = a.weight_class.zip(c.weight_class) {
        reasons.push(r("weight_delta", (f32::from(x) - f32::from(y)).abs(), "units"));
    }
    if let Some((x, y)) = a.width.zip(c.width) {
        reasons.push(r("width_delta", (x - y).abs() * 100.0, "pct"));
    }
    if let Some(m) = c.vi_missing {
        reasons.push(r("vi_coverage", m as f32, "count"));
    }
    BasisDto { class, weight, x_height, reasons }
}

/// Ứng viên đạt mức mong muốn trên MỌI trục được yêu cầu (trục chưa đo được thì không đạt). `personality` lọc trước
/// bằng `personality_set`.
fn meets(b: &BasisDto, want: &ContrastAxesDto) -> bool {
    let ok = |w: Option<ContrastLevelDto>, got: Option<AxisBasisDto>| w.is_none_or(|w| got.is_some_and(|g| g.level == w));
    ok(want.class, b.class) && ok(want.weight, b.weight) && ok(want.x_height, b.x_height)
}

/// Trục được yêu cầu mà lõi chưa tính được.
fn unavailable_axes(want: &ContrastAxesDto) -> Vec<String> {
    let shown = crate::services::personality::shown_dims();
    if want.personality.is_some_and(|p| !shown.contains(&p.dim)) { vec!["personality".into()] } else { vec![] }
}

/// Face đạt chiều tính cách được yêu cầu; `None` = không ràng buộc (không yêu cầu, hoặc chiều không hiển thị).
fn personality_set(state: &AppState, want: Option<&ContrastAxesDto>) -> Result<Option<HashSet<IxKey>>, CmdError> {
    let shown = crate::services::personality::shown_dims();
    let Some(p) = want.and_then(|w| w.personality).filter(|p| shown.contains(&p.dim)) else { return Ok(None) };
    crate::services::gf_tags::sync(state)?;
    let q = FaceQueryDto { include_missing: true, personality: Some(vec![p.dim]), ..Default::default() };
    Ok(Some(matching_keys(state, &q)?))
}

/// Face phủ đủ các chữ viết yêu cầu. `Latn` bị bỏ qua (mọi ứng viên Latin-primary đã được giữ). `None` = không ràng buộc.
fn covering_scripts(state: &AppState, languages: &[String]) -> Result<Option<HashSet<IxKey>>, CmdError> {
    let want: Vec<String> = languages.iter().filter(|l| l.as_str() != "Latn").cloned().collect();
    if want.is_empty() {
        return Ok(None);
    }
    let got = state.with_store(|s| Ok(s.faces_covering_scripts(&want)?))?;
    match got {
        Ok(set) => Ok(Some(set.into_iter().map(|(hash, index)| IxKey { hash, index }).collect())),
        Err(code) => Err(coded("script_unknown", &code)),
    }
}

fn intersect(a: Option<HashSet<IxKey>>, b: Option<HashSet<IxKey>>) -> Option<HashSet<IxKey>> {
    match (a, b) {
        (Some(x), Some(y)) => Some(x.intersection(&y).cloned().collect()),
        (x, y) => x.or(y),
    }
}

struct Scan<'a> {
    b: &'a IndexBundle,
    eff: &'a EffMap,
    /// Traits của mọi face, tính một lần cho cả lượt gợi ý (trước đây tính lại ở mỗi neo × mỗi vai).
    tr: HashMap<IxKey, Traits>,
    /// Chữ viết chính không phải Latin. Gồm cả font Ả Rập/Do Thái khai thẻ cyrl/grek trong GSUB/GPOS nhưng cmap không có chữ đó.
    non_latin: HashSet<IxKey>,
}

impl<'a> Scan<'a> {
    fn new(state: &AppState, b: &'a IndexBundle, eff: &'a EffMap) -> Result<Self, CmdError> {
        let tr = b.index.profiles().iter().map(|p| (p.key.clone(), traits_of(b, p, eff))).collect();
        let version = fontatlas_core::langdata::langdb().version().to_string();
        let no_european: HashSet<IxKey> = state
            .with_store(|s| Ok(s.faces_without_cyrillic_or_greek(&version)?))?
            .into_iter()
            .map(|(hash, index)| IxKey { hash, index })
            .collect();
        let non_latin = b.meta.iter().filter(|(k, m)| non_latin_for_pairing(m.non_latin_primary, m.rtl_tags, no_european.contains(*k))).map(|(k, _)| k.clone()).collect();
        Ok(Scan { b, eff, tr, non_latin })
    }
}

impl Scan<'_> {
    fn ctx(&self, a: &FaceProfile, c: &FaceProfile) -> PairCtx {
        let maker = |p: &FaceProfile| p.manufacturer.as_deref().map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty());
        PairCtx {
            same_family_root: self.b.index.same_superfamily(&a.key, &c.key),
            same_family: a.family.trim().to_lowercase() == c.family.trim().to_lowercase(),
            same_designer: fontatlas_index::same_designer(a, c),
            same_foundry: maker(a).is_some() && maker(a) == maker(c),
            embed_cos: match (&a.embedding, &c.embedding) {
                (Some(x), Some(y)) => fontatlas_index::embed_cos(Some(x), Some(y)),
                _ => None,
            },
        }
    }

    /// Mọi đối tác đạt (hợp vai ≥ ok, ≥ 1 phong cách ≥ ok, không bị chặn), đã xếp hạng.
    #[allow(clippy::too_many_arguments)]
    fn partners(
        &self,
        anchor: &FaceProfile,
        anchor_role: Role,
        target: Role,
        styles: &[PairStyle],
        project_vi: bool,
        good_only: bool,
        allowed: Option<&HashSet<IxKey>>,
        exclude: &HashSet<IxKey>,
        want: &ContrastAxesDto,
        seed: u64,
    ) -> Vec<Cand<'_>> {
        let anchor_seed = mix(seed, &anchor.key);
        let at = traits_of(self.b, anchor, self.eff);
        let anchor_latin = !self.non_latin.contains(&anchor.key);
        let mut out = Vec::new();
        for c in self.b.index.profiles() {
            if c.key == anchor.key || exclude.contains(&c.key) {
                continue;
            }
            let Some(m) = self.b.meta.get(&c.key) else { continue };
            // Pairing Latin/Việt: không đưa font mà chữ viết chính không phải Latin
            if m.missing || ((anchor_latin || project_vi) && self.non_latin.contains(&c.key)) || (project_vi && c.vi_missing > 0) {
                continue;
            }
            if allowed.is_some_and(|s| !s.contains(&c.key)) {
                continue;
            }
            let Some(ct) = self.tr.get(&c.key) else { continue };
            let basis = basis_of(&at, ct);
            if !meets(&basis, want) {
                continue;
            }
            if body_like(target) && target != Role::Mono && matches!(ct.class, Class::Script | Class::Handwriting | Class::Display) {
                continue;
            }
            let rf = pairing::role_fit_with(ct, target, vi_policy(project_vi));
            if !matches!(rf.fit, Fit::Good | Fit::Ok) {
                continue;
            }
            let ctx = self.ctx(anchor, c);
            // `styles` đã theo thứ tự cụ thể → chung; sắp ổn định theo mức, nên phần tử đầu là nhãn đúng nhất.
            let mut found: Vec<(PairStyle, pairing::StyleFit)> = styles
                .iter()
                .map(|s| (*s, pairing::pair_style(&at, ct, &ctx, *s)))
                .filter(|(_, x)| matches!(x.fit, Fit::Good | Fit::Ok))
                .collect();
            found.sort_by_key(|(_, x)| std::cmp::Reverse(x.fit));
            let hit: Vec<PairStyle> = found.iter().map(|f| f.0).collect();
            let Some((_, first)) = found.into_iter().next() else { continue };
            let (best, best_reasons, warns) = (first.fit, first.reasons, first.warnings);
            let Ok(a) = self.b.index.assess_pair(&anchor.key, ix_role(anchor_role), &c.key, ix_role(target), project_vi) else { continue };
            if a.gate == Gate::Blocked {
                continue;
            }
            // Mono là vai phụ trợ, không phải cặp chữ chính: miễn lọc cổng va chạm (Blocked do thiếu tiếng Việt vẫn giữ).
            let gate = if hit.contains(&PairStyle::MonoCompanion) { Gate::Safe } else { a.gate };
            let bonus = if rf.fit == Fit::Good { 0.05 } else { 0.0 };
            let score = (pairing::pair_score(&at, ct, &ctx) + bonus).min(1.0);
            out.push(Cand { p: c, score, gate, role_fit: rf.fit, role_reasons: rf.reasons, style_fit: best, styles: hit, style_reasons: best_reasons, warnings: warns, basis, tie: mix(anchor_seed, &c.key) });
        }
        out.sort_by(cand_order);
        // Ghép weight/width: cùng một họ nhiều face là chuyện bình thường, gộp theo bậc thay vì theo họ.
        if styles == [PairStyle::WeightWidth] {
            let mut steps = HashSet::new();
            out.retain(|c| {
                let t = self.tr.get(&c.p.key);
                let width = t.and_then(|t| t.width).map(|w| (w * 10.0).round() as i32);
                steps.insert((c.p.family.trim().to_lowercase(), c.p.weight_class, width))
            });
            if !good_only {
                out.sort_by_key(|c| c.role_fit != Fit::Good);
            }
            return out;
        }
        let mut seen = HashSet::new();
        // trước hết một family một lần (các face cùng family có thể khác phân loại), rồi mới gộp theo superfamily
        let mut names = HashSet::new();
        out.retain(|c| names.insert(c.p.family.trim().to_lowercase()));
        let key = |c: &Cand<'_>| dedupe_key(&c.p.family, &anchor.family, self.tr.get(&c.p.key).map(|t| t.class));
        base_first(&mut out, key, |c| ((gate_rank(c.gate), c.role_fit, c.style_fit), c.score), |c| &c.p.family);
        out.retain(|c| seen.insert(dedupe_key(&c.p.family, &anchor.family, self.tr.get(&c.p.key).map(|t| t.class))));
        // combo chỉ lấy mức `good` khi đã đủ; khay đối tác vẫn giữ `ok`, xếp sau
        if !good_only {
            out.sort_by_key(|c| c.role_fit != Fit::Good);
        } else if out.iter().filter(|c| c.role_fit == Fit::Good).count() >= ENOUGH_GOOD {
            out.retain(|c| c.role_fit == Fit::Good);
        }
        out
    }
}

/// Trong một nhóm gộp, đưa họ GỐC (tên là tiền tố theo từ của ứng viên đứng đầu; ngắn nhất) vào chỗ của ứng viên đứng đầu nhóm, khi cùng hạng và điểm lệch < .02.
fn base_first<T, R: PartialEq>(items: &mut [T], key: impl Fn(&T) -> String, rank: impl Fn(&T) -> (R, f32), name: impl Fn(&T) -> &str) {
    let keys: Vec<String> = items.iter().map(&key).collect();
    let mut done = HashSet::new();
    for lead in 0..items.len() {
        if !done.insert(keys[lead].as_str()) {
            continue;
        }
        let (top_rank, top_score) = rank(&items[lead]);
        let size = |t: &T| (name(t).split_whitespace().count(), name(t).chars().count());
        let best = (lead..items.len())
            .filter(|&i| keys[i] == keys[lead])
            .filter(|&i| {
                let (r, s) = rank(&items[i]);
                let lead_name = name(&items[lead]);
                let base = i == lead || lead_name.strip_prefix(name(&items[i])).is_some_and(|rest| rest.starts_with(' '));
                base && r == top_rank && top_score - s < 0.02
            })
            .min_by_key(|&i| size(&items[i]));
        if let Some(i) = best {
            // đổi chỗ trong cùng nhóm nên `keys` vẫn đúng
            items.swap(lead, i);
        }
    }
}

/// Khoá gộp "một họ": họ chị em (Roboto / Roboto Slab / Roboto Condensed) là một.
fn family_key(name: &str) -> String {
    let n: String = name.trim().nfc().collect();
    let root = pairing::family_root(&n);
    if root.is_empty() { n.to_lowercase() } else { root }
}

/// Gộp ứng viên trong MỘT vai. Giữa các nhà khác: một superfamily một chỗ. Superfamily của chính neo: mỗi phân loại một chỗ
/// (PT Sans vẫn gợi ý PT Serif, Roboto Slab vẫn gợi ý Roboto Mono), còn họ của neo không chiếm chỗ của chị em.
fn dedupe_key(family: &str, anchor_family: &str, class: Option<Class>) -> String {
    let root = family_key(family);
    let (name, anchor) = (family.trim().to_lowercase(), anchor_family.trim().to_lowercase());
    if name == anchor {
        format!("self|{root}")
    } else if anchor.strip_prefix(&name).is_some_and(|rest| rest.starts_with(' ')) {
        // họ gốc của neo ("Encode Sans" với neo "Encode Sans Semi Condensed"): luôn có chỗ riêng
        format!("base|{name}")
    } else if root == family_key(anchor_family) {
        format!("{root}|{class:?}")
    } else {
        root
    }
}

fn non_latin_for_pairing(primary: bool, rtl_tags: bool, no_cyrillic_or_greek: bool) -> bool {
    primary || (rtl_tags && no_cyrillic_or_greek)
}

/// Đổi sang họ ít dùng hơn được phép kém điểm ghép chừng này (chưa đo).
const VARIETY_SLACK: f32 = 0.25;

/// Chọn trong top-N theo thứ tự đã xếp: đổi sang họ ít dùng hơn chỉ khi KHÔNG kém ứng viên đầu về cổng, cảnh báo, và không thấp điểm ghép
/// quá `VARIETY_SLACK`. Vai không chặn: bản `good` xếp trước nên vẫn được chọn trước, bản `ok` chỉ vào khi các họ `good` đã dùng.
fn pick_varied<'a>(top: Vec<Cand<'a>>, usage: &HashMap<String, u32>) -> Option<Cand<'a>> {
    let first = top.first()?;
    let (gate, score, warns) = (gate_rank(first.gate), first.score - VARIETY_SLACK, first.warnings.len());
    top.into_iter()
        .take(TOP_N)
        .filter(|c| gate_rank(c.gate) <= gate && c.score >= score && c.warnings.len() <= warns)
        .enumerate()
        .min_by_key(|(rank, c)| (usage.get(&family_key(&c.p.family)).copied().unwrap_or(0), *rank))
        .map(|x| x.1)
}

fn cand_order(x: &Cand<'_>, y: &Cand<'_>) -> std::cmp::Ordering {
    gate_rank(x.gate)
        .cmp(&gate_rank(y.gate))
        .then(y.role_fit.cmp(&x.role_fit))
        .then(y.score.total_cmp(&x.score))
        .then(y.style_fit.cmp(&x.style_fit))
        .then(x.warnings.len().cmp(&y.warnings.len()))
        .then(x.tie.cmp(&y.tie))
        .then_with(|| x.p.key.cmp(&y.p.key))
}

/// Lỗi đầu vào theo MÃ (`err.<code>` do frontend dịch vi/en); không viết câu tiếng Việt ở backend. `detail.value` = giá trị gây lỗi.
fn coded(code: &str, value: &str) -> CmdError {
    CmdError::new(code, code).with_detail(serde_json::json!({ "value": value }))
}

fn need_role(r: &RoleRefDto) -> Result<Role, CmdError> {
    resolve_role(r).ok_or_else(|| coded("role_unknown", &r.name))
}

pub fn suggest_partners(state: &AppState, anchor: &FaceKeyDto, req: &SuggestPartnersReqDto) -> Result<PartnerPageDto, CmdError> {
    let (ar, tr) = (resolve_role(&req.anchor_role), resolve_role(&req.target_role));
    let styles = parse_styles(&req.styles)?;
    let b = bundle(state)?;
    let key = ix_of(&b, anchor)?;
    let (Some(ar), Some(tr)) = (ar, tr) else {
        return Ok(PartnerPageDto { items: vec![], total: 0, applied: applied_of(req, &styles), unavailable: vec![] });
    };
    let eff = effective_classes(state)?;
    let allowed = req.filter.as_ref().map(|q| matching_keys(state, q)).transpose()?;
    let allowed = intersect(allowed, covering_scripts(state, req.languages.as_deref().unwrap_or_default())?);
    let allowed = intersect(allowed, personality_set(state, req.contrast_axes.as_ref())?);
    let ap = b.index.profile(&key).ok_or_else(|| CmdError::not_found("face"))?;
    let scan = Scan::new(state, &b, &eff)?;
    let all = scan.partners(ap, ar, tr, &styles, req.project_vi, false, allowed.as_ref(), &HashSet::new(), &req.contrast_axes.clone().unwrap_or_default(), 0);
    let total = all.len() as u64;
    let page: Vec<&Cand> = all.iter().skip(req.offset as usize).take(req.limit.clamp(1, MAX_PAGE) as usize).collect();
    let keys: Vec<IxKey> = page.iter().map(|c| c.p.key.clone()).collect();
    let rows = rows_of(state, &b, &keys)?;
    // Thiếu hàng lưới (face vừa bị xoá khỏi thư viện giữa chừng) thì bỏ mục đó: trang có thể ngắn hơn `limit`, chấp nhận được.
    let items = page
        .into_iter()
        .filter_map(|c| {
            let mut reasons: Vec<WhyDto> = c.style_reasons.iter().map(reason_dto).collect();
            reasons.extend(c.role_reasons.iter().map(reason_dto));
            reasons.truncate(4);
            Some(PartnerDto {
                face: dto_key(&c.p.key),
                row: rows.get(&c.p.key)?.clone(),
                gate: gate_str(c.gate).into(),
                styles: c.styles.iter().map(|s| s.id().to_string()).collect(),
                role_fit: fit_dto(c.role_fit),
                style_fit: fit_dto(c.style_fit),
                reasons: with_tnum_note(tr, c.p, reasons),
                warnings: c.warnings.iter().map(reason_dto).collect(),
                basis: c.basis.clone(),
            })
        })
        .collect();
    Ok(PartnerPageDto { items, total, applied: applied_of(req, &styles), unavailable: unavailable_styles(state, ap) })
}

/// Số mục tối đa một trang `suggest_partners` (phân trang tiếp bằng `offset`).
pub const MAX_PAGE: u32 = 500;

fn applied_of(req: &SuggestPartnersReqDto, styles: &[PairStyle]) -> AppliedBasisDto {
    let id = |r: &RoleRefDto| resolve_role(r).map(role_id).unwrap_or_default();
    AppliedBasisDto {
        anchor_role: id(&req.anchor_role),
        target_role: id(&req.target_role),
        styles: styles.iter().map(|s| s.id().to_string()).collect(),
        languages: req.languages.clone().unwrap_or_default(),
        contrast_axes: req.contrast_axes.clone().unwrap_or_default(),
        unavailable_axes: unavailable_axes(&req.contrast_axes.clone().unwrap_or_default()),
    }
}

/// Harmony so ảnh chữ: font neo chưa có vector thì không bao giờ ra kết quả, phải nói vì sao.
fn unavailable_styles(state: &AppState, anchor: &FaceProfile) -> Vec<StyleUnavailableDto> {
    if anchor.embedding.is_some() {
        return vec![];
    }
    let ready = crate::services::model::model_status(state).state == crate::dto::model::ModelState::Ready;
    let code = if ready { "harmony_not_embedded" } else { "harmony_no_model" };
    vec![StyleUnavailableDto { style: PairStyle::Harmony.id().into(), code: code.into() }]
}

// ---- cột 2 ----

pub fn desk_suggest(state: &AppState, req: &DeskSuggestReqDto) -> Result<DeskPageDto, CmdError> {
    use crate::dto::analysis::SimilarOptsDto;
    let limit = req.limit.clamp(1, 100) as usize;
    let (items, total) = match req.source.as_str() {
        "fits_role" => {
            // Loại anchor TRƯỚC khi đếm và phân trang, để total và offset khớp với những gì người dùng thật sự thấy.
            let ex = req.anchor.as_ref().and_then(|a| crate::services::analysis::bundle(state).ok().and_then(|b| ix_of(&b, a).ok()));
            let o = RoleFitListOptsDto { project_vi: req.project_vi, limit: req.limit, offset: req.offset, filter: req.filter.clone() };
            let page = crate::services::suggest::role_fit_faces_excluding(state, &req.target_role, &o, ex.as_ref())?;
            let items = page.items.into_iter().map(|h| DeskItemDto { face: h.face, row: h.row, fit: Some(h.fit), reasons: h.reasons, pinned: false }).collect();
            (items, page.total)
        }
        "similar" => {
            let a = req.anchor.as_ref().ok_or_else(|| coded("anchor_required", "similar"))?;
            let o = SimilarOptsDto { k: 100, vi_only: req.project_vi, ..Default::default() };
            let allowed = req.filter.as_ref().map(|q| matching_keys(state, q)).transpose()?;
            let hits = crate::services::analysis::similar(state, a, &o)?;
            let all: Vec<_> = hits
                .into_iter()
                .filter(|h| allowed.as_ref().is_none_or(|s| s.contains(&IxKey { hash: h.face.hash_hex.clone(), index: h.face.face_index })))
                .collect();
            let t = all.len() as u64;
            let items = all
                .into_iter()
                .skip(req.offset as usize)
                .take(limit)
                .map(|h| {
                    let mut why: Vec<WhyDto> = h.same.iter().take(3).map(|ax| WhyDto { code: format!("similar_{ax}"), params: vec![] }).collect();
                    if matches!(h.source, crate::dto::analysis::SimilarSourceDto::Image | crate::dto::analysis::SimilarSourceDto::AxesAndImage) && why.len() < 3 {
                        why.push(WhyDto { code: "image_close".into(), params: vec![] });
                    }
                    DeskItemDto { face: h.face, row: h.row, fit: None, reasons: why, pinned: false }
                })
                .collect();
            (items, t)
        }
        "pinned" => {
            let id = req.case_id.ok_or_else(|| coded("case_required", "pinned"))?;
            let case = crate::services::cases::get_case(state, id)?;
            let b = bundle(state)?;
            let eff = effective_classes(state)?;
            let role = resolve_role(&req.target_role);
            let allowed = req.filter.as_ref().map(|q| matching_keys(state, q)).transpose()?;
            let mut v = Vec::new();
            for f in &case.faces {
                let Some(row) = f.row.clone() else { continue };
                if f.missing {
                    continue;
                }
                let k = IxKey { hash: f.key.hash_hex.clone(), index: f.key.face_index };
                if allowed.as_ref().is_some_and(|s| !s.contains(&k)) {
                    continue;
                }
                let (fit, reasons) = match (role, b.index.profile(&k)) {
                    (Some(r), Some(p)) => {
                        let x = pairing::role_fit_with(&traits_of(&b, p, &eff), r, vi_policy(req.project_vi));
                        (Some(fit_dto(x.fit)), with_tnum_note(r, p, x.reasons.iter().map(reason_dto).collect()))
                    }
                    _ => (None, vec![]),
                };
                v.push(DeskItemDto { face: f.key.clone(), row, fit, reasons, pinned: true });
            }
            let t = v.len() as u64;
            (v.into_iter().skip(req.offset as usize).take(limit).collect(), t)
        }
        other => return Err(coded("source_unknown", other)),
    };
    Ok(DeskPageDto { source: req.source.clone(), items, total })
}

// ---- combo ----

fn mix(seed: u64, k: &IxKey) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325 ^ seed;
    for b in k.hash.bytes().chain(k.index.to_le_bytes()) {
        h = (h ^ b as u64).wrapping_mul(0x100000001b3);
    }
    h ^= h >> 30;
    h = h.wrapping_mul(0xbf58476d1ce4e5b9);
    h ^= h >> 27;
    h = h.wrapping_mul(0x94d049bb133111eb);
    h ^ (h >> 31)
}

const MAX_ANCHORS: usize = 16;

fn fit_value(f: Fit) -> f32 {
    match f {
        Fit::Good => 1.0,
        Fit::Ok => 0.65,
        Fit::Weak => 0.3,
        Fit::Unknown => 0.4,
    }
}

/// Điểm 0–100 để hiển thị: nửa vai (trung bình mức hợp vai) + nửa cặp (mức hợp phong cách tệ nhất), trừ 8 mỗi cảnh báo (tối đa 24).
/// Chỉ có nghĩa so sánh các bộ trong cùng lần gợi ý; xếp hạng thật vẫn là thứ tự từ điển ở `suggest_combos_within`.
pub fn combo_score(role_fits: impl Iterator<Item = Fit>, style_fit: Fit, has_pair: bool, warnings: usize) -> u32 {
    let v: Vec<f32> = role_fits.map(fit_value).collect();
    let roles = if v.is_empty() { 0.0 } else { v.iter().sum::<f32>() / v.len() as f32 };
    let base = if has_pair { 0.5 * roles + 0.5 * fit_value(style_fit) } else { roles };
    let pen = (warnings.min(3) as f32) * 0.08;
    ((base - pen).clamp(0.0, 1.0) * 100.0).round() as u32
}

pub fn suggest_combos(state: &AppState, req: &SuggestCombosReqDto) -> Result<Vec<ComboSuggestionDto>, CmdError> {
    suggest_combos_within(state, req, None)
}

/// Như `suggest_combos`, mọi font KHÔNG khoá phải nằm trong `within` nếu có (MCP: chỉ font giấy phép mở).
pub(crate) fn suggest_combos_within(state: &AppState, req: &SuggestCombosReqDto, within: Option<&HashSet<IxKey>>) -> Result<Vec<ComboSuggestionDto>, CmdError> {
    if req.roles.is_empty() || req.roles.len() > 6 {
        return Err(coded("roles_invalid", &req.roles.len().to_string()));
    }
    let styles = parse_styles(&req.styles)?;
    let k_out = req.k.clamp(3, 5) as usize;
    let roles: Vec<Role> = req.roles.iter().map(need_role).collect::<Result<_, _>>()?;
    let b = bundle(state)?;
    let eff = effective_classes(state)?;
    let scan = Scan::new(state, &b, &eff)?;
    let want = req.contrast_axes.clone().unwrap_or_default();
    let name_of = |r: &RoleRefDto| r.name.trim().to_lowercase();
    let mut locked: HashMap<usize, IxKey> = HashMap::new();
    for l in &req.locked {
        let i = req.roles.iter().position(|r| name_of(r) == name_of(&l.role)).ok_or_else(|| coded("locked_role_unknown", &l.role.name))?;
        locked.insert(i, ix_of(&b, &l.face)?);
    }
    let allowed: Option<HashSet<IxKey>> = match (req.scope.as_str(), req.case_id) {
        ("case", Some(id)) => Some(
            crate::services::cases::get_case(state, id)?
                .faces
                .iter()
                .map(|f| IxKey { hash: f.key.hash_hex.clone(), index: f.key.face_index })
                .collect(),
        ),
        ("case", None) => return Err(coded("case_required", "case")),
        ("library", _) | ("", _) => None,
        (o, _) => return Err(coded("scope_unknown", o)),
    };
    let allowed = match (allowed, within) {
        (Some(a), Some(w)) => Some(a.intersection(w).cloned().collect()),
        (a, w) => a.or_else(|| w.cloned()),
    };
    let allowed = intersect(allowed, covering_scripts(state, req.languages.as_deref().unwrap_or_default())?);
    let allowed = intersect(allowed, personality_set(state, req.contrast_axes.as_ref())?);

    // Mọi font khoá đều bị chiếm trước: không vai nào khác (kể cả neo tự chọn) được lấy lại. Một font khoá ở hai vai là lỗi.
    let mut locked_keys: HashSet<IxKey> = HashSet::new();
    for (i, k) in &locked {
        if !locked_keys.insert(k.clone()) {
            return Err(coded("locked_duplicate", &req.roles[*i].name));
        }
    }

    // Neo = vai đầu: tối đa 1 face mỗi family, good trước ok, trong cùng mức xáo theo seed (tất định).
    let anchors: Vec<&FaceProfile> = if let Some(k) = locked.get(&0) {
        vec![b.index.profile(k).ok_or_else(|| CmdError::not_found("face"))?]
    } else {
        let mut pool: Vec<(Fit, u64, &FaceProfile)> = Vec::new();
        for p in b.index.profiles() {
            let Some(m) = b.meta.get(&p.key) else { continue };
            if m.missing || scan.non_latin.contains(&p.key) || (req.project_vi && p.vi_missing > 0) || allowed.as_ref().is_some_and(|s| !s.contains(&p.key)) || locked_keys.contains(&p.key) {
                continue;
            }
            let f = pairing::role_fit_with(&traits_of(&b, p, &eff), roles[0], vi_policy(req.project_vi)).fit;
            if matches!(f, Fit::Good | Fit::Ok) {
                pool.push((f, mix(req.seed, &p.key), p));
            }
        }
        pool.sort_by(|a, c| c.0.cmp(&a.0).then(a.1.cmp(&c.1)).then_with(|| a.2.key.cmp(&c.2.key)));
        let mut seen = HashSet::new();
        pool.into_iter().filter(|(_, _, p)| seen.insert(family_key(&p.family))).map(|x| x.2).take(MAX_ANCHORS).collect()
    };

    let mut out: Vec<Cand2> = Vec::new();
    // family đối tác đã dùng ở các bộ trước trong cùng lượt: càng dùng nhiều càng xếp sau
    let mut usage: HashMap<String, u32> = HashMap::new();
    for a in anchors {
        let mut used: HashSet<IxKey> = locked_keys.clone();
        used.insert(a.key.clone());
        let anchor_fit = pairing::role_fit_with(&traits_of(&b, a, &eff), roles[0], vi_policy(req.project_vi));
        let mut picks: Vec<(usize, &FaceProfile, Fit, bool)> = vec![(0, a, anchor_fit.fit, locked.contains_key(&0))];
        let mut slot_why: Vec<Vec<WhyDto>> = vec![anchor_fit.reasons.iter().take(3).map(reason_dto).collect()];
        let (mut style, mut reasons, mut warnings, mut style_fit) = (None, Vec::<WhyDto>::new(), Vec::<WhyDto>::new(), Fit::Good);
        let mut ok = true;
        for (i, role) in roles.iter().enumerate().skip(1) {
            if let Some(k) = locked.get(&i) {
                let p = b.index.profile(k).ok_or_else(|| CmdError::not_found("face"))?;
                used.insert(p.key.clone());
                let rf = pairing::role_fit_with(&traits_of(&b, p, &eff), *role, vi_policy(req.project_vi));
                picks.push((i, p, rf.fit, true));
                slot_why.push(rf.reasons.iter().take(3).map(reason_dto).collect());
                continue;
            }
            // Đối tác của neo cho vai này; không có thì bỏ cả combo.
            let top = scan.partners(a, roles[0], *role, &styles, req.project_vi, true, allowed.as_ref(), &used, &want, req.seed);
            let c = pick_varied(top, &usage);
            let Some(c) = c else {
                ok = false;
                break;
            };
            if i == 1 {
                style = c.styles.first().map(|s| s.id().to_string());
                reasons = c.style_reasons.iter().map(reason_dto).collect();
            }
            style_fit = style_fit.min(c.style_fit);
            warnings.extend(c.warnings.iter().map(reason_dto));
            if c.gate != Gate::Safe {
                warnings.push(WhyDto { code: format!("gate_{}", gate_str(c.gate)), params: vec![] });
            }
            used.insert(c.p.key.clone());
            slot_why.push(c.style_reasons.iter().chain(&c.role_reasons).take(3).map(reason_dto).collect());
            picks.push((i, c.p, c.role_fit, false));
        }
        if !ok {
            continue;
        }
        for pk in picks.iter().skip(1).filter(|pk| !pk.3) {
            *usage.entry(family_key(&pk.1.family)).or_default() += 1;
        }
        let keys: Vec<IxKey> = picks.iter().map(|p| p.1.key.clone()).collect();
        let rows = rows_of(state, &b, &keys)?;
        let slots: Vec<ComboSlotSuggestionDto> = picks
            .iter()
            .zip(slot_why)
            .filter_map(|((i, p, f, lk), why)| {
                let reasons = with_tnum_note(roles[*i], p, why);
                let basis = (*i > 0).then(|| basis_of(&scan.tr[&picks[0].1.key], &scan.tr[&p.key]));
                Some(ComboSlotSuggestionDto { role: req.roles[*i].clone(), face: dto_key(&p.key), row: rows.get(&p.key)?.clone(), fit: fit_dto(*f), locked: *lk, reasons, basis })
            })
            .collect();
        if slots.len() != picks.len() {
            continue;
        }
        // Luật cấp bộ (mềm): số họ theo template, hai Display, giấy phép lẫn, va chạm giữa các vai KHÔNG phải neo.
        let mut rules: Vec<WhyDto> = Vec::new();
        let mut penalty: u32 = 0;
        let mut group: Vec<usize> = Vec::new();
        for (n, pk) in picks.iter().enumerate() {
            let g = (0..n).find(|m| b.index.same_superfamily(&picks[*m].1.key, &pk.1.key)).map(|m| group[m]).unwrap_or(n);
            group.push(g);
        }
        let counted: Vec<(Role, usize)> = picks.iter().zip(&group).map(|(pk, g)| (roles[pk.0], *g)).collect();
        let count = pairing::family_count(&counted);
        let level = pairing::family_level(count, pairing::family_free_limit(req.template.as_deref()));
        if level != pairing::FamilyLevel::None {
            penalty += if level == pairing::FamilyLevel::Strong { 25 } else { 10 };
            rules.push(WhyDto {
                code: "family_count".into(),
                params: vec![WhyParamDto { key: "count".into(), value: count }, WhyParamDto { key: "level".into(), value: if level == pairing::FamilyLevel::Strong { 2.0 } else { 1.0 } }],
            });
        }
        if counted.iter().filter(|(r, _)| matches!(r, Role::Display | Role::Logo)).count() > 1 {
            penalty += 15;
            rules.push(WhyDto { code: "two_display".into(), params: vec![] });
        }
        if picks.iter().any(|pk| pk.1.open_license) && picks.iter().any(|pk| !pk.1.open_license) {
            penalty += 5;
            rules.push(WhyDto { code: "license_mixed".into(), params: vec![] });
        }
        let mut blocked_pairs = 0.0f32;
        for x in 1..picks.len() {
            for y in (x + 1)..picks.len() {
                if let Ok(asmt) = b.index.assess_pair(&picks[x].1.key, ix_role(roles[picks[x].0]), &picks[y].1.key, ix_role(roles[picks[y].0]), req.project_vi)
                    && asmt.gate == Gate::Blocked
                {
                    blocked_pairs += 1.0;
                }
            }
        }
        if blocked_pairs > 0.0 {
            penalty += 20;
            rules.push(WhyDto { code: "pair_clash".into(), params: vec![WhyParamDto { key: "pairs".into(), value: blocked_pairs }] });
        }
        // cảnh báo của cặp (thiếu tiếng Việt, cổng…) đứng trước luật cấp bộ để không bị cắt mất
        let pair_warnings = warnings.len();
        // không cắt: mỗi mức phạt phải còn lý do đi kèm (chỉ bỏ mục trùng hệt)
        warnings.extend(rules);
        let mut kept: Vec<WhyDto> = Vec::new();
        warnings.retain(|w| {
            let new = !kept.contains(w);
            if new {
                kept.push(w.clone());
            }
            new
        });
        let vi_missing: u32 = picks.iter().map(|p| p.1.vi_missing as u32).sum();
        let base = combo_score(picks.iter().map(|p| p.2), style_fit, picks.len() > 1, pair_warnings);
        let score = base.saturating_sub(penalty);
        // nhiều bộ cùng chạm 0 vẫn giữ thứ tự chất lượng
        let raw = base as i64 - penalty as i64;
        let fams: Vec<String> = picks.iter().map(|pk| family_key(&pk.1.family)).collect();
        out.push(Cand2 { raw, tie: mix(req.seed, &a.key), fams, dto: ComboSuggestionDto { slots, style, reasons, warnings, vi_missing, score, seed: req.seed } });
    }
    out.sort_by(|x, y| y.raw.cmp(&x.raw).then(x.tie.cmp(&y.tie)));
    let pick = mmr_select(&out.iter().map(|c| (c.raw, c.fams.clone())).collect::<Vec<_>>(), k_out, 0.7);
    Ok(pick.into_iter().map(|i| out[i].dto.clone()).collect())
}

struct Cand2 {
    raw: i64,
    tie: u64,
    fams: Vec<String>,
    dto: ComboSuggestionDto,
}

/// Family ở các vai đối tác (mọi vai trừ neo); bộ một vai thì là chính nó.
fn partner_set(f: &[String]) -> HashSet<&str> {
    f.iter().skip(usize::from(f.len() > 1)).map(String::as_str).collect()
}

/// Giống nhau giữa hai bộ: Jaccard trên tập family đối tác, không kể vị trí vai (0..1).
fn combo_sim(a: &[String], b: &[String]) -> f32 {
    let (x, y) = (partner_set(a), partner_set(b));
    let all = x.union(&y).count();
    if all == 0 {
        return 0.0;
    }
    x.intersection(&y).count() as f32 / all as f32
}

/// Chọn `k` bộ đa dạng (MMR): điểm cao nhưng không giống các bộ đã chọn. `items` = (điểm, family theo vai — neo đứng đầu), điểm giảm dần.
/// Một family đối tác chỉ có mặt trong tối đa `k/2` bộ (nới ra khi không còn bộ nào khác). Không bao giờ chọn hai bộ giống hệt.
pub fn mmr_select(items: &[(i64, Vec<String>)], k: usize, lambda: f32) -> Vec<usize> {
    let cap = (k / 2).max(1);
    let mut chosen: Vec<usize> = Vec::new();
    while chosen.len() < k {
        let pick = |capped: bool| {
            let mut best: Option<(f32, usize)> = None;
            for (i, (sc, fams)) in items.iter().enumerate() {
                if chosen.contains(&i) || chosen.iter().any(|c| items[*c].1 == *fams) {
                    continue;
                }
                if capped && partner_set(fams).iter().any(|f| chosen.iter().filter(|c| partner_set(&items[**c].1).contains(f)).count() >= cap) {
                    continue;
                }
                let sim = chosen.iter().map(|c| combo_sim(fams, &items[*c].1)).fold(0.0f32, f32::max);
                let v = lambda * (*sc as f32 / 100.0) - (1.0 - lambda) * sim;
                if best.is_none_or(|(bv, _)| v > bv + 1e-6) {
                    best = Some((v, i));
                }
            }
            best.map(|b| b.1)
        };
        match pick(true).or_else(|| pick(false)) {
            Some(i) => chosen.push(i),
            None => break,
        }
    }
    chosen
}

#[cfg(test)]
mod tests {
    use super::{Class, base_first, dedupe_key, family_key, non_latin_for_pairing};

    #[test]
    fn base_family_represents_its_group_only_when_it_is_not_worse() {
        // (khoá gộp, hạng chất lượng, điểm, tên họ) theo thứ tự đã xếp
        let run = |v: Vec<(&str, u8, f32, &str)>| {
            let mut v = v;
            base_first(&mut v, |x| x.0.to_string(), |x| (x.1, x.2), |x| x.3);
            v.iter().map(|x| x.3.to_string()).collect::<Vec<_>>()
        };
        assert_eq!(
            run(vec![("encode", 0, 0.50, "Encode Sans Semi Expanded"), ("lato", 0, 0.495, "Lato"), ("encode", 0, 0.49, "Encode Sans")]),
            ["Encode Sans", "Lato", "Encode Sans Semi Expanded"]
        );
        // họ ngắn hơn nhưng không phải họ gốc (không là tiền tố) thì không giành chỗ
        assert_eq!(run(vec![("r", 0, 0.50, "Roboto Condensed"), ("r", 0, 0.50, "Roboto Flex")])[0], "Roboto Condensed");
        // kém điểm rõ hoặc kém hạng thì không thay
        assert_eq!(run(vec![("e", 0, 0.50, "Encode Sans Expanded"), ("e", 0, 0.40, "Encode Sans")])[0], "Encode Sans Expanded");
        assert_eq!(run(vec![("e", 0, 0.50, "Encode Sans Expanded"), ("e", 1, 0.50, "Encode Sans")])[0], "Encode Sans Expanded");
    }

    #[test]
    fn the_anchors_own_superfamily_keeps_one_slot_per_class() {
        let k = |f: &str, c: Class| dedupe_key(f, "Noto Sans", Some(c));
        assert_ne!(k("Noto Serif", Class::Serif), k("Noto Sans Condensed", Class::Sans));
        assert_ne!(k("Noto Sans", Class::Sans), k("Noto Sans Condensed", Class::Sans));
        // neo là bản width: họ gốc không bị chị em cùng phân loại chiếm chỗ
        let w = |f: &str| dedupe_key(f, "Encode Sans Semi Condensed", Some(Class::Sans));
        assert_ne!(w("Encode Sans"), w("Encode Sans Expanded"));
        assert_eq!(w("Encode Sans Condensed"), w("Encode Sans Expanded"));
        // Roboto Slab → Roboto Mono
        assert_ne!(dedupe_key("Roboto Mono", "Roboto Slab", Some(Class::Mono)), dedupe_key("Roboto", "Roboto Slab", Some(Class::Sans)));
        // ngoài superfamily của neo: vẫn một họ một chỗ
        assert_eq!(k("Roboto", Class::Sans), k("Roboto Slab", Class::Slab));
    }

    #[test]
    fn width_words_do_not_split_a_superfamily() {
        assert_eq!(family_key("Encode Sans Semi Condensed"), family_key("Encode Sans"));
        assert_eq!(family_key("Archivo Extra Expanded"), family_key("Archivo"));
    }

    #[test]
    fn sibling_families_share_one_key() {
        assert_eq!(family_key("Roboto"), family_key(" roboto Slab "));
        assert_eq!(family_key("Roboto"), family_key("Roboto Condensed"));
        assert_ne!(family_key("Roboto"), family_key("Lora"));
        assert_eq!(family_key("Mono"), "mono");
    }

    #[test]
    fn arabic_fonts_declaring_cyrillic_layout_tags_but_lacking_the_letters_are_non_latin() {
        // thẻ [DFLT, arab, cyrl, grek, latn] khiến phân loại theo thẻ coi là Latin
        assert!(!crate::index_bundle::is_non_latin_primary(&["DFLT", "arab", "cyrl", "grek", "latn"], Some(1600)));
        assert!(non_latin_for_pairing(false, true, true));
        // Arial: có Cyrillic/Hy Lạp thật
        assert!(!non_latin_for_pairing(false, true, false));
        // font Latin không có Cyrillic thì không sao
        assert!(!non_latin_for_pairing(false, false, true));
    }
}
