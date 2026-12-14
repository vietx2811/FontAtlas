//! Smart Set: Font Set có luật. Thành viên được GHI RA `u.collection_items` (xem `services/smart_sets.rs`),
//! nên lọc, đếm, kích hoạt, xuất chạy như Set thường.
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::StoreError;
use crate::open::{Store, now_ms};

/// Phiên bản của JSON luật; luật lạ (bản mới hơn) bị từ chối, không đoán.
const RULES_VERSION: u64 = 1;
/// Chặn luật bất thường làm mỗi lần đồng bộ chạy quá lâu.
const MAX_CONDITIONS: usize = 100;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RuleMatch {
    All,
    Any,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RuleOp {
    Is,
    IsNot,
    Contains,
    NotContains,
    BeginsWith,
    NotBeginsWith,
    EndsWith,
    NotEndsWith,
    Gte,
    Lte,
}

impl RuleOp {
    pub fn is_text(self) -> bool {
        use RuleOp::*;
        matches!(self, Contains | NotContains | BeginsWith | NotBeginsWith | EndsWith | NotEndsWith)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RuleCond {
    pub field: String,
    pub op: RuleOp,
    pub value: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Rule {
    Group(RuleGroup),
    Cond(RuleCond),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RuleGroup {
    pub r#match: RuleMatch,
    pub rules: Vec<Rule>,
}

pub fn parse_rules(json: &str) -> Result<RuleGroup, StoreError> {
    let bad = |m: &str| StoreError::Invalid(format!("luật Smart Set: {m}"));
    let mut v: Value = serde_json::from_str(json).map_err(|_| bad("không phải JSON"))?;
    let version = v.as_object_mut().and_then(|o| o.remove("v"));
    if version.and_then(|x| x.as_u64()) != Some(RULES_VERSION) {
        return Err(bad("phiên bản không hỗ trợ"));
    }
    let g: RuleGroup = serde_json::from_value(v).map_err(|_| bad("sai cấu trúc"))?;
    validate(&g)?;
    Ok(g)
}

pub fn rules_to_json(g: &RuleGroup) -> String {
    let mut v = serde_json::to_value(g).unwrap_or_default();
    v["v"] = RULES_VERSION.into();
    v.to_string()
}

/// Nhóm lồng đúng một cấp; mỗi trường chỉ nhận phép và kiểu giá trị của nó.
fn validate(root: &RuleGroup) -> Result<(), StoreError> {
    let mut n = 0;
    for r in &root.rules {
        match r {
            Rule::Cond(c) => {
                n += 1;
                validate_cond(c)?;
            }
            Rule::Group(g) => {
                for r in &g.rules {
                    let Rule::Cond(c) = r else {
                        return Err(StoreError::Invalid("luật Smart Set: nhóm chỉ lồng một cấp".into()));
                    };
                    n += 1;
                    validate_cond(c)?;
                }
            }
        }
    }
    if n > MAX_CONDITIONS {
        return Err(StoreError::Invalid(format!("luật Smart Set: tối đa {MAX_CONDITIONS} điều kiện")));
    }
    Ok(())
}

fn validate_cond(c: &RuleCond) -> Result<(), StoreError> {
    use RuleOp::*;
    let choice = matches!(c.op, Is | IsNot);
    let filled = c.value.as_str().is_some_and(|s| !s.trim().is_empty());
    let ok = match c.field.as_str() {
        "class" | "subclass" | "license" | "format" | "lang" | "ot_feature" | "gf_tag" => choice && filled,
        "vi" => choice && matches!(c.value.as_str(), Some("full" | "supported")),
        "tag" | "source" | "set" => choice && c.value.as_i64().is_some(),
        "favorite" | "variable" | "italic" | "color" => c.op == Is && c.value.is_boolean(),
        "weight" | "width" | "style_count" => matches!(c.op, Is | Gte | Lte) && c.value.as_u64().is_some_and(|n| n <= 1000),
        "name" | "family" | "postscript_name" | "style" | "path" => c.op.is_text() && filled,
        // `""` với Is/IsNot = "không rõ", như facet
        "foundry" | "designer" => (choice && c.value.is_string()) || (c.op.is_text() && filled),
        // điều kiện nhập từ app khác mà Font Atlas chưa hiểu: giữ nguyên, không tính
        "unsupported" => true,
        _ => false,
    };
    ok.then_some(()).ok_or_else(|| StoreError::Invalid(format!("luật Smart Set: điều kiện không hợp lệ ({})", c.field)))
}

fn conditions(g: &RuleGroup) -> Vec<&RuleCond> {
    g.rules
        .iter()
        .flat_map(|r| match r {
            Rule::Cond(c) => vec![c],
            Rule::Group(g) => conditions(g),
        })
        .collect()
}

impl Store {
    /// `set` chỉ được trỏ tới Set thường: Set thông minh trỏ nhau có thể tạo vòng.
    fn check_set_refs(&self, g: &RuleGroup) -> Result<(), StoreError> {
        for c in conditions(g).into_iter().filter(|c| c.field == "set") {
            if self.is_smart_set(c.value.as_i64().unwrap_or_default())? {
                return Err(StoreError::Invalid("luật Smart Set: không tham chiếu được Smart Set khác".into()));
            }
        }
        Ok(())
    }

    pub fn is_smart_set(&self, id: i64) -> Result<bool, StoreError> {
        Ok(self.conn.query_row("SELECT EXISTS (SELECT 1 FROM u.smart_rules WHERE collection_id=?1)", [id], |r| r.get(0))?)
    }

    pub fn create_smart_set(&mut self, name: &str, color: Option<&str>, rules: &RuleGroup) -> Result<i64, StoreError> {
        validate(rules)?;
        self.check_set_refs(rules)?;
        let now = now_ms();
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        tx.execute(
            "INSERT INTO u.collections(name,color,created_at,updated_at) VALUES (?1,?2,?3,?3)",
            params![name, color, now],
        )?;
        let id = tx.last_insert_rowid();
        tx.execute(
            "INSERT INTO u.smart_rules(collection_id,rules,updated_at) VALUES (?1,?2,?3)",
            params![id, rules_to_json(rules), now],
        )?;
        tx.commit()?;
        Ok(id)
    }

    /// Đổi luật của một Smart Set (không biến Set thường thành Set thông minh).
    pub fn set_smart_rules(&mut self, id: i64, rules: &RuleGroup) -> Result<(), StoreError> {
        validate(rules)?;
        self.check_set_refs(rules)?;
        let n = self.conn.execute(
            "UPDATE u.smart_rules SET rules=?2, synced_stamp=NULL, updated_at=?3 WHERE collection_id=?1",
            params![id, rules_to_json(rules), now_ms()],
        )?;
        if n == 0 {
            return Err(StoreError::NotFound(format!("Smart Set #{id}")));
        }
        Ok(())
    }

    /// `None` = không phải Smart Set. Luật do bản mới hơn ghi → lỗi (không ai được hiểu là "rỗng").
    pub fn smart_rules(&self, id: i64) -> Result<Option<RuleGroup>, StoreError> {
        let json: Option<String> = self
            .conn
            .query_row("SELECT rules FROM u.smart_rules WHERE collection_id=?1", [id], |r| r.get(0))
            .optional()?;
        json.map(|j| parse_rules(&j)).transpose()
    }
}
