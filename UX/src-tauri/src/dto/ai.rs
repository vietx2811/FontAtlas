//! DTO "Kết nối AI". Giao diện chỉ gửi id app, hành động và token; không bao giờ gửi đường dẫn, lệnh hay nội dung.
use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename_all = "snake_case")]
pub enum AiAppIdDto {
    ClaudeDesktop,
    ClaudeCode,
    Cursor,
    Codex,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename_all = "snake_case")]
pub enum AiStatusDto {
    NotInstalled,
    NotConnected,
    Connected,
    /// Mục của ta nhưng trỏ tới bản app khác: nối lại bằng `action: connect`.
    NeedsRelink,
    /// Có mục `fontatlas` không phải của ta: không đè, không gỡ.
    ForeignEntry,
    Unreadable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename_all = "snake_case")]
pub enum AiMethodDto {
    File,
    Cli,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename_all = "snake_case")]
pub enum AiActionDto {
    Connect,
    Disconnect,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AiAppStatusDto {
    pub id: AiAppIdDto,
    pub name: String,
    pub status: AiStatusDto,
    pub method: AiMethodDto,
    /// Rút gọn `~`, chỉ để hiển thị.
    pub config_path: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AiPreviewDto {
    /// Dùng một lần cho `ai_connect_apply`.
    pub token: String,
    pub action: AiActionDto,
    pub method: AiMethodDto,
    /// File sẽ sửa, hoặc lệnh sẽ chạy.
    pub target: String,
    /// CHỈ mục `fontatlas` sẽ thêm hoặc bỏ.
    pub addition: String,
    pub will_backup: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AiApplyDto {
    pub status: AiStatusDto,
    pub backup_path: Option<String>,
}
