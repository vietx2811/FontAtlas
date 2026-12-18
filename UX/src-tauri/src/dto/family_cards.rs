//! Thẻ family dùng chung cho Library và Online Sources (Google Fonts, sau này Adobe Fonts): MỘT cấu trúc, MỘT API truy vấn/facet.
//! Chỉ khác nguồn (`source`) và trạng thái có file (`availability`). Họ chưa tải không có số đo: các trường/facet đo được
//! (`class`, `measured`, `viMissing`…) là `null`/`false` và facet tương ứng báo `measured = true` để giao diện xám + tooltip "tải để đo".
//! Đặc tả: docs/team/research (đề xuất hợp nhất, 2026-12-03). Không có đường dẫn/URL tải trong DTO.
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dto::library::{AxisCoordDto, FaceKeyDto, FaceQueryDto, InstanceDto};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub enum FamilySourceDto {
    /// Face đã có ở Local Folder / Library. Họ Google đã tải giữ khoá `google` nhưng khớp CẢ bộ lọc `library` và `google`.
    Library,
    Google,
    Adobe,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub enum FamilyAvailabilityDto {
    /// File có sẵn ở Local Folder (không do app tải).
    Local,
    /// Đã tải về thư mục quản lý, chưa bật.
    Downloaded,
    /// Đang bật (kích hoạt).
    Active,
    /// Chỉ có trong danh mục trực tuyến, chưa có file.
    NotDownloaded,
}

/// Khoá họ: dùng cho tag/yêu thích và mọi lệnh theo họ. `family` so khớp không phân biệt hoa thường khi lưu (chuẩn hoá ở backend).
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct FamilyKeyDto {
    pub source: FamilySourceDto,
    pub family: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, serde::Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct CardAxisDto {
    pub tag: String,
    pub min: f64,
    pub max: f64,
}

/// Một kiểu (style) trong thẻ: đủ để vẽ danh sách style và hover-scrub.
#[derive(Debug, Clone, PartialEq, Serialize, serde::Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct CardStyleDto {
    /// "Bold Italic"…
    pub name: String,
    pub weight: Option<u16>,
    pub italic: bool,
    pub postscript_name: Option<String>,
    /// Có khi face đã nằm trong Library; `null` với style chưa tải (xem trước qua `previewFamilyStyle`).
    pub face: Option<FaceKeyDto>,
    pub availability: FamilyAvailabilityDto,
    /// Toạ độ trục biến của chính style này (đơn vị trục) cho `font-variation-settings`; rỗng = font tĩnh.
    /// Họ chưa tải chỉ biết `wght`/`ital` theo danh mục.
    pub coords: Vec<AxisCoordDto>,
    /// Named instance của face biến (tối đa 32, thứ tự `fvar`); rỗng = tĩnh hoặc chưa tải.
    pub instances: Vec<InstanceDto>,
    /// Số byte của file font; `null` khi chưa tải (giao diện tính ngân sách bộ nhớ khi nạp xem trước).
    #[ts(type = "number | null")]
    pub file_size: Option<u64>,
}

/// Độ phủ tiếng Việt: Library đo thật (`viMissing`); họ chưa tải chỉ biết cờ của danh mục.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub enum FamilyViDto {
    /// Đủ (đo hoặc danh mục báo có `vietnamese`).
    Full,
    /// Đo được và thiếu một phần.
    Partial,
    None,
    /// Chưa biết (họ chưa tải và danh mục không báo).
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Serialize, serde::Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct FamilyCardDto {
    pub key: FamilyKeyDto,
    pub family: String,
    pub availability: FamilyAvailabilityDto,
    /// `true` khi mọi trường đo được có thật (đã có file + hồ sơ phân tích). Họ chưa tải luôn `false`.
    pub measured: bool,
    /// Danh mục nguồn: sans-serif | serif | display | handwriting | monospace (Google); `null` với họ Library không có.
    pub category: Option<String>,
    /// Class hiệu lực của ta (serif|sans|…). `measured = false` ở họ Google = class suy từ `category`, chưa đo;
    /// họ Library chưa đo thì `null`.
    pub class: Option<String>,
    pub designers: Vec<String>,
    /// Phân loại giấy phép của ta cho họ Library (OFL/commercial/…); danh mục (OFL | Apache | UFL) với họ Google.
    pub license: String,
    /// "Cần xem lại giấy phép" theo chuẩn của backend (Library: license_class không phải mở/miễn phí cho thương mại hoặc không rõ;
    /// Google: luôn `false` với OFL/Apache/UFL). Giao diện dùng cờ này, không tự suy từ chuỗi.
    pub license_review: bool,
    pub axes: Vec<CardAxisDto>,
    pub subsets: Vec<String>,
    pub vi: FamilyViDto,
    /// Số ký tự tiếng Việt thiếu (tối đa trên các style); `null` khi chưa đo.
    pub vi_missing: Option<u32>,
    pub style_count: u32,
    /// Style đầy đủ (≤ 64; còn lại ở `getFamilyCard`).
    pub styles: Vec<CardStyleDto>,
    /// Style dùng làm chữ mẫu mặc định (Regular gần 400): chỉ số trong `styles`.
    pub preview_style: Option<u32>,
    pub is_favorite: bool,
    /// Tag gán cho họ (id TagDto). Với họ Library: tag gán cho MỌI face của họ.
    #[ts(type = "Array<number>")]
    pub tag_ids: Vec<i64>,
    /// Danh mục có bản mới hơn bản đã tải.
    pub update_available: bool,
    /// Họ Google mà mọi face đã có ở Local Folder (dùng bản đó khi bật).
    pub local_copy: bool,
    /// Ngày thêm vào danh mục/Library (ISO `YYYY-MM-DD`), để sắp xếp "mới nhất".
    pub date_added: Option<String>,
    /// Script (ISO 15924: Latn, Cyrl, Grek, Arab, Hebr, Deva, Thai, Jpan, Hans, Hang) mà MỌI style đã đo của họ phủ đủ
    /// (giao các `FaceRowDto.scripts`). Face chưa tính độ phủ thì bỏ qua; không face nào có dữ liệu (hoặc họ chưa tải) → thiếu field.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub scripts: Option<Vec<String>>,
    /// Script chỉ MỘT SỐ style phủ (hợp trừ giao) — tooltip ghi "một số kiểu có". Thiếu khi mọi style như nhau.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub scripts_some: Option<Vec<String>>,
    /// "Có lẽ là": chỉ khi `class` = "uncertain": lớp (serif | script) mà đa số face đã đo của họ được đoán là "có lẽ"
    /// (`FaceRowDto.likely`). Lưới hiện "Serif ?" kèm tooltip, không ghi phần trăm. Họ chưa đo/đã chắc → thiếu field.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub likely: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub enum FamilySortDto {
    #[default]
    Name,
    DateAdded,
    StyleCount,
}

/// Truy vấn họ chung. Bộ lọc "metadata" áp cho mọi nguồn; `measured` (FaceQueryDto) áp theo face cho họ đã có file, và theo
/// metadata danh mục cho họ Google chưa tải. Điều danh mục không biết (subclass, hình thái, giải phẫu, ngôn ngữ khác `vie`…)
/// thì họ bị loại và được đếm ở `excludedUnmeasured` (giao diện nhắc "tải để đo").
#[derive(Debug, Clone, Default, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export, rename_all = "camelCase")]
pub struct FamilyQueryDto {
    pub text: Option<String>,
    /// Rỗng = mọi nguồn.
    pub sources: Vec<FamilySourceDto>,
    pub availability: Vec<FamilyAvailabilityDto>,
    /// Danh mục Google (OR).
    pub categories: Vec<String>,
    pub subsets: Vec<String>,
    /// Phải có đủ các trục (AND).
    pub axes: Vec<String>,
    pub license: Vec<String>,
    /// Cần hỗ trợ tiếng Việt đầy đủ (Library: đo; Google: cờ danh mục).
    pub vietnamese: bool,
    pub favorites_only: bool,
    #[ts(type = "Array<number>")]
    pub tag_ids: Vec<i64>,
    /// Chỉ họ đã tải mà danh mục có bản mới.
    pub updates_only: bool,
    /// Số kiểu của họ, khoảng đóng [min, max] (mọi nguồn; thẻ Google dùng số kiểu của danh mục).
    pub style_count: Option<[u32; 2]>,
    pub sort: FamilySortDto,
    pub descending: bool,
    pub offset: u32,
    /// Mặc định 100, tối đa 500.
    pub limit: Option<u32>,
    /// Bộ lọc đo (class, trục đo, ngôn ngữ, weight…): dùng lại FaceQueryDto của Library; `text`/`offset`/`limit`/`sort` của nó bị bỏ qua.
    pub measured: Option<FaceQueryDto>,
}

#[derive(Debug, Clone, PartialEq, Serialize, serde::Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct FamilyPageDto {
    pub total: u32,
    pub offset: u32,
    pub items: Vec<FamilyCardDto>,
    /// Số họ chưa tải bị loại chỉ vì không đo được (bộ lọc `measured` đang bật).
    pub excluded_unmeasured: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, serde::Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct FacetValueDto {
    pub value: String,
    pub count: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, serde::Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct FacetDto {
    /// source | availability | category | class | license | subset | axis | vi | tag | styleCount | favorite |
    /// format (ttf|otf) | italic ("true" có kiểu nghiêng, "false" có kiểu thẳng) | variable | weight (100…900) | lang (mã ISO 639-3)
    pub id: String,
    /// `true`: facet dựa trên số đo; họ chưa tải không đếm vào (giao diện xám + tooltip "tải để đo" khi có họ chưa tải).
    pub needs_measure: bool,
    pub values: Vec<FacetValueDto>,
    /// Số họ trong phạm vi không biết giá trị cho facet này (chưa đo / danh mục không nói).
    pub unmeasured: u32,
}

/// Facet theo cùng bộ lọc với `queryFamilies`, nhưng bỏ chính bộ lọc của facet đó (đếm kiểu faceted search).
#[derive(Debug, Clone, PartialEq, Serialize, serde::Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct FamilyFacetsDto {
    pub total: u32,
    pub facets: Vec<FacetDto>,
}

/// Tag/yêu thích theo họ. Họ chưa tải lưu theo khoá; khi họ được tải, face mới thừa hưởng. Họ Library áp cho mọi face của họ.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct FamilyTagReqDto {
    #[ts(type = "number")]
    pub tag_id: i64,
    pub keys: Vec<FamilyKeyDto>,
}

