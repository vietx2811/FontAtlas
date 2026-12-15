//! Smart Set: Font Set có luật. Thành viên được GHI RA `u.collection_items` (xem `services/smart_sets.rs`),
//! nên lọc, đếm, kích hoạt, xuất chạy như Set thường.
use std::collections::HashSet;

use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::dup_resolve::HIDDEN_LOC;
use crate::error::StoreError;
use crate::fold::vi_fold;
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

/// Một Smart Set như đang lưu (luật chưa phân tích: bản mới hơn có thể ghi dạng ta chưa hiểu).
#[derive(Debug, Clone)]
pub struct SmartRow {
    pub id: i64,
    pub rules: String,
    pub synced_stamp: Option<String>,
}

impl RuleGroup {
    pub fn conditions(&self) -> Vec<&RuleCond> {
        conditions(self)
    }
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
        // đúng thang bộ lọc: weight 100..=900, width 1..=9 (ngoài thang không bị kẹp ngầm vào biên rồi khớp nhầm)
        "weight" => matches!(c.op, Is | Gte | Lte) && c.value.as_u64().is_some_and(|n| (100..=900).contains(&n)),
        "width" => matches!(c.op, Is | Gte | Lte) && c.value.as_u64().is_some_and(|n| (1..=9).contains(&n)),
        "style_count" => matches!(c.op, Is | Gte | Lte) && c.value.as_u64().is_some_and(|n| n <= 1000),
        "name" | "family" | "postscript_name" | "style" | "path" => c.op.is_text() && filled,
        // `""` với Is/IsNot = "không rõ", như facet
        "foundry" | "designer" => (choice && c.value.is_string()) || (c.op.is_text() && filled),
        // chiều tính cách: chỉ có nhãn "cao"
        f if fontatlas_core::personality::DIMS.contains(&f) => choice && c.value.as_str() == Some("high"),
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

    pub fn smart_sets(&self) -> Result<Vec<SmartRow>, StoreError> {
        let mut st = self.conn.prepare("SELECT collection_id, rules, synced_stamp FROM u.smart_rules ORDER BY collection_id")?;
        let v = st
            .query_map([], |r| Ok(SmartRow { id: r.get(0)?, rules: r.get(1)?, synced_stamp: r.get(2)? }))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(v)
    }

    /// Đổi khi dữ liệu mà luật đọc đã đổi (bộ đếm do trigger tăng ở cả hai DB).
    pub fn smart_data_stamp(&self) -> Result<String, StoreError> {
        Ok(self.conn.query_row(
            "SELECT (SELECT value FROM meta WHERE key='smart_epoch') || '.' || (SELECT value FROM meta WHERE key='smart_rev') \
             || '.' || (SELECT n FROM u.smart_rev)",
            [],
            |r| r.get(0),
        )?)
    }

    /// Face khớp phép chữ (`op` là dạng khẳng định: Contains / BeginsWith / EndsWith), so sau khi bỏ dấu, hoa thường.
    pub fn face_ids_where_text(&self, field: &str, op: RuleOp, value: &str) -> Result<HashSet<i64>, StoreError> {
        let sql = match field {
            "name" => "SELECT face_id, coalesce(full_name, family_name || ' ' || coalesce(subfamily,'')) FROM faces".to_string(),
            "family" => "SELECT face_id, family_name FROM faces".to_string(),
            "postscript_name" => "SELECT face_id, postscript_name FROM faces".to_string(),
            "style" => "SELECT face_id, subfamily FROM faces".to_string(),
            "path" => format!("SELECT f.face_id, l.path FROM faces f JOIN file_locations l ON l.file_id = f.file_id WHERE NOT {HIDDEN_LOC}"),
            "foundry" => "SELECT face_id, name FROM face_makers WHERE kind = 'foundry'".to_string(),
            "designer" => "SELECT face_id, name FROM face_makers WHERE kind = 'designer'".to_string(),
            other => return Err(StoreError::Invalid(format!("trường chữ không hỗ trợ: {other}"))),
        };
        let needle = vi_fold(value);
        let mut out = HashSet::new();
        if needle.is_empty() {
            return Ok(out);
        }
        let mut st = self.conn.prepare(&sql)?;
        let mut rows = st.query([])?;
        while let Some(r) = rows.next()? {
            let Some(hay) = r.get::<_, Option<String>>(1)? else { continue };
            let hay = vi_fold(&hay);
            let hit = match op {
                RuleOp::Contains => hay.contains(&needle),
                RuleOp::BeginsWith => hay.starts_with(&needle),
                RuleOp::EndsWith => hay.ends_with(&needle),
                _ => false,
            };
            if hit {
                out.insert(r.get(0)?);
            }
        }
        // bản thua ở màn Trùng lặp (mọi vị trí bị ẩn) không vào set, như mọi bộ lọc khác
        if !out.is_empty() {
            let mut st = self.conn.prepare(&format!(
                "SELECT f.face_id FROM faces f
                  WHERE EXISTS (SELECT 1 FROM file_locations l WHERE l.file_id = f.file_id AND {HIDDEN_LOC})
                    AND NOT EXISTS (SELECT 1 FROM file_locations l WHERE l.file_id = f.file_id AND NOT {HIDDEN_LOC})"
            ))?;
            let mut rows = st.query([])?;
            while let Some(r) = rows.next()? {
                out.remove(&r.get(0)?);
            }
        }
        Ok(out)
    }

