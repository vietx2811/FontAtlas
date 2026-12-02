//! DTO của Settings → Tự bật font (auto-activation): trạng thái từng app thiết kế, nhật ký, trình quản lý font khác.
use fontatlas_store::AutoLogRow;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Cách Font Atlas nói chuyện với app đó.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename_all = "snake_case")]
pub enum AutoMethodDto {
    /// Nguồn font request của hệ thống (Photoshop, After Effects, Affinity): không cài gì vào app.
    FontRequest,
    /// Panel CEP nền (Illustrator): cài vào thư mục extensions của Adobe.
    CepPanel,
    /// Startup script (InDesign, InCopy): cài vào thư mục Startup Scripts của người dùng.
    StartupScript,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename_all = "snake_case")]
pub enum AutoAppStateDto {
    /// Công tắc Tự bật font đang tắt.
    Off,
    /// Hoạt động (font request: nguồn đang chạy; cài đặt: đã cài và khớp bản hiện tại).
    Ready,
    /// Cần bấm Cài.
    NeedsInstall,
    /// Đã cài nhưng cũ (khác phiên bản, khác thư mục dữ liệu, bị sửa): cài lại.
    Stale,
    /// Có tệp/thư mục cùng tên không phải của Font Atlas: không đè.
    Foreign,
    /// App chưa chạy lần nào nên chưa có thư mục để cài: mở app một lần rồi cài lại (InDesign/InCopy).
    WaitingFirstLaunch,
    /// Có việc hỏng (xem `detail`): nguồn font request không mở được, broker không chạy, …
    Error,
    /// Bản chạy với thư mục dữ liệu riêng (QA/test): nguồn font request cố ý không mở.
    IsolatedBuild,
}

/// Mức bằng chứng rằng đường này chạy thật với app đó.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename_all = "snake_case")]
pub enum AutoEvidenceDto {
    /// Đã đo với app thật ở máy thử.
    Measured,
    /// Cơ chế có tài liệu/đã thử một phần nhưng chưa đo trọn.
    Partial,
    /// Chưa thử với app thật.
    Untested,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AutoAppDto {
    /// photoshop | aftereffects | illustrator | indesign | incopy | affinity
    pub id: String,
    pub label: String,
    pub method: AutoMethodDto,
    pub state: AutoAppStateDto,
    pub evidence: AutoEvidenceDto,
    /// App có trên máy (`/Applications`).
    pub app_installed: bool,
    pub app_running: bool,
    /// Cần có nút Cài/Gỡ cho app này.
    pub installable: bool,
    /// Đã cài (panel/script có mặt, kể cả cũ).
    pub installed: bool,
    /// Cài/gỡ xong thì app đang chạy phải khởi động lại mới có hiệu lực.
    pub restart_needed: bool,
    pub detail: Option<String>,
    /// Lần gần nhất app này hỏi font (unix ms) theo nhật ký; `None` nếu chưa.
    pub last_activity_ms: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct OtherManagerDto {
    pub name: String,
    pub installed: bool,
    pub running: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AutoStatusDto {
    pub enabled: bool,
    pub broker_running: bool,
    pub font_request_running: bool,
    /// Vì sao nguồn font request chưa chạy dù được phép (`None` = chạy khoẻ hoặc cố ý không mở): `refused` (hệ thống từ chối),
    /// `timeout` (không sẵn sàng trong hạn), `thread`, hoặc `starved` (nguồn MỞ ĐƯỢC nhưng app khác đang nhận font request trước:
    /// probe định kỳ + `auto_probe` thấy không có request thử nào tới; khi đó `font_request_running` vẫn `true`). App tự thử lại mỗi 30 s; nguồn mở được thì trường này về `None`.
    /// Photoshop/After Effects chỉ tự bật font khi nguồn chạy. Settings nên hiện NoteMark kèm hướng dẫn (thoát app khác
    /// cũng nhận font request, mở lại Font Atlas) và dùng `otherManagers[].running` để gợi ý trình quản lý đang chạy.
    pub font_request_error: Option<String>,
    /// Khoá ký panel Illustrator của máy này đang được giữ ở thư mục dữ liệu (`<data>/cep/signing.pem`, quyền 0600).
    /// Settings nên nói rõ điều này và cho nút **Xoá khoá** (`auto_forget_key`, chỉ khi panel đã gỡ).
    pub signing_key_present: bool,
    /// Bản chạy cô lập (mọi bản debug, QA/test/`FONTATLAS_DATA_DIR`): `auto_install`, `auto_remove`, `auto_forget_key` bị từ chối (`isolated_build`).
    /// UI vô hiệu nút Cài/Gỡ/Xoá khoá dựa vào cờ này, KHÔNG suy từ `state` của từng app.
    pub isolated_build: bool,
    pub apps: Vec<AutoAppDto>,
    /// Trình quản lý font khác trên máy: có thể cùng phản ứng với tài liệu thiếu font.
    pub other_managers: Vec<OtherManagerDto>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename_all = "snake_case")]
pub enum AutoTargetDto {
    /// Panel CEP của Illustrator.
    Illustrator,
    /// Startup script của InDesign và InCopy (mọi phiên bản đã chạy).
    Indesign,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AutoLogDto {
    pub id: i64,
    pub at_ms: i64,
    pub app: String,
    pub doc: Option<String>,
    pub requested: String,
    /// activated | missing | conflict | unavailable | not_downloaded | failed | busy | ambiguous | fetching | downloaded
    /// (`fetching`: có trên Google Fonts, đang tải + kích hoạt ngầm; `downloaded`: đã tải từ Google Fonts + kích hoạt, có thể Undo)
    /// (`ambiguous`: nhiều bản cùng tên, đã chọn theo ưu tiên; `requested` có dạng "<tên> ×N")
    pub outcome: String,
    pub hash_hex: Option<String>,
}

impl From<AutoLogRow> for AutoLogDto {
    fn from(r: AutoLogRow) -> Self {
        AutoLogDto { id: r.id, at_ms: r.at, app: r.app, doc: r.doc, requested: r.requested, outcome: r.outcome, hash_hex: r.hash_hex }
    }
}
