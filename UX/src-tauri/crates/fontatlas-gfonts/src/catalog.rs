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
    /// Có giá trị ngoài quy tắc (commit, thư mục, đường dẫn, sha256): từ chối cả danh mục.
    #[error("catalog_invalid")]
    Invalid,
}

const LICENSE_DIRS: [&str; 3] = ["ofl", "apache", "ufl"];

fn is_hex(s: &str, n: usize) -> bool {
    s.len() == n && s.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Một đoạn đường dẫn an toàn: không rỗng, không `.`/`..`, không dấu gạch chéo/ngược, không ký tự điều khiển.
fn safe_segment(s: &str) -> bool {
    !s.is_empty() && s != "." && s != ".." && !s.starts_with('.') && !s.chars().any(|c| c == '/' || c == '\\' || c.is_control())
}

fn valid_file(e: &FileEntry, family_dir: &str) -> bool {
    let mut it = e.path.split('/');
    let (Some(a), Some(b), Some(c), None) = (it.next(), it.next(), it.next(), it.next()) else { return false };
    LICENSE_DIRS.contains(&a) && safe_segment(b) && safe_segment(c) && format!("{a}/{b}") == family_dir && is_hex(&e.sha256, 64) && e.size > 0
}

impl Catalog {
    /// Quy tắc nạp: commit 40 hex; `dir` = `ofl|apache|ufl/<họ>`; mọi file dưới đúng `dir` của họ, sha256 64 hex; style trỏ file có thật.
    pub fn validate(&self) -> Result<(), CatalogError> {
        if !is_hex(&self.repo_commit, 40) {
            return Err(CatalogError::Invalid);
        }
        for f in &self.families {
            let mut it = f.dir.split('/');
            let (Some(a), Some(b), None) = (it.next(), it.next(), it.next()) else { return Err(CatalogError::Invalid) };
            if !LICENSE_DIRS.contains(&a) || !safe_segment(b) || f.family.trim().is_empty() {
                return Err(CatalogError::Invalid);
            }
            if f.files.is_empty() || !f.files.iter().chain(f.license_file.iter()).all(|e| valid_file(e, &f.dir)) {
                return Err(CatalogError::Invalid);
            }
            if !f.styles.iter().all(|s| f.files.iter().any(|e| e.path == s.file)) {
                return Err(CatalogError::Invalid);
            }
        }
        Ok(())
    }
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
        cat.validate()?;
        Ok(cat)
    }
}