    /// Ghi phần CHÊNH giữa thành viên đang lưu và `face_ids` (thành viên còn lại giữ `added_at`), đóng dấu `stamp`.
    /// Trả `true` nếu danh sách thành viên đổi.
    pub fn set_smart_members(&mut self, id: i64, face_ids: &HashSet<i64>, stamp: &str) -> Result<bool, StoreError> {
        let scope: Vec<(i64, f32)> = face_ids.iter().map(|&f| (f, 0.0)).collect();
        self.load_scope(&scope)?;
        let now = now_ms();
        let out = (|| -> Result<bool, StoreError> {
            let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            tx.execute_batch(
                "CREATE TEMP TABLE IF NOT EXISTS smart_members(hash BLOB, face_index INTEGER, PRIMARY KEY (hash, face_index)) WITHOUT ROWID;
                 DELETE FROM temp.smart_members;
                 INSERT OR IGNORE INTO temp.smart_members
                   SELECT fi.hash, f.face_index FROM temp.scope sc JOIN faces f ON f.face_id = sc.face_id JOIN files fi ON fi.file_id = f.file_id;",
            )?;
            // Set vừa bị xoá giữa lúc tính: không ghi gì
            if tx.execute("UPDATE u.smart_rules SET synced_stamp=?2 WHERE collection_id=?1", params![id, stamp])? == 0 {
                return Ok(false);
            }
            let removed = tx.execute(
                "DELETE FROM u.collection_items WHERE collection_id=?1 AND NOT EXISTS \
                 (SELECT 1 FROM temp.smart_members m WHERE m.hash = collection_items.hash AND m.face_index = collection_items.face_index)",
                [id],
            )?;
            let added = tx.execute(
                "INSERT OR IGNORE INTO u.collection_items(collection_id,hash,face_index,added_at) SELECT ?1, hash, face_index, ?2 FROM temp.smart_members",
                params![id, now],
            )?;
            tx.commit()?;
            Ok(removed + added > 0)
        })();
        self.clear_scope();
        out
    }

    /// Với Smart Set ĐANG BẬT: số font khớp luật mà chưa được set này bật (file còn trên đĩa). Đọc cả library và user.
    pub fn smart_new_matches(&self) -> Result<std::collections::HashMap<i64, u32>, StoreError> {
        let mut st = self.conn.prepare(
            "SELECT i.collection_id, count(*) FROM u.smart_rules s JOIN u.collection_items i ON i.collection_id = s.collection_id
             WHERE EXISTS (SELECT 1 FROM u.activation_reasons r WHERE r.reason = 'collection:' || s.collection_id)
               AND NOT EXISTS (SELECT 1 FROM u.activation_reasons r WHERE r.hash = i.hash AND r.reason = 'collection:' || s.collection_id)
               AND NOT EXISTS (SELECT 1 FROM u.smart_skipped k WHERE k.collection_id = i.collection_id AND k.hash = i.hash)
               AND EXISTS (SELECT 1 FROM files fi JOIN file_locations l ON l.file_id = fi.file_id WHERE fi.hash = i.hash AND l.missing = 0)
             GROUP BY i.collection_id",
        )?;
        let v = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<rusqlite::Result<_>>()?;
        Ok(v)
    }

    /// Thay danh sách font lần bật gần nhất của set này không bật được (rỗng = xoá).
    pub fn set_smart_skipped(&mut self, id: i64, hashes: &[[u8; 32]]) -> Result<(), StoreError> {
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        tx.execute("DELETE FROM u.smart_skipped WHERE collection_id=?1", [id])?;
        for h in hashes {
            tx.execute("INSERT OR IGNORE INTO u.smart_skipped(collection_id,hash) VALUES (?1,?2)", params![id, &h[..]])?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Số họ của một tập face.
    pub fn count_families(&self, face_ids: &HashSet<i64>) -> Result<u32, StoreError> {
        let scope: Vec<(i64, f32)> = face_ids.iter().map(|&f| (f, 0.0)).collect();
        self.load_scope(&scope)?;
        let n = self.conn.query_row(
            "SELECT count(DISTINCT f.family_key) FROM temp.scope sc JOIN faces f ON f.face_id = sc.face_id",
            [],
            |r| r.get(0),
        );
        self.clear_scope();
        Ok(n?)
    }
}
