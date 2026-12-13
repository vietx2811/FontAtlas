//! Địa chỉ mạng của Google Fonts. Bản release dùng hằng số trong code: người dùng và AI app không đổi được nguồn tải.
//! Bản debug (CHỈ `cfg(debug_assertions)`) đọc biến môi trường để trỏ vào mock của test.

use crate::http::{DEFAULT_CATALOG_URL, DEFAULT_RAW_BASE};

pub const ENV_CATALOG_URL: &str = "FONTATLAS_GF_CATALOG_URL";
pub const ENV_RAW_BASE: &str = "FONTATLAS_GF_RAW_BASE";
pub const ENV_TTL_SECS: &str = "FONTATLAS_GF_CATALOG_TTL_SECS";
pub const ENV_LOCAL_ONLY: &str = "FONTATLAS_NET_LOCALONLY";
pub const ENV_FALLBACK_BASE: &str = "FONTATLAS_GF_FALLBACK_BASE";
pub const ENV_TAGS_URL: &str = "FONTATLAS_GF_TAGS_URL";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NetConfig {
    pub catalog_url: String,
    pub raw_base: String,
    /// `families.csv` của tag Google Fonts; `None` = không tải (mock của test chưa dựng file này).
    pub tags_url: Option<String>,
    /// Nguồn dự phòng (`<base><commit>/<path>`); mặc định jsDelivr. `None` = không dự phòng.
    pub fallback_base: Option<String>,
    /// Hạn làm mới danh mục (giây); `None` = mặc định 24 giờ.
    pub ttl_secs: Option<u64>,
    /// Chốt an toàn của QA: từ chối mọi kết nối ngoài loopback.
    pub local_only: bool,
}

impl NetConfig {
    pub fn production() -> Self {
        Self { catalog_url: DEFAULT_CATALOG_URL.into(), raw_base: DEFAULT_RAW_BASE.into(), tags_url: Some(crate::tags::DEFAULT_TAGS_URL.into()), fallback_base: crate::fetch::FALLBACK_ENABLED.then(|| crate::fetch::DEFAULT_FALLBACK_BASE.into()), ttl_secs: None, local_only: false }
    }

    /// `allow_override` = bản debug. Bản release gọi với `false` nên biến môi trường bị bỏ qua hoàn toàn.
    pub fn from_lookup(allow_override: bool, get: impl Fn(&str) -> Option<String>) -> Self {
        let mut c = Self::production();
        if !allow_override {
            return c;
        }
        let nonempty = |k| get(k).map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
        if let Some(v) = nonempty(ENV_CATALOG_URL) {
            c.catalog_url = v;
        }
        if let Some(v) = nonempty(ENV_RAW_BASE) {
            c.raw_base = v.trim_end_matches('/').to_string();
        }
        c.ttl_secs = nonempty(ENV_TTL_SECS).and_then(|v| v.parse().ok());
        c.local_only = nonempty(ENV_LOCAL_ONLY).is_some_and(|v| v == "1");
        match get(ENV_FALLBACK_BASE).map(|v| v.trim().to_string()) {
            Some(v) if v.is_empty() || v == "off" => c.fallback_base = None,
            Some(v) => c.fallback_base = Some(v),
            // chốt "chỉ loopback" mà không chỉ định dự phòng: bỏ jsDelivr để không bao giờ ra mạng thật
            None if c.local_only => c.fallback_base = None,
            None => {}
        }
        // đã trỏ danh mục sang mock hoặc chốt loopback mà không chỉ file tag: không tải, để không bao giờ ra mạng thật
        c.tags_url = nonempty(ENV_TAGS_URL).or_else(|| (nonempty(ENV_CATALOG_URL).is_none() && !c.local_only).then_some(c.tags_url.take()).flatten());
        c
    }

    pub fn from_process() -> Self {
        Self::from_lookup(cfg!(debug_assertions), |k| std::env::var(k).ok())
    }
}
