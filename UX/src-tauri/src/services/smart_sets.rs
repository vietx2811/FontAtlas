//! Smart Set: tính luật bằng đúng đường lọc của Library và ghi thành viên ra `collection_items`.
use std::collections::HashSet;
use std::sync::{Arc, Mutex, Weak};

use fontatlas_store::{FaceQuery, Rule, RuleCond, RuleGroup, RuleOp, parse_rules};
use serde_json::Value;

use crate::dto::personality::PersonalityDimDto;
use crate::dto::langs::{LangFilterDto, LangLevelDto};
use crate::dto::library::{CollectionDto, FaceQueryDto, ViFilterDto};
use crate::dto::smart::{RuleGroupDto, SmartPreviewDto};
use crate::error::CmdError;
use crate::index_bundle::IndexBundle;
use crate::services::library::{scope_of, to_store_query};
use crate::state::AppState;

/// Đồng bộ ở đường ĐỌC: lỗi (DB đang bận lúc quét…) chỉ ghi log, lần sau tự đúng.
pub fn refresh(state: &AppState) {
    if let Err(e) = sync(state) {
        log::warn!("đồng bộ Smart Set: {e:?}");
    }
}

/// Tính lại các Smart Set có dữ liệu đã đổi kể từ lần trước; trả id các set đổi thành viên.
pub fn sync(state: &AppState) -> Result<Vec<i64>, CmdError> {
    sync_where(state, None)
}

/// Chỉ đồng bộ set `id` (Set thường: không làm gì) — bật/xem một set không phụ thuộc Smart Set khác.
pub fn sync_set(state: &AppState, id: i64) -> Result<Vec<i64>, CmdError> {
    sync_where(state, Some(id))
}

fn sync_where(state: &AppState, only: Option<i64>) -> Result<Vec<i64>, CmdError> {
    let mut rows = state.with_store(|s| Ok(s.smart_sets()?))?;
    rows.retain(|r| only.is_none_or(|id| r.id == id));
    // luật do bản mới hơn ghi: để nguyên thành viên, không đoán
    let sets: Vec<_> = rows.into_iter().filter_map(|r| Some((parse_rules(&r.rules).ok()?, r))).collect();
    if sets.is_empty() {
        return Ok(Vec::new());
    }
    if sets.iter().any(|(g, _)| needs_gf(g)) {
        crate::services::gf_tags::sync(state)?;
    }
    // đọc TRƯỚC khi tính: thay đổi xảy ra giữa chừng làm dấu lệch nên lần sau tính lại
    let data = state.with_store(|s| Ok(s.smart_data_stamp()?))?;
    let mut changed = Vec::new();
    for (rules, row) in sets {
        let uses_index = rules.conditions().iter().any(|c| matches!(c.field.as_str(), "class" | "subclass"));
        let stamp = if uses_index { format!("{data}.{}", index_stamp(state)?) } else { data.clone() };
        if row.synced_stamp.as_deref() == Some(stamp.as_str()) {
            continue;
        }
        let ids = evaluate(state, &rules)?;
        if state.with_store(|s| Ok(s.set_smart_members(row.id, &ids, &stamp)?))? {
            changed.push(row.id);
        }
    }
    Ok(changed)
}

/// Thành viên tính ngay từ luật (cùng `evaluate` mà `sync` dùng), KHÔNG ghi gì: cho tiến trình chỉ đọc (MCP).
/// `None` = Set thường, hoặc luật do bản mới hơn ghi → dùng thành viên đã lưu.
pub fn live_members(state: &AppState, id: i64) -> Result<Option<HashSet<i64>>, CmdError> {
    let row = state.with_store(|s| Ok(s.smart_sets()?))?.into_iter().find(|r| r.id == id);
    let Some(rules) = row.and_then(|r| parse_rules(&r.rules).ok()) else { return Ok(None) };
    evaluate(state, &rules).map(Some)
}

/// Như `refresh`, chỉ cho một set.
pub fn refresh_set(state: &AppState, id: i64) {
    if let Err(e) = sync_set(state, id) {
        log::warn!("smart set sync: {e:?}");
    }
}

/// Luật đọc bảng dẫn xuất từ khớp Google Fonts.
fn needs_gf(g: &RuleGroup) -> bool {
    g.conditions().iter().any(|c| matches!(c.field.as_str(), "gf_tag" | "designer") || PersonalityDimDto::from_key(&c.field).is_some())
}

