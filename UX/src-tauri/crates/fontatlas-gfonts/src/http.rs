//! HTTP dùng chung: chỉ https (http chỉ tới chính máy này, cho mock của test), có trần dung lượng và thời gian chờ.
//! API async: gọi từ runtime của app; crate này không tự tạo runtime.

use std::time::Duration;

use reqwest::redirect::Policy;
use reqwest::{Client, StatusCode, Url};

/// Địa chỉ mặc định của file font thô; ghép `<base>/<commit>/<path>`.
pub const DEFAULT_RAW_BASE: &str = "https://raw.githubusercontent.com/google/fonts";
/// Release cố định tag `gf-catalog` của repo này (không phải release app); asset bị ghi đè mỗi lần cập nhật. Không phải setting.
pub const DEFAULT_CATALOG_URL: &str = "https://github.com/vietx2811/FontAtlas/releases/download/gf-catalog/gf-catalog.json.gz";

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum HttpError {
    /// Không kết nối được, hết giờ hoặc máy chủ 5xx.
    #[error("offline: {0}")]
    Offline(String),
    #[error("not_found")]
    NotFound,
    #[error("bad_response: {0}")]
    Bad(String),
    #[error("too_large")]
    TooLarge,
    #[error("bad_url")]
    BadUrl,
}

/// Kết quả một GET có điều kiện.
#[derive(Debug, PartialEq, Eq)]
pub enum Got {
    Body { bytes: Vec<u8>, etag: Option<String> },
    NotModified,
}

fn is_loopback(u: &Url) -> bool {
    matches!(u.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
}

/// https, hoặc http tới chính máy này (mock). Không userinfo. `local_only` (chỉ debug): mọi địa chỉ phải là loopback.
pub fn check_url(url: &str, local_only: bool) -> Result<Url, HttpError> {
    let u = Url::parse(url).map_err(|_| HttpError::BadUrl)?;
    if !u.username().is_empty() || u.password().is_some() {
        return Err(HttpError::BadUrl);
    }
    if local_only && !is_loopback(&u) {
        return Err(HttpError::BadUrl);
    }
    match u.scheme() {
        "https" => Ok(u),
        // http tới máy này chỉ có ở bản debug (mock của test); bản release chỉ https
        "http" if cfg!(debug_assertions) && is_loopback(&u) => Ok(u),
        _ => Err(HttpError::BadUrl),
    }
}

/// Chuyển hướng chỉ tới: github.com, *.githubusercontent.com (objects / raw / release-assets) và (khi có dự phòng) cdn.jsdelivr.net.
/// Ở bản debug, máy này (mock) cũng được.
pub fn redirect_host_allowed(u: &Url) -> bool {
    if cfg!(debug_assertions) && is_loopback(u) {
        return true;
    }
    match u.host_str() {
        Some(h) => h == "github.com" || h.ends_with(".githubusercontent.com") || h == "githubusercontent.com" || REDIRECT_EXTRA_HOSTS.contains(&h),
        None => false,
    }
}

/// Host dự phòng được phép nhận chuyển hướng (jsDelivr được thêm ở nơi bật dự phòng).
pub const REDIRECT_EXTRA_HOSTS: &[&str] = &[];

pub fn client(local_only: bool) -> Result<Client, HttpError> {
    Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(120))
        .user_agent(concat!("FontAtlas/", env!("CARGO_PKG_VERSION")))
        // chuyển hướng chỉ tới https (release asset của GitHub chuyển sang objects.githubusercontent.com)
        .redirect(Policy::custom(move |a| {
            if a.previous().len() >= 5 || check_url(a.url().as_str(), local_only).is_err() || !redirect_host_allowed(a.url()) { a.stop() } else { a.follow() }
        }))
        .build()
        .map_err(|e| HttpError::Bad(e.to_string()))
}

/// GET với trần `max` byte (kiểm cả Content-Length lẫn số byte nhận thực). `etag` → If-None-Match.
pub async fn get(client: &Client, url: &str, local_only: bool, etag: Option<&str>, max: usize) -> Result<Got, HttpError> {
    let url = check_url(url, local_only)?;
    let mut req = client.get(url);
    if let Some(t) = etag {
        req = req.header(reqwest::header::IF_NONE_MATCH, t);
    }
    let mut resp = req.send().await.map_err(|e| HttpError::Offline(e.without_url().to_string()))?;
    match resp.status() {
        StatusCode::NOT_MODIFIED => return Ok(Got::NotModified),
        StatusCode::NOT_FOUND | StatusCode::GONE => return Err(HttpError::NotFound),
        s if s.is_server_error() || s == StatusCode::TOO_MANY_REQUESTS || s == StatusCode::REQUEST_TIMEOUT => {
            return Err(HttpError::Offline(format!("http {}", s.as_u16())));
        }
        s if !s.is_success() => return Err(HttpError::Bad(format!("http {}", s.as_u16()))),
        _ => {}
    }
    if resp.content_length().is_some_and(|n| n > max as u64) {
        return Err(HttpError::TooLarge);
    }
    let etag = resp.headers().get(reqwest::header::ETAG).and_then(|v| v.to_str().ok()).map(str::to_string);
    let mut bytes = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(|e| HttpError::Offline(e.without_url().to_string()))? {
        if bytes.len() + chunk.len() > max {
            return Err(HttpError::TooLarge);
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(Got::Body { bytes, etag })
}
