//! DTO giải phẫu (anatomy2): tiến độ job nền và đặc trưng đã ship của một face.
use serde::Serialize;
use ts_rs::TS;

/// Job nền đang ở giai đoạn nào. `Langs` chạy trước, `Traits` sau; hai `Paused*` là `Traits` đang nhường.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename_all = "snake_case")]
pub enum AnatomyPhaseDto {
    /// Không còn việc (hoặc chưa có gì để đo).
    Idle,
    /// Đang tính độ phủ ngôn ngữ (phải xong trước).
    Langs,
    /// Đang đo đặc trưng giải phẫu.
    Traits,
    /// Đang nhường vì người dùng đang dùng app (tự chạy lại sau ~15 giây nhàn rỗi hoặc khi app mất focus).
    PausedInUse,
    /// Đang nhường vì đang quét nguồn.
    PausedScan,
    /// Người dùng bấm Tạm dừng trên khay.
    PausedUser,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AnatomyStatusDto {
    pub phase: AnatomyPhaseDto,
    /// Số face còn chờ của giai đoạn hiện tại (`Idle` = 0).
    #[ts(type = "number")]
    pub pending: u64,
    /// Số face đang có trong thư viện (còn file trên đĩa).
    #[ts(type = "number")]
    pub total: u64,
}

/// Một đặc trưng đã ship của một face.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct FaceTraitDto {
    /// Khoá đặc trưng (`a_storey`, `apex_m`…), thứ tự theo bảng `SHIPPED`.
    pub id: String,
    /// Mã giá trị trong bảng của đặc trưng; `None` = không đo được (xem `reason`). Có thể là `not_applicable`.
    pub code: Option<String>,
    pub num: Option<f32>,
    /// `measured` | `estimated` | `failed`.
    pub quality: String,
    pub reason: Option<String>,
    /// Giá trị còn thử nghiệm (độ chính xác chưa đạt chuẩn): UI nên ghi chú.
    pub is_beta: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename_all = "snake_case")]
pub enum FaceTraitsStateDto {
    /// Chưa đo (job nền chưa tới face này).
    Pending,
    /// Đã đo.
    Ready,
    /// Đã thử nhưng file hỏng/không đọc được hoặc là font Adobe do CoreSync quản lý: sẽ không có số đo.
    Unreadable,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct FaceTraitsDto {
    pub state: FaceTraitsStateDto,
    /// Rỗng khi `state` ≠ `ready`.
    pub traits: Vec<FaceTraitDto>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename_all = "snake_case")]
pub enum AnatomyTraitStateDto {
    Measured,
    Unreadable,
    NotApplicable,
    Pending,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AnatomyTraitDto {
    pub trait_id: String,
    pub code: Option<String>,
    pub state: AnatomyTraitStateDto,
    /// Giá trị còn thử nghiệm.
    pub beta: bool,
}

/// Mục "Giải phẫu" của chi tiết face: đủ mọi đặc trưng đã ship, theo thứ tự bảng.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct FaceAnatomyDto {
    /// Face chưa tới lượt đo (job nền sẽ đo).
    pub measuring: bool,
    pub traits: Vec<AnatomyTraitDto>,
}
