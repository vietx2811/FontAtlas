//! DTO xuất font ra thư mục người dùng chọn (hộp thoại Lưu).
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dto::library::FaceKeyDto;

#[derive(Debug, Clone, Default, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export, rename_all = "camelCase")]
pub struct ExportOptsDto {
    /// `true` = gói tất cả vào MỘT file `.zip` trong thư mục đích (không nén: font đã nén sẵn).
    pub zip: bool,
    /// Tên file zip (không gồm `.zip`), thường là tên Font Set. Backend lọc ký tự nguy hiểm, cắt ~120 byte; rỗng/thiếu → "FontAtlas Fonts".
    pub zip_name: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename_all = "snake_case")]
pub enum ExportSkipReasonDto {
    /// Không có file trên máy (font online chưa tải, hoặc file đã mất).
    NoFile,
    /// File còn trên ổ cloud, chưa tải về (xuất không tự tải).
    CloudOnly,
    /// Font do Adobe Creative Cloud / Adobe Fonts quản: không sao chép (điều khoản Adobe).
    Adobe,
    /// Không đọc hoặc không ghi được file.
    Failed,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct ExportSkipDto {
    pub face: FaceKeyDto,
    pub reason: ExportSkipReasonDto,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct ExportResultDto {
    /// Số FILE đã chép (face cùng file, như TTC, hoặc cùng hash chỉ tính một).
    pub copied: u32,
    pub skipped: Vec<ExportSkipDto>,
    /// Thư mục đích (hoặc đường dẫn file `.zip` khi `zip`).
    pub target: String,
    /// Bị huỷ giữa chừng từ khay Tác vụ (phần đã chép được giữ).
    pub cancelled: bool,
}
