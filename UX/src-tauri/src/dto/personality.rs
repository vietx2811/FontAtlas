//! Tính cách Aaker: chỉ mức `high` được xuất ra.
use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename_all = "snake_case")]
pub enum PersonalityDimDto {
    Sincerity,
    Excitement,
    Competence,
    Sophistication,
    Ruggedness,
}

impl PersonalityDimDto {
    pub const ALL: [PersonalityDimDto; 5] = [Self::Sincerity, Self::Excitement, Self::Competence, Self::Sophistication, Self::Ruggedness];

    /// Khoá dùng trong DB, luật Smart Set và file mô hình.
    pub fn key(self) -> &'static str {
        fontatlas_core::personality::DIMS[self as usize]
    }

    pub fn from_key(key: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|d| d.key() == key)
    }
}

/// Một chiều mà font đạt mức cao.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct PersonalityDto {
    pub dim: PersonalityDimDto,
    /// 0..1 (thang của nguồn chấm).
    pub score: f32,
    pub confidence: f32,
    /// `claude` (họ Google Fonts) | `head` (mô hình đo trên chữ).
    pub source: String,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct PersonalityFacetDto {
    pub dim: PersonalityDimDto,
    pub faces: u32,
    pub families: u32,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct PersonalityDimInfoDto {
    pub dim: PersonalityDimDto,
    /// `false`: chưa kiểm chứng đủ (UI ghi Beta trong tooltip).
    pub validated: bool,
}

/// Chiều được hiển thị (lấy từ file mô hình; rỗng = ẩn cả khối) và tiến độ chấm.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct PersonalityInfoDto {
    pub model_version: String,
    pub dims: Vec<PersonalityDimInfoDto>,
    pub scored: u32,
    pub total: u32,
}
