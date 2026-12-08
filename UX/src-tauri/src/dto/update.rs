//! DTO của tự cập nhật. Một ảnh chụp trạng thái dùng cho cả lệnh lẫn sự kiện `update-status`.
use serde::Serialize;
use ts_rs::TS;

use crate::error::CmdError;

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UpdateStatusDto {
    /// `disabled`: bản này không tự cập nhật được (chưa có khoá công khai, bản debug không chỉ định feed, không phải macOS).
    #[ts(type = "'disabled' | 'idle' | 'checking' | 'upToDate' | 'available' | 'downloading' | 'ready' | 'installing'")]
    pub phase: String,
    pub current_version: String,
    /// Bản mới tìm thấy (từ `available` trở đi).
    pub version: Option<String>,
    pub notes: Option<String>,
    pub date: Option<String>,
    #[ts(type = "number")]
    pub downloaded_bytes: u64,
    #[ts(type = "number | null")]
    pub total_bytes: Option<u64>,
    /// ms kể từ epoch của lần kiểm xong gần nhất.
    #[ts(type = "number | null")]
    pub checked_at: Option<i64>,
    /// Lần kiểm gần nhất là tự động lúc mở app (giao diện không nên báo lỗi ồn ào).
    pub automatic: bool,
    /// Lỗi gần nhất; `phase` vẫn là bước có thể thử lại.
    pub error: Option<CmdError>,
}