/// DTO → luật đã kiểm (cùng một bộ kiểm với JSON đang lưu).
fn rules_of(dto: &RuleGroupDto) -> Result<RuleGroup, CmdError> {
    let mut v = serde_json::to_value(dto).map_err(|e| CmdError::invalid_arg(format!("rules: {e}")))?;
    v["v"] = 1.into();
    Ok(parse_rules(&v.to_string())?)
}

fn collection(state: &AppState, id: i64) -> Result<CollectionDto, CmdError> {
    crate::services::library::list_collections(state)?.into_iter().find(|c| c.id == id).ok_or_else(|| CmdError::not_found("Smart Set"))
}

pub fn create(state: &AppState, name: &str, color: Option<&str>, rules: &RuleGroupDto) -> Result<CollectionDto, CmdError> {
    let name = name.trim();
    if name.is_empty() {
        return Err(CmdError::invalid_arg("tên collection trống"));
    }
    let rules = rules_of(rules)?;
    let id = state.with_store(|s| Ok(s.create_smart_set(name, color, &rules)?))?;
    collection(state, id)
}

pub fn update(state: &AppState, id: i64, rules: &RuleGroupDto) -> Result<CollectionDto, CmdError> {
    let rules = rules_of(rules)?;
    state.with_store(|s| Ok(s.set_smart_rules(id, &rules)?))?;
    collection(state, id)
}

/// `None` = Set thường.
pub fn rules(state: &AppState, id: i64) -> Result<Option<RuleGroupDto>, CmdError> {
    let Some(g) = state.with_store(|s| Ok(s.smart_rules(id)?))? else { return Ok(None) };
    let v = serde_json::to_value(&g).map_err(|e| CmdError::internal(format!("rules: {e}")))?;
    serde_json::from_value(v).map(Some).map_err(|e| CmdError::internal(format!("rules: {e}")))
}

pub fn preview_dto(state: &AppState, rules: &RuleGroupDto) -> Result<SmartPreviewDto, CmdError> {
    preview(state, &rules_of(rules)?)
}

/// Đếm font khớp mà không tạo gì.
pub fn preview(state: &AppState, rules: &RuleGroup) -> Result<SmartPreviewDto, CmdError> {
    if needs_gf(rules) {
        crate::services::gf_tags::sync(state)?;
    }
    let ids = evaluate(state, rules)?;
    let families = state.with_store(|s| Ok(s.count_families(&ids)?))?;
    Ok(SmartPreviewDto { faces: ids.len() as u32, families })
}

/// Đổi mỗi khi Index phân tích được dựng lại (luật class đọc Index, không đọc bảng). Duy nhất giữa các lần chạy app.
fn index_stamp(state: &AppState) -> Result<String, CmdError> {
    static SEEN: Mutex<Option<(Weak<IndexBundle>, u128)>> = Mutex::new(None);
    let b = crate::services::analysis::bundle(state)?;
    let mut seen = SEEN.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((w, id)) = seen.as_ref()
        && w.upgrade().is_some_and(|a| Arc::ptr_eq(&a, &b))
    {
        return Ok(id.to_string());
    }
    let id = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or_default();
    *seen = Some((Arc::downgrade(&b), id));
    Ok(id.to_string())
}

/// Tập face khớp luật. Không còn điều kiện nào tính được → rỗng (không bao giờ là cả thư viện).
pub fn evaluate(state: &AppState, group: &RuleGroup) -> Result<HashSet<i64>, CmdError> {
    Ok(evaluate_group(state, group)?.unwrap_or_default())
}

/// `None` = nhóm không có điều kiện nào tính được (chỉ `unsupported`, hoặc rỗng): nhóm cha bỏ qua nó như một điều kiện chưa hiểu,
/// không coi là "không khớp font nào" (không thì một nhóm lồng như vậy làm rỗng cả set All).
fn evaluate_group(state: &AppState, group: &RuleGroup) -> Result<Option<HashSet<i64>>, CmdError> {
    let mut parts = Vec::new();
    for r in &group.rules {
        match r {
            Rule::Group(g) => parts.extend(evaluate_group(state, g)?),
            Rule::Cond(c) if c.field == "unsupported" => {}
            Rule::Cond(c) => parts.push(eval_cond(state, c)?),
        }
    }
    let mut parts = parts.into_iter();
    let Some(mut out) = parts.next() else { return Ok(None) };
    for p in parts {
        match group.r#match {
            fontatlas_store::RuleMatch::All => out.retain(|x| p.contains(x)),
            fontatlas_store::RuleMatch::Any => out.extend(p),
        }
    }
    Ok(Some(out))
}

