//! DTO Online Sources (Google Fonts). Giao diện không bao giờ nhận đường dẫn thư mục hay URL tải.
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dto::library::FaceKeyDto;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub enum GfStateDto {
    NotDownloaded,
    Downloaded,
    Active,
    UpdateAvailable,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfCatalogStatusDto {
    /// Có danh mục (cache) để duyệt.
    pub available: bool,
    pub repo_commit: Option<String>,
    /// Unix giây của lần hỏi máy chủ thành công gần nhất.
    #[ts(type = "number | null")]
    pub fetched_at: Option<u64>,
    pub family_count: u32,
    /// Cài đặt "Dùng nguồn trực tuyến".
    pub enabled: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfAxisDto {
    pub tag: String,
    pub min: f64,
    pub max: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfFamilyDto {
    pub family: String,
    /// SANS_SERIF | SERIF | DISPLAY | HANDWRITING | MONOSPACE
    pub category: String,
    pub designers: Vec<String>,
    pub license: String,
    pub axes: Vec<GfAxisDto>,
    pub subsets: Vec<String>,
    pub vietnamese: bool,
    pub style_count: u32,
    pub state: GfStateDto,
    /// true khi MỌI face của họ đã có ở một Local Folder (khớp PostScript name + phiên bản): kích hoạt dùng bản đó.
    pub local_copy: bool,
    /// Từng face đã có ở Local Folder (theo PostScript name).
    pub local_faces: Vec<GfLocalFaceDto>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfLocalFaceDto {
    pub postscript_name: String,
    pub face: FaceKeyDto,
}

#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export, rename_all = "camelCase")]
pub struct GfQueryDto {
    pub text: Option<String>,
    pub category: Option<String>,
    pub license: Option<String>,
    pub subsets: Vec<String>,
    pub vietnamese: bool,
    /// Phải có đủ các trục này (tag, ví dụ "wght").
    pub axes: Vec<String>,
    pub state: Option<GfStateDto>,
    pub offset: u32,
    /// Mặc định 100, tối đa 500.
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfPageDto {
    pub total: u32,
    pub items: Vec<GfFamilyDto>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfStyleDto {
    pub style: String,
    pub weight: u32,
    pub post_script_name: String,
    pub full_name: String,
    pub version: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfFamilyDetailDto {
    pub family: GfFamilyDto,
    pub styles: Vec<GfStyleDto>,
    /// Tổng dung lượng các file phải tải (byte).
    #[ts(type = "number")]
    pub download_bytes: u64,
    /// Commit google/fonts của bản đã tải (nếu có) và của danh mục hiện tại.
    pub downloaded_commit: Option<String>,
    pub catalog_commit: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfDownloadDto {
    /// Việc trong khay "Tác vụ" (`TaskKind::OnlineDownload`).
    pub task_id: String,
}

/// Một lần tự tải + bật font từ Google Fonts (do broker khi plugin báo thiếu) còn Hoàn tác được.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfAutoFetchedDto {
    pub family: String,
    /// Số face vừa được bật lần này (Hoàn tác chỉ tắt đúng các face này, không xoá file).
    pub face_count: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfUndoDto {
    /// Số face đã xử lý; 0 = không có gì để hoàn tác (đã hoàn tác hoặc không có lần tự tải nào).
    pub undone: u32,
}
