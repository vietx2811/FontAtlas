//! DTO Online Sources (Google Fonts + Adobe Fonts chỉ đọc). Khớp UX/api/onlineTypes.ts của 05; trường thêm chỉ để 06/QA dùng.
//! Giao diện không bao giờ nhận đường dẫn hay URL tải.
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
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfCatalogStatusDto {
    /// Có danh mục (cache) để duyệt.
    pub available: bool,
    pub repo_commit: Option<String>,
    /// Epoch ms lần hỏi máy chủ thành công gần nhất.
    #[ts(type = "number | null")]
    pub fetched_at: Option<u64>,
    pub family_count: u32,
    /// Số họ trong danh mục có ít nhất một tag Google Fonts (điểm ≥ 50).
    pub tagged_families: u32,
    /// Lần làm mới gần nhất không kết nối được (đang dùng bản cache).
    pub offline: bool,
    /// Cài đặt "Dùng nguồn trực tuyến".
    pub enabled: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfFamilyDto {
    pub family: String,
    /// sans-serif | serif | display | handwriting | monospace
    pub category: String,
    pub designers: Vec<String>,
    /// OFL | Apache | UFL
    pub license: String,
    /// Mã trục (wght, wdth…); rỗng = font tĩnh.
    pub axes: Vec<String>,
    pub subsets: Vec<String>,
    pub style_count: u32,
    pub state: GfStateDto,
    /// Danh mục có bản mới hơn bản đã tải (độc lập với `state`: họ đang bật vẫn báo được).
    pub update_available: bool,
    /// true khi MỌI face của họ đã có ở một Local Folder (khớp PostScript name): kích hoạt dùng bản đó.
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
pub struct GfSearchDto {
    pub query: Option<String>,
    pub category: Vec<String>,
    pub subsets: Vec<String>,
    pub vietnamese: bool,
    /// Phải có đủ các trục này (AND).
    pub axes: Vec<String>,
    /// Đường dẫn tag Google Fonts: hoặc trong cùng nhóm, và giữa các nhóm.
    pub tags: Vec<String>,
    pub license: Option<String>,
    pub state: Vec<GfStateDto>,
    /// Chỉ các họ đã tải mà danh mục có bản mới.
    pub updates_only: bool,
    /// `name` (mặc định) | `dateAdded` (mới nhất trước).
    pub sort: Option<String>,
    pub offset: u32,
    /// Mặc định 100, tối đa 500.
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfSearchPageDto {
    pub total: u32,
    pub items: Vec<GfFamilyDto>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfStyleDto {
    pub name: String,
    pub weight: u32,
    pub italic: bool,
    pub post_script_name: String,
    pub version: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfProvenanceDto {
    pub repo_commit: String,
    /// URL của file font đầu tiên (chỉ để hiển thị nguồn).
    pub url: String,
    pub sha256: String,
    /// Epoch ms lúc tải.
    #[ts(type = "number")]
    pub date: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfDetailDto {
    pub family: String,
    pub styles: Vec<GfStyleDto>,
    pub provenance: Option<GfProvenanceDto>,
    /// Người thiết kế theo danh mục (khoá lọc `FaceQueryDto.designers`); thiếu = không rõ.
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub designers: Option<Vec<crate::dto::library::MakerRefDto>>,
    /// Tổng dung lượng các file phải tải (byte).
    #[ts(type = "number")]
    pub download_bytes: u64,
    pub catalog_commit: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfPreviewDto {
    pub family: String,
    /// Tên file để FE đổi thành URL bằng `convertFileSrc(name, 'fontatlas-font')`; rỗng nếu họ này không xem trước được.
    pub url: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfRemoveDto {
    pub trashed: u32,
    pub undo_token: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfUpdateDto {
    pub family: String,
    pub from_commit: String,
    pub to_commit: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfFolderDto {
    pub path: String,
    pub writable: bool,
    #[ts(type = "number")]
    pub size_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AdobeStyleDto {
    pub post_script_name: String,
    pub style: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub enum AdobeAvailabilityDto {
    Installed,
    /// Đã thêm trong Creative Cloud nhưng chỉ app Adobe dùng được: không file, không bật được từ đây.
    AdobeAppsOnly,
}

/// Một họ Adobe Fonts đã thêm trong Creative Cloud (chỉ siêu dữ liệu; không bao giờ đọc/chép file font).
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AdobeFamilyDto {
    pub family: String,
    pub availability: AdobeAvailabilityDto,
    /// Kiểu đã cài vào máy.
    pub styles: Vec<AdobeStyleDto>,
    /// Tên các kiểu chỉ dùng trong app Adobe.
    pub apps_only_styles: Vec<String>,
}

/// Danh sách Adobe Fonts và trạng thái đọc.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AdobeStateDto {
    pub families: Vec<AdobeFamilyDto>,
    /// Chưa xong lượt đọc đầu hoặc đang đọc lại.
    pub scanning: bool,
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

/// Trả lời của người dùng cho câu hỏi "tải trước để đo".
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub enum GfMeasureConsentDto {
    /// Chưa hỏi: khi Online Sources bật, giao diện hỏi một lần (hiện số họ, dung lượng, ổ còn trống).
    Ask,
    On,
    Off,
}

/// Trạng thái "đo trước" Google Fonts. `families = 0` khi chưa có danh mục.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfMeasureStatusDto {
    pub consent: GfMeasureConsentDto,
    pub families: u32,
    pub measured: u32,
    #[ts(type = "number")]
    pub total_bytes: u64,
    #[ts(type = "number")]
    pub remaining_bytes: u64,
    #[ts(type = "number")]
    pub free_bytes: u64,
    pub running: bool,
    pub paused: bool,
}

/// Một tag Google Fonts (`path` như trong file của Google, vd `/Sans/Geometric`); điểm 50–100.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfTagDto {
    pub path: String,
    pub score: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfFaceTagsDto {
    /// `true`: đúng file của Google Fonts; `false`: trùng tên họ và PostScript ("khả năng cao").
    pub exact: bool,
    pub tags: Vec<GfTagDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct GfTagCountDto {
    pub path: String,
    /// Số face khớp mọi bộ lọc khác (bỏ lựa chọn của chính nhóm tag này).
    pub count: u32,
}
