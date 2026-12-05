//! DTO chỉ báo "AI đang nối / đang gọi". Chỉ có tên app AI, mã tool và giờ; không tham số, không tên font.
use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename_all = "snake_case")]
pub enum AiClientKindDto {
    ClaudeDesktop,
    ClaudeCode,
    Codex,
    Chatgpt,
    Cursor,
    Vscode,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AiClientDto {
    pub kind: AiClientKindDto,
    /// Nhãn hiển thị; `other` = `clientInfo.name` đã làm sạch.
    pub name: String,
    /// Tiến trình MCP của app AI này đang chạy.
    pub open: bool,
    pub busy: bool,
    /// Số lượt gọi từ lúc app mở, chỉ tăng: giao diện nháy khi số này tăng (lượt gọi ngắn hơn nhịp phát vẫn thấy).
    pub calls: u32,
    /// Mã tool gần nhất, cập nhật ngay khi bắt đầu gọi (giao diện tự dịch).
    pub last_tool: Option<String>,
    /// Lượt gần nhất đã xong có thành công không; `None` = đang chạy hoặc chưa biết.
    pub last_ok: Option<bool>,
    /// Epoch giây; chỉ ghi khi FontAtlas đang mở. `None` = mới nối, chưa gọi.
    #[ts(type = "number | null")]
    pub last_used_at: Option<i64>,
    /// PNG 32 px (base64, không có tiền tố `data:`) lấy từ app đã cài; `None` = giao diện dùng chữ viết tắt.
    pub icon_png: Option<String>,
}

/// Cũng là payload sự kiện `ai-presence` (ảnh chụp đầy đủ).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AiPresenceDto {
    pub busy: bool,
    pub clients: Vec<AiClientDto>,
}
