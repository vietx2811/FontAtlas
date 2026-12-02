//! Dựng danh mục từ một bản checkout (đầy đủ hoặc sparse) của google/fonts. Chỉ đọc; không gọi mạng.

use std::collections::BTreeSet;
use std::io::Read;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use crate::catalog::{Axis, Catalog, FileEntry, Family, SCHEMA_VERSION, Style};
use crate::textproto::{self, Msg};

/// Thư mục giấy phép của google/fonts chứa họ font.
const LICENSE_DIRS: [&str; 3] = ["apache", "ofl", "ufl"];
const LICENSE_FILES: [&str; 3] = ["OFL.txt", "LICENSE.txt", "UFL.txt"];

pub struct BuildOptions {
    pub repo: PathBuf,
    pub commit: String,
    /// true: một họ lỗi làm hỏng cả lần dựng; false: bỏ qua họ đó và ghi vào `skipped`.
    pub strict: bool,
}

pub struct BuildReport {
    pub catalog: Catalog,
    /// (thư mục họ, lý do).
    pub skipped: Vec<(String, String)>,
}

#[derive(Debug, thiserror::Error)]
pub enum BuildError {
    #[error("{0}: {1}")]
    Family(String, String),
    #[error("duplicate family name: {0}")]
    Duplicate(String),
    #[error("no families found under {0}")]
    Empty(String),
    #[error("io: {0}")]
    Io(String),
    #[error("bad commit id (need 40 hex chars)")]
    BadCommit,
}

pub fn build(opts: &BuildOptions) -> Result<BuildReport, BuildError> {
    if opts.commit.len() != 40 || !opts.commit.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(BuildError::BadCommit);
    }
    let mut families = Vec::new();
    let mut skipped = Vec::new();
    for lic in LICENSE_DIRS {
        let root = opts.repo.join(lic);
        if !root.is_dir() {
            continue;
        }
        let mut dirs: Vec<_> = std::fs::read_dir(&root)
            .map_err(|e| BuildError::Io(e.to_string()))?
            .filter_map(|e| e.ok())
            .filter(|e| e.path().is_dir())
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        dirs.sort();
        for d in dirs {
            let rel = format!("{lic}/{d}");
            if !root.join(&d).join("METADATA.pb").is_file() {
                continue;
            }
            match family(&opts.repo, &rel) {
                Ok(f) => families.push(f),
                Err(why) if opts.strict => return Err(BuildError::Family(rel, why)),
                Err(why) => skipped.push((rel, why)),
            }
        }
    }
    if families.is_empty() {
        return Err(BuildError::Empty(opts.repo.display().to_string()));
    }
    families.sort_by(|a, b| a.family.to_lowercase().cmp(&b.family.to_lowercase()).then(a.dir.cmp(&b.dir)));
    let mut seen = BTreeSet::new();
    for f in &families {
        if !seen.insert(f.family.to_lowercase()) {
            return Err(BuildError::Duplicate(f.family.clone()));
        }
    }
    Ok(BuildReport { catalog: Catalog { schema_version: SCHEMA_VERSION, repo_commit: opts.commit.to_lowercase(), families }, skipped })
}

fn family(repo: &Path, rel: &str) -> Result<Family, String> {
    let dir = repo.join(rel);
    let text = std::fs::read_to_string(dir.join("METADATA.pb")).map_err(|e| format!("METADATA.pb: {e}"))?;
    let m = textproto::parse(&text).map_err(|e| format!("METADATA.pb: {}", e.0))?;
    let name = m.str("name").filter(|s| !s.is_empty()).ok_or("no name")?.to_string();
    let mut files: Vec<FileEntry> = Vec::new();
    let mut styles = Vec::new();
    for f in m.msgs("fonts") {
        let filename = f.str("filename").ok_or("font without filename")?;
        if filename.is_empty() || filename.contains('/') || filename.contains('\\') || filename.starts_with('.') {
            return Err(format!("unsafe filename {filename:?}"));
        }
        let path = format!("{rel}/{filename}");
        if !files.iter().any(|e| e.path == path) {
            files.push(hash_file(&dir.join(filename), path.clone())?);
        }
        styles.push(Style {
            style: f.str("style").unwrap_or("normal").to_string(),
            weight: f.num("weight").map(|w| w as u32).unwrap_or(400),
            post_script_name: f.str("post_script_name").unwrap_or_default().to_string(),
            full_name: f.str("full_name").unwrap_or_default().to_string(),
            file: path,
        });
    }
    if styles.is_empty() {
        return Err("no fonts".into());
    }
    let subsets: Vec<String> = m.strs("subsets").map(str::to_string).collect();
    let license_file = LICENSE_FILES
        .iter()
        .find(|n| dir.join(n).is_file())
        .map(|n| hash_file(&dir.join(n), format!("{rel}/{n}")))
        .transpose()?;
    Ok(Family {
        family: name,
        dir: rel.to_string(),
        category: m.str("category").unwrap_or_default().to_string(),
        designers: designers(&m),
        license: m.str("license").unwrap_or_default().to_string(),
        date_added: m.str("date_added").filter(|s| !s.is_empty()).map(str::to_string),
        axes: m.msgs("axes").filter_map(|a| Some(Axis { tag: a.str("tag")?.to_string(), min: a.num("min_value")?, max: a.num("max_value")? })).collect(),
        vietnamese: subsets.iter().any(|s| s == "vietnamese"),
        subsets,
        styles,
        files,
        license_file,
    })
}

fn designers(m: &Msg) -> Vec<String> {
    m.str("designer").unwrap_or_default().split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect()
}

fn hash_file(p: &Path, path: String) -> Result<FileEntry, String> {
    let mut bytes = Vec::new();
    // trần 64 MB: file font lớn nhất của Google Fonts chỉ vài MB
    std::fs::File::open(p).and_then(|f| f.take(64 * 1024 * 1024).read_to_end(&mut bytes)).map_err(|e| format!("{path}: {e}"))?;
    let sha256 = Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
    Ok(FileEntry { version: font_version(&bytes), size: bytes.len() as u64, sha256, path })
}

/// Cùng cách đọc với chỉ mục cục bộ (name ID 5, bản tiếng Anh hoặc bản đầu).
fn font_version(bytes: &[u8]) -> Option<String> {
    use skrifa::{MetadataProvider, string::StringId};
    let font = read_fonts::FontRef::new(bytes).ok()?;
    let v = font.localized_strings(StringId::VERSION_STRING).english_or_first()?.to_string();
    Some(v).filter(|s| !s.is_empty())
}
