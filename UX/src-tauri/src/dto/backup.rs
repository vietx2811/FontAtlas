//! DTO "Sao lưu dữ liệu" (Data backup): gói khôi phục dữ liệu app (u.db, embedding, cài đặt; không font, không model). Khớp hợp đồng của 05.
use serde::Serialize;
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct BackupItemDto {
    /// Tên thư mục gói (số ms lúc tạo): khoá cho `backup_restore`.
    pub id: String,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub size_bytes: u64,
    /// `manual` (người dùng bấm) | `auto` (app tự tạo, vd ngay trước khi khôi phục).
    pub kind: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct BackupStatusDto {
    /// Cũ → mới.
    pub backups: Vec<BackupItemDto>,
    /// Đang tạo một bản sao lưu.
    pub busy: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct BackupRestoreDto {
    /// Khôi phục chạy ở lần mở app sau: giao diện hỏi khởi động lại.
    pub restart_required: bool,
    /// Bản sao lưu tự tạo ngay trước khi khôi phục (để quay lại).
    pub safety_id: Option<String>,
}
