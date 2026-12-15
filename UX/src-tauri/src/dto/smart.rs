//! DTO Smart Set. Luật đi qua IPC đúng cấu trúc JSON đang lưu (không kèm `v`: app tự đóng dấu phiên bản).
use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename_all = "snake_case")]
pub enum RuleMatchDto {
    All,
    Any,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename_all = "snake_case")]
pub enum RuleOpDto {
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

/// `field`: class | subclass | tag | license | format | lang | vi | ot_feature | gf_tag | foundry | designer | source | set |
/// favorite | variable | italic | color | weight | width | style_count | name | family | postscript_name | style | path | sincerity | excitement | competence |
/// sophistication | ruggedness (tính cách: chỉ `is`/`is_not` với value "high") | unsupported.
/// `value`: mã/khoá tiếng Anh (chuỗi), id (số: tag, source, set), số, hoặc bool.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct RuleCondDto {
    pub field: String,
    pub op: RuleOpDto,
    #[ts(type = "string | number | boolean")]
    pub value: serde_json::Value,
}

/// Điều kiện hoặc nhóm con (chỉ lồng một cấp).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(untagged)]
#[ts(export)]
pub enum RuleDto {
    Group(RuleGroupDto),
    Cond(RuleCondDto),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct RuleGroupDto {
    pub r#match: RuleMatchDto,
    pub rules: Vec<RuleDto>,
}

/// Số font / họ khớp luật đang soạn.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct SmartPreviewDto {
    pub faces: u32,
    pub families: u32,
}
