//! Thông báo của hệ điều hành cho việc xong / cần xử lý khi app không ở trước. Logic ở đây, lời gọi hệ thống do lệnh truyền vào
//! (giống `save_png_with`) để test không phát thông báo thật.
use crate::error::CmdError;

pub const MAX_TITLE: usize = 80;
pub const MAX_BODY: usize = 200;

fn clip(s: &str, max: usize) -> String {
    let s = s.trim();
    if s.chars().count() <= max {
        return s.to_string();
    }
    let mut out: String = s.chars().take(max - 1).collect();
    out.push('…');
    out
}

/// Trả `true` nếu đã gọi `show`. `focused`: cửa sổ chính có đang ở trước không (`None` = chưa có cửa sổ → vẫn báo).
/// `qa`: lượt QA tự động, không bao giờ làm thông báo thật nhảy lên màn hình của người dùng.
pub fn notify_with(title: &str, body: &str, focused: Option<bool>, qa: bool, show: &dyn Fn(&str, &str) -> Result<(), String>) -> Result<bool, CmdError> {
    if qa || focused == Some(true) || title.trim().is_empty() {
        return Ok(false);
    }
    show(&clip(title, MAX_TITLE), &clip(body, MAX_BODY)).map_err(|e| CmdError::internal(format!("không gửi được thông báo: {e}")))?;
    Ok(true)
}
