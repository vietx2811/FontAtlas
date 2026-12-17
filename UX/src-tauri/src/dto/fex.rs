//! DTO nhập từ FontExplorer X.
use serde::Serialize;
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct FexReportDto {
    /// Font Set sẽ tạo (xem trước) hoặc đã tạo (nhập).
    pub sets: Vec<String>,
    /// Set đã nhập từ file này trước đó: giữ nguyên, không tạo lại.
    pub already_imported: Vec<String>,
    /// Set không có font nào ghép được.
    pub skipped_empty: Vec<String>,
    /// Smart Set và Set có luật: không nhập.
    pub skipped_smart: Vec<String>,
    /// Tag sẽ gắn (xem trước) hoặc đã gắn thêm.
    pub tags: Vec<String>,
    /// Số lượt thành viên ghép được.
    pub matched: u32,
    /// Số face khác nhau ghép được (một face ở nhiều Set chỉ đếm một lần).
    pub matched_fonts: u32,
    /// Tên PostScript không tìm thấy trên máy.
    pub unmatched: Vec<String>,
    /// Mã cho `fexUndo`; null khi xem trước hoặc không thêm gì.
    pub undo: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct FexUndoDto {
    /// Tên các Font Set đã xoá.
    pub removed: Vec<String>,
    /// Trong số đó, Set người dùng đã sửa sau khi nhập.
    pub edited: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct FexDetectDto {
    /// File FontDatabase tìm thấy.
    pub path: String,
    /// Số Font Set trong file có ít nhất một font (chưa đối chiếu với máy).
    pub sets: u32,
    /// Số tag khác nhau từ điểm sao và nhãn màu.
    pub tags: u32,
}