fn eval_cond(state: &AppState, c: &RuleCond) -> Result<HashSet<i64>, CmdError> {
    use RuleOp::*;
    let (op, negate) = match c.op {
        IsNot => (Is, true),
        NotContains => (Contains, true),
        NotBeginsWith => (BeginsWith, true),
        NotEndsWith => (EndsWith, true),
        other => (other, false),
    };
    // `favorite is false` không có bộ lọc riêng: lấy phần bù của "yêu thích"
    let negate = negate ^ (c.field == "favorite" && c.value == Value::Bool(false));
    let hit = if op.is_text() {
        let value = c.value.as_str().unwrap_or_default();
        state.with_store(|s| Ok(s.face_ids_where_text(&c.field, op, value)?))?
    } else {
        let q = facet_query(&c.field, op, &c.value);
        let scope = scope_of(state, &q)?;
        let sq = to_store_query(&q);
        state.with_store(|s| Ok(s.face_ids_matching(&sq, scope.as_deref())?))?.into_iter().collect()
    };
    if !negate {
        return Ok(hit);
    }
    let all = state.with_store(|s| Ok(s.face_ids_matching(&FaceQuery { include_missing: true, ..Default::default() }, None)?))?;
    Ok(all.into_iter().filter(|x| !hit.contains(x)).collect())
}

/// Truy vấn Library chỉ có đúng một điều kiện (cả file đang thiếu: ổ rút ra không làm rơi thành viên).
fn facet_query(field: &str, op: RuleOp, value: &Value) -> FaceQueryDto {
    let mut q = FaceQueryDto { include_missing: true, ..Default::default() };
    let text = || value.as_str().unwrap_or_default().to_string();
    let id = value.as_i64().unwrap_or_default();
    let flag = value.as_bool().unwrap_or_default();
    let range = |min: u16, max: u16| {
        let n = u16::try_from(value.as_u64().unwrap_or_default()).unwrap_or(u16::MAX).clamp(min, max);
        Some(match op {
            RuleOp::Gte => [n, max],
            RuleOp::Lte => [min, n],
            _ => [n, n],
        })
    };
    match field {
        "class" => q.classes = vec![text()],
        "subclass" => q.subclasses = vec![text()],
        "tag" => q.tag_ids = vec![id],
        "license" => q.license = vec![text()],
        "format" => q.formats = vec![text()],
        "lang" => q.langs = vec![LangFilterDto { code: text(), level: LangLevelDto::Full }],
        "vi" => q.vi = Some(if value == "full" { ViFilterDto::Full } else { ViFilterDto::Supported }),
        "ot_feature" => q.ot_features = vec![text()],
        "gf_tag" => q.gf_tags = vec![text()],
        "foundry" => q.foundries = vec![fontatlas_store::vi_fold(&text())],
        "designer" => q.designers = vec![fontatlas_store::vi_fold(&text())],
        "source" => q.source_ids = vec![id],
        "set" => q.collection_id = Some(id),
        "favorite" => q.favorites_only = true,
        "variable" => q.variable = Some(flag),
        "italic" => q.italic = Some(flag),
        "color" => q.color = Some(flag),
        "weight" => q.weight_class = range(100, 900),
        "width" => q.width_class = range(1, 9),
        "style_count" => {
            let n = u32::try_from(value.as_u64().unwrap_or_default()).unwrap_or(u32::MAX);
            q.style_count = Some(match op {
                RuleOp::Gte => [n, u32::MAX],
                RuleOp::Lte => [0, n],
                _ => [n, n],
            });
        }
        f if PersonalityDimDto::from_key(f).is_some() => q.personality = PersonalityDimDto::from_key(f).map(|d| vec![d]),
        // trường chưa biết đã bị `parse_rules` chặn; không để lọt thành "không lọc"
        _ => q.face_keys = Some(Vec::new()),
    }
    q
}