/// Ưu tiên tải file xem trước: `idle` = nạp trước, `visible` = thẻ đang hiện (mặc định), `urgent` = style đang rê.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub enum PreviewPriorityDto {
    Idle,
    Visible,
    Urgent,
}

/// Kết quả `previewFamilyStyle` cho style CHƯA tải: file font xem trước đã nằm trong cache (tên = sha256 nội dung, không đoán được
/// từ đường dẫn). Giao diện đổi `file` thành URL bằng `convertFileSrc(file, 'fontatlas-font')` (như `gfPreviewFetch`), nạp một lần bằng
/// `@font-face` rồi vẽ mọi chữ mẫu/cỡ bằng CSS (rẻ khi hover-scrub). Style đã tải (`face != null`) dùng bộ nạp font của Library.
#[derive(Debug, Clone, PartialEq, Serialize, serde::Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct FamilyStylePreviewDto {
    /// `<sha256>_0.font`: bất biến, cache được vô hạn. Rỗng nếu style này không xem trước được.
    pub file: String,
    /// Dải trục của họ Variable: đặt `font-variation-settings` thay vì nạp file khác theo style.
    pub axes: Vec<CardAxisDto>,
    /// Trọng lượng/nghiêng của style để đặt `font-weight`/`font-style` khi file là Variable.
    pub weight: Option<u16>,
    pub italic: bool,
}

/// Bật/tắt theo họ: Library = mọi face của họ; Google chưa tải = tải (việc nền trong khay) rồi bật.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, serde::Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct FamilyActivationDto {
    /// Số face đã bật/tắt (theo báo cáo kích hoạt).
    pub changed: u32,
    /// Số file cần xác nhận (xung đột tên): chưa bật; gọi lại với `proceed = true`.
    pub needs_confirmation: u32,
    pub failed: u32,
    /// Font đang bận (thao tác khác giữ): thử lại.
    pub busy: u32,
    /// Id việc nền khi họ phải tải trước (đã có trong khay); `null` nếu xong ngay.
    pub task_id: Option<String>,
}
