//! Tải MỘT file của google/fonts: nguồn chính (raw.githubusercontent.com) rồi nguồn dự phòng (jsDelivr) khi lỗi mạng/máy chủ/sai sha256,
//! thử lại có backoff. Dữ liệu ghi dần vào `<đích>.part` và băm sha256 trong lúc nhận; chỉ đổi tên thành đích khi kích thước + sha256 khớp
//! danh mục (nguồn nào cũng phải khớp). Không giữ cả file trong RAM.

use std::io::Write;
use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::time::Duration;

use sha2::{Digest, Sha256};

use crate::catalog::FileEntry;
use crate::http::{self, HttpError};

/// Trần một file (font lớn nhất của Google Fonts vài MB).
pub const MAX_FILE: u64 = 64 * 1024 * 1024;

/// Dự phòng mặc định: jsDelivr phục vụ đúng kho `google/fonts` ở commit cố định (`<base><commit>/<path>`).
/// Công tắc dự phòng jsDelivr: đặt `false` nếu owner không đồng ý — tắt dự phòng VÀ bỏ jsDelivr khỏi danh sách chuyển hướng.
pub const FALLBACK_ENABLED: bool = true;

pub const DEFAULT_FALLBACK_BASE: &str = "https://cdn.jsdelivr.net/gh/google/fonts@";

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum FetchError {
    #[error("offline: {0}")]
    Offline(String),
    #[error("not_found")]
    NotFound,
    #[error("sha_mismatch")]
    ShaMismatch,
    #[error("cancelled")]
    Cancelled,
    #[error("io: {0}")]
    Io(String),
}

pub struct Fetcher {
    pub client: reqwest::Client,
    /// `<raw_base>/<commit>/<path>`
    pub primary: String,
    /// `<fallback_base><commit>/<path>` (jsDelivr). `None` = không có dự phòng.
    pub fallback: Option<String>,
    pub local_only: bool,
    /// Chờ trước lần thử thứ 3 và thứ 4 (có nhiễu ±25%).
    pub backoff: [Duration; 2],
}

impl Fetcher {
    pub fn new(client: reqwest::Client, primary: &str, fallback: Option<&str>, local_only: bool) -> Self {
        Self { client, primary: primary.trim_end_matches('/').to_string(), fallback: fallback.map(str::to_string), local_only, backoff: [Duration::from_millis(500), Duration::from_millis(1500)] }
    }

    fn url(&self, source: usize, commit: &str, path: &str) -> String {
        let enc = crate::install::encode_path(path);
        if source == 0 { format!("{}/{commit}/{enc}", self.primary) } else { format!("{}{commit}/{enc}", self.fallback.as_deref().unwrap_or_default()) }
    }

    /// Tải `e` vào `dest` (chỉ xuất hiện khi đã kiểm xong). Thứ tự: chính, dự phòng, [chờ] chính, [chờ] dự phòng.
    /// `on_source(0|1)` báo nguồn đã dùng cho lần thử (để test/nhật ký).
    pub async fn fetch_to(&self, commit: &str, e: &FileEntry, dest: &Path, cancel: &AtomicBool) -> Result<(), FetchError> {
        let order: &[usize] = if self.fallback.is_some() { &[0, 1, 0, 1] } else { &[0, 0, 0] };
        let mut last = FetchError::Offline("no attempt".into());
        for (n, &src) in order.iter().enumerate() {
            if n >= 2 {
                tokio::time::sleep(jitter(self.backoff[n - 2], n)).await;
            }
            match self.attempt(self.url(src, commit, &e.path), e, dest, cancel).await {
                Ok(()) => return Ok(()),
                Err(FetchError::Cancelled) => return Err(FetchError::Cancelled),
                Err(FetchError::Io(m)) => return Err(FetchError::Io(m)),
                Err(err) => last = err,
            }
        }
        Err(last)
    }

    async fn attempt(&self, url: String, e: &FileEntry, dest: &Path, cancel: &AtomicBool) -> Result<(), FetchError> {
        let part = dest.with_extension("part");
        let _ = std::fs::remove_file(&part);
        let mut file = std::fs::File::create(&part).map_err(|er| FetchError::Io(er.to_string()))?;
        let mut hash = Sha256::new();
        let mut size = 0u64;
        let r = http::get_into(&self.client, &url, self.local_only, e.size.min(MAX_FILE), cancel, &mut |chunk| {
            hash.update(chunk);
            size += chunk.len() as u64;
            file.write_all(chunk)
        })
        .await;
        drop(file);
        let outcome = match r {
            Ok(()) if size == e.size && hex(&hash.finalize()) == e.sha256.to_lowercase() => std::fs::rename(&part, dest).map_err(|er| FetchError::Io(er.to_string())),
            Ok(()) | Err(HttpError::TooLarge) => Err(FetchError::ShaMismatch),
            Err(HttpError::Offline(m)) => Err(FetchError::Offline(m)),
            Err(HttpError::NotFound) => Err(FetchError::NotFound),
            Err(HttpError::Cancelled) => Err(FetchError::Cancelled),
            Err(HttpError::Io(m)) => Err(FetchError::Io(m)),
            Err(other) => Err(FetchError::Io(other.to_string())),
        };
        if outcome.is_err() {
            let _ = std::fs::remove_file(&part);
        }
        outcome
    }
}

fn hex(d: &[u8]) -> String {
    d.iter().map(|b| format!("{b:02x}")).collect()
}

/// ±25% quanh `base`, không cần RNG: lấy từ đồng hồ + số lần thử.
fn jitter(base: Duration, n: usize) -> Duration {
    let ns = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.subsec_nanos()).unwrap_or(0) as u64 + n as u64 * 7919;
    let pct = 75 + ns % 51; // 75..=125
    base * pct as u32 / 100
}
