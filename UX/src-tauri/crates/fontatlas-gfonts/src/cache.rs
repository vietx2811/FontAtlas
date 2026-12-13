//! Cache danh mục trên đĩa + làm mới tối đa mỗi ngày một lần. Không có mạng thì dùng bản cache (offline).

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::catalog::Catalog;
use crate::http::{self, Got, HttpError};

pub const FILE: &str = "gf-catalog.json.gz";
pub const META: &str = "gf-catalog.meta.json";
/// Làm mới tự động không quá một lần mỗi 24 giờ.
pub const REFRESH_SECS: u64 = 24 * 3600;
/// Trần tải về cho file danh mục (bản thật ~0,5 MB).
pub const MAX_DOWNLOAD: usize = 16 * 1024 * 1024;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Meta {
    /// Lần cuối hỏi máy chủ thành công (unix giây); dùng để giới hạn một lần/ngày.
    pub fetched_at: u64,
    pub etag: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Refresh {
    /// Còn trong hạn 24 giờ, không gọi mạng.
    Fresh,
    /// Máy chủ báo không đổi.
    Unchanged,
    /// Tải bản mới và đã lưu.
    Updated,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum RefreshError {
    #[error(transparent)]
    Http(#[from] HttpError),
    /// Bản tải về hỏng hoặc sai phiên bản schema: bản cache cũ được giữ nguyên.
    #[error("catalog_invalid")]
    Invalid,
    #[error("io_failed: {0}")]
    Io(String),
}

pub struct CatalogCache {
    dir: PathBuf,
    ttl: u64,
}

impl CatalogCache {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into(), ttl: REFRESH_SECS }
    }

    /// Thay hạn làm mới (chỉ debug/test: thử cập nhật không phải đợi một ngày).
    pub fn with_ttl(mut self, secs: u64) -> Self {
        self.ttl = secs;
        self
    }

    /// Bản cache hợp lệ (nếu có). Hỏng thì coi như chưa có.
    pub fn load(&self) -> Option<(Catalog, Meta)> {
        let cat = Catalog::from_gz(&std::fs::read(self.dir.join(FILE)).ok()?).ok()?;
        let meta = std::fs::read(self.dir.join(META)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        Some((cat, meta))
    }

    pub fn is_due(&self, now: u64) -> bool {
        self.load().is_none_or(|(_, m)| now.saturating_sub(m.fetched_at) >= self.ttl || m.fetched_at > now)
    }

    /// Làm mới từ `url`. `force` bỏ qua hạn 24 giờ. Lỗi mạng/dữ liệu không đụng bản cache.
    pub async fn refresh(&self, client: &reqwest::Client, url: &str, local_only: bool, now: u64, force: bool) -> Result<Refresh, RefreshError> {
        let cached = self.load();
        if !force && !self.is_due(now) {
            return Ok(Refresh::Fresh);
        }
        // chỉ gửi If-None-Match khi bản cache còn đọc được
        let etag = cached.as_ref().and_then(|(_, m)| m.etag.clone());
        match http::get(client, url, local_only, etag.as_deref(), MAX_DOWNLOAD).await? {
            Got::NotModified => {
                let (_, mut m) = cached.ok_or(RefreshError::Invalid)?;
                m.fetched_at = now;
                self.write_meta(&m)?;
                Ok(Refresh::Unchanged)
            }
            Got::Body { bytes, etag } => {
                Catalog::from_gz(&bytes).map_err(|_| RefreshError::Invalid)?;
                std::fs::create_dir_all(&self.dir).map_err(|e| RefreshError::Io(e.to_string()))?;
                write_atomic(&self.dir.join(FILE), &bytes)?;
                self.write_meta(&Meta { fetched_at: now, etag })?;
                Ok(Refresh::Updated)
            }
        }
    }

    fn write_meta(&self, m: &Meta) -> Result<(), RefreshError> {
        write_atomic(&self.dir.join(META), &serde_json::to_vec(m).expect("meta serialises"))
    }
}

pub(crate) fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), RefreshError> {
    let tmp = path.with_extension("part");
    std::fs::write(&tmp, bytes).and_then(|_| std::fs::rename(&tmp, path)).map_err(|e| RefreshError::Io(e.to_string()))
}
