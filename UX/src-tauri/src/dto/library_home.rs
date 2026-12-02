//! DTO Thư viện (Library M1/M2): trạng thái, hàng đợi sao chép nền. Không đường dẫn font, chỉ đường dẫn gốc Thư viện (của chính người dùng).
use serde::Serialize;
use ts_rs::TS;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct LibraryQueueDto {
    pub pending: u32,
    pub copying: u32,
    pub failed: u32,
    #[ts(type = "number")]
    pub bytes_pending: u64,
    /// Đang nhường (tải Google / kích hoạt đang chạy).
    pub paused: bool,
    /// Dừng vì ổ gần đầy (còn < 1 GB); tiếp tục được khi đã có chỗ.
    pub disk_low: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct LibraryStatusDto {
    pub path: String,
    pub writable: bool,
    /// Gốc Thư viện nằm trong ổ cloud (icloud | google_drive | dropbox | one_drive…): FE cảnh báo.
    pub cloud_warning: Option<String>,
    #[ts(type = "number")]
    pub size_bytes: u64,
    pub queue: LibraryQueueDto,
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
