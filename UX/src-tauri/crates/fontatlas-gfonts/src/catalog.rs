//! Định dạng `gf-catalog.json.gz`: mỗi họ font kèm đường dẫn + sha256 từng file ở một commit của google/fonts.

use std::io::{Read, Write};

use serde::{Deserialize, Serialize};

pub const SCHEMA_VERSION: u32 = 1;
/// Trần sau khi giải nén: chống file nén độc hại (danh mục thật ~10 MB).
pub const MAX_JSON_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Catalog {
    pub schema_version: u32,
    /// Commit đầy đủ của google/fonts mà mọi `path` trỏ tới.
    pub repo_commit: String,
    pub families: Vec<Family>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Family {
    pub family: String,
    /// Thư mục trong repo, ví dụ `ofl/inter`.
    pub dir: String,
    /// Nguyên văn METADATA.pb: SANS_SERIF, SERIF, DISPLAY, HANDWRITING, MONOSPACE.
    pub category: String,
    pub designers: Vec<String>,
    /// OFL, APACHE2 hoặc UFL (theo METADATA.pb).
    pub license: String,
    pub date_added: Option<String>,
    pub axes: Vec<Axis>,
    pub subsets: Vec<String>,
    pub vietnamese: bool,
    pub styles: Vec<Style>,
    /// Các file font duy nhất của họ (mỗi style trỏ vào một file qua `Style::file`).
    pub files: Vec<FileEntry>,
    pub license_file: Option<FileEntry>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Axis {
    pub tag: String,
    pub min: f64,
    pub max: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Style {
    /// `normal` | `italic`.
    pub style: String,
    pub weight: u32,
    pub post_script_name: String,
    pub full_name: String,
    /// Đường dẫn trong repo, khớp một phần tử của `Family::files`.
    pub file: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FileEntry {
    /// Đường dẫn từ gốc repo, ví dụ `ofl/inter/Inter[opsz,wght].ttf`.
    pub path: String,
    pub sha256: String,
    pub size: u64,
    /// Chuỗi phiên bản (name ID 5) của file font, cùng nguồn với chỉ mục cục bộ; `None` nếu không đọc được hoặc không phải font.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    /// Git blob id của file ở commit của danh mục: lần dựng sau bỏ qua việc tải/băm file nếu blob không đổi.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blob_id: Option<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum CatalogError {
    #[error("catalog_corrupt")]
    Corrupt,
    #[error("catalog_too_large")]
    TooLarge,
    #[error("catalog_schema_unsupported")]
    Schema,
}

impl Catalog {
    /// JSON nén gzip, xác định (không có thời gian trong header) để cùng đầu vào cho cùng byte.
    pub fn to_gz(&self) -> Vec<u8> {
        let json = serde_json::to_vec(self).expect("catalog serialises");
        let mut enc = flate2::GzBuilder::new().mtime(0).write(Vec::new(), flate2::Compression::best());
        enc.write_all(&json).expect("write to vec");
        enc.finish().expect("finish gzip")
    }

    pub fn from_gz(bytes: &[u8]) -> Result<Catalog, CatalogError> {
        let mut json = Vec::new();
        let mut dec = flate2::read::GzDecoder::new(bytes).take(MAX_JSON_BYTES + 1);
        dec.read_to_end(&mut json).map_err(|_| CatalogError::Corrupt)?;
        if json.len() as u64 > MAX_JSON_BYTES {
            return Err(CatalogError::TooLarge);
        }
        let cat: Catalog = serde_json::from_slice(&json).map_err(|_| CatalogError::Corrupt)?;
        if cat.schema_version != SCHEMA_VERSION {
            return Err(CatalogError::Schema);
        }
        Ok(cat)
    }
}
