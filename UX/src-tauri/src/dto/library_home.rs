//! DTO Thư viện (Library). Khớp UX/api/libraryTypes.ts của 05. Không đường dẫn font, chỉ đường dẫn gốc Thư viện (của chính người dùng).
use serde::Serialize;
use ts_rs::TS;

/// Bản Library của một font: đã có / đang chép nền / chưa có.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub enum LibraryStateDto {
    #[serde(rename = "in")]
    #[ts(rename = "in")]
    In,
    #[serde(rename = "copying")]
    #[ts(rename = "copying")]
    Copying,
    #[serde(rename = "none")]
    #[ts(rename = "none")]
    None,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct LibraryQueueDto {
    pub pending: u32,
    pub copying: u32,
    pub failed: u32,
    #[ts(type = "number")]
    pub bytes_pending: u64,
    /// Đang nhường hoặc người dùng tạm dừng.
    pub paused: bool,
    /// Dừng vì ổ gần đầy (còn < 1 GB); tiếp tục được khi đã có chỗ.
    pub disk_low: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct LibraryStatusDto {
    #[ts(type = "number")]
    pub source_id: i64,
    pub path: String,
    pub writable: bool,
    #[ts(type = "number")]
    pub size_bytes: u64,
    #[ts(type = "number")]
    pub font_count: u64,
    #[ts(type = "number")]
    pub free_bytes: u64,
    /// `icloud` | `google_drive` | `dropbox` | `onedrive` | null.
    pub cloud_warning: Option<String>,
    /// Phần mở rộng cho QA/hiển thị: hàng đợi sao chép nền.
    pub queue: LibraryQueueDto,
    /// Vị trí Library cũ không dùng được nên đã về mặc định (đường dẫn cũ để hiện cảnh báo); thiếu = bình thường.
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub root_reset_from: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct LibraryLocationCheckDto {
    pub writable: bool,
    #[ts(type = "number")]
    pub free_bytes: u64,
    pub cloud_warning: Option<String>,
    /// Vì sao KHÔNG dùng được làm gốc Library: `not_absolute` | `system_dir` | `nested` | `overlaps_source` | `not_empty` | `not_writable` |
    /// `not_enough_space`; thiếu = dùng được.
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct LibrarySyncPreviewDto {
    pub to_copy: u32,
    pub already_there: u32,
    #[ts(type = "number")]
    pub bytes: u64,
    #[ts(type = "number")]
    pub free_bytes: u64,
}

/// Thả file font: `queued` file được chép nền (`task_id` rỗng nếu không có gì), `already_in_library` file trùng hash đã có.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct LibraryImportDto {
    pub task_id: String,
    pub queued: u32,
    pub already_in_library: u32,
    /// File bị bỏ qua kèm lý do (`not_font` | `missing` | `invalid_font` | `unreadable` | `cloud_not_downloaded` | `adobe_managed`); chỉ tên file.
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skipped: Option<Vec<LibrarySkippedDto>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct LibrarySkippedDto {
    pub name: String,
    pub reason: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct LibraryEnqueueDto {
    pub queued: u32,
    pub already: u32,
    /// Không chép được (cloud chưa tải, mất file, Adobe CC).
    pub unavailable: u32,
    #[ts(type = "number")]
    pub bytes: u64,
    /// Có = lô lớn hơn 2 GB, CHƯA xếp gì; hỏi người dùng rồi gọi lại với `confirmed`.
    #[ts(type = "number | null")]
    pub needs_confirm_bytes: Option<u64>,
}
