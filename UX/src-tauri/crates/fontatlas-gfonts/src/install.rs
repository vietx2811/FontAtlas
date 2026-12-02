//! Tải một họ font vào thư mục quản lý: tải vào thư mục tạm cùng volume → kiểm kích thước + sha256 → ghi giấy phép và
//! `provenance.json` → đổi tên thành thư mục họ. Sai sha256 thì bỏ cả họ, không để file dở trong thư mục quản lý.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::catalog::{FileEntry, Family};
use crate::fetch::{FetchError, Fetcher};
use crate::http;

pub const PROVENANCE: &str = "provenance.json";
const STAGING_PREFIX: &str = ".staging-";

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum InstallError {
    #[error("offline: {0}")]
    Offline(String),
    #[error("sha_mismatch: {0}")]
    ShaMismatch(String),
    #[error("not_in_catalog: {0}")]
    NotFound(String),
    #[error("not_writable: {0}")]
    NotWritable(String),
    #[error("io_failed: {0}")]
    Io(String),
    #[error("cancelled")]
    Cancelled,
    /// Tên họ hoặc tên file trong danh mục không an toàn để làm tên thư mục/file.
    #[error("bad_name: {0}")]
    BadName(String),
    /// Thư mục đích đã có (cập nhật dùng đường riêng).
    #[error("exists")]
    Exists,
}

impl InstallError {
    /// Mã thống nhất với `OnlineError::code` của 06.
    pub fn code(&self) -> &'static str {
        match self {
            InstallError::Offline(_) => "offline",
            InstallError::ShaMismatch(_) => "sha_mismatch",
            InstallError::NotFound(_) => "not_in_catalog",
            InstallError::NotWritable(_) => "not_writable",
            InstallError::Io(_) | InstallError::BadName(_) | InstallError::Exists | InstallError::Cancelled => "io_failed",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Provenance {
    pub schema_version: u32,
    pub family: String,
    pub repo_commit: String,
    /// Thư mục họ trong repo google/fonts.
    pub dir: String,
    pub license: String,
    /// Unix giây.
    pub downloaded_at: u64,
    pub files: Vec<ProvFile>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProvFile {
    /// Tên file trong thư mục họ.
    pub name: String,
    pub url: String,
    pub sha256: String,
    pub size: u64,
    pub version: Option<String>,
}

/// Số file của MỘT họ tải đồng thời.
pub const FILE_CONCURRENCY: usize = 3;

pub struct Installer {
    pub fetcher: Fetcher,
}

impl Installer {
    /// Không có nguồn dự phòng (test cũ / cấu hình tối giản).
    pub fn new(client: reqwest::Client, raw_base: &str, local_only: bool) -> Self {
        Self { fetcher: Fetcher::new(client, raw_base, None, local_only) }
    }
}

/// Một họ đã tải xong vào thư mục tạm, chưa vào thư mục quản lý.
#[derive(Debug)]
pub struct Staged {
    pub dir: PathBuf,
    pub provenance: Provenance,
}

/// Tên thư mục từ tên họ: giữ chữ, số, khoảng trắng, `-`, `_`, `.`; còn lại thành `_`; không bắt đầu bằng `.`.
pub fn dir_name(family: &str) -> Result<String, InstallError> {
    let s: String = family.trim().chars().map(|c| if c.is_alphanumeric() || " -_.".contains(c) { c } else { '_' }).collect();
    let s = s.trim_start_matches('.').trim().to_string();
    if s.is_empty() || s.len() > 100 {
        return Err(InstallError::BadName(family.chars().take(40).collect()));
    }
    Ok(s)
}

fn base_name(path: &str) -> Result<&str, InstallError> {
    let n = path.rsplit('/').next().unwrap_or_default();
    if n.is_empty() || n.starts_with('.') || n.contains(['\\', '\0']) || n.eq_ignore_ascii_case(PROVENANCE) || path.split('/').any(|s| s == "..") {
        return Err(InstallError::BadName(path.chars().take(80).collect()));
    }
    Ok(n)
}

/// Mỗi đoạn đường dẫn được mã hoá phần trăm (`[`, `]`, `,` trong tên font Google).
pub fn encode_path(path: &str) -> String {
    let mut out = String::new();
    for b in path.bytes() {
        if b.is_ascii_alphanumeric() || b"-._~/".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

pub fn file_url(raw_base: &str, commit: &str, path: &str) -> String {
    format!("{}/{}/{}", raw_base.trim_end_matches('/'), commit, encode_path(path))
}

fn hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

impl Installer {
    /// Tải mọi file của họ + giấy phép vào `<managed>/.staging-*`. `progress(đã xong, tổng)` tính theo byte khai báo.
    pub async fn download(&self, fam: &Family, commit: &str, managed: &Path, now: u64, progress: &(dyn Fn(u64, u64) + Sync), cancel: &AtomicBool) -> Result<Staged, InstallError> {
        dir_name(&fam.family)?;
        std::fs::create_dir_all(managed).map_err(|e| InstallError::NotWritable(e.to_string()))?;
        let stage = managed.join(format!("{STAGING_PREFIX}{}-{}", std::process::id(), unique()));
        std::fs::create_dir(&stage).map_err(|e| InstallError::NotWritable(e.to_string()))?;
        match self.fill(fam, commit, &stage, now, progress, cancel).await {
            Ok(provenance) => Ok(Staged { dir: stage, provenance }),
            Err(e) => {
                let _ = std::fs::remove_dir_all(&stage);
                Err(e)
            }
        }
    }

    async fn fill(&self, fam: &Family, commit: &str, stage: &Path, now: u64, progress: &(dyn Fn(u64, u64) + Sync), cancel: &AtomicBool) -> Result<Provenance, InstallError> {
        let entries: Vec<&FileEntry> = fam.files.iter().chain(fam.license_file.iter()).collect();
        // kiểm tên trước khi chạm mạng
        let mut names: Vec<&str> = Vec::new();
        for e in &entries {
            let name = base_name(&e.path)?;
            if names.contains(&name) {
                return Err(InstallError::BadName(name.to_string()));
            }
            names.push(name);
        }
        let total: u64 = entries.iter().map(|e| e.size).sum();
        let mut done = 0u64;
        for chunk in entries.chunks(FILE_CONCURRENCY).zip(names.chunks(FILE_CONCURRENCY)) {
            if cancel.load(Ordering::SeqCst) {
                return Err(InstallError::Cancelled);
            }
            let dests: Vec<PathBuf> = chunk.1.iter().map(|n| stage.join(n)).collect();
            let futs: Vec<_> = chunk.0.iter().zip(&dests).map(|(e, d)| self.fetcher.fetch_to(commit, e, d, cancel)).collect();
            let results = http::join_all(futs).await;
            // lỗi đáng nói nhất: hủy > sai sha > còn lại
            let mut worst: Option<InstallError> = None;
            for (r, (e, name)) in results.into_iter().zip(chunk.0.iter().zip(chunk.1)) {
                match r {
                    Ok(()) => done += e.size,
                    Err(err) => {
                        let mapped = match err {
                            FetchError::Offline(m) => InstallError::Offline(m),
                            FetchError::NotFound => InstallError::NotFound((*name).to_string()),
                            FetchError::ShaMismatch => InstallError::ShaMismatch((*name).to_string()),
                            FetchError::Cancelled => InstallError::Cancelled,
                            FetchError::Io(m) => InstallError::NotWritable(m),
                        };
                        let rank = |x: &InstallError| match x {
                            InstallError::Cancelled => 0,
                            InstallError::ShaMismatch(_) => 1,
                            _ => 2,
                        };
                        if worst.as_ref().is_none_or(|w| rank(&mapped) < rank(w)) {
                            worst = Some(mapped);
                        }
                    }
                }
            }
            if let Some(w) = worst {
                return Err(w);
            }
            progress(done, total);
        }
        let files = entries
            .iter()
            .zip(&names)
            .map(|(e, name)| ProvFile { name: (*name).to_string(), url: file_url(&self.fetcher.primary, commit, &e.path), sha256: e.sha256.to_lowercase(), size: e.size, version: e.version.clone() })
            .collect();
        let prov = Provenance { schema_version: 1, family: fam.family.clone(), repo_commit: commit.to_string(), dir: fam.dir.clone(), license: fam.license.clone(), downloaded_at: now, files };
        std::fs::write(stage.join(PROVENANCE), serde_json::to_vec_pretty(&prov).expect("provenance serialises")).map_err(|e| InstallError::NotWritable(e.to_string()))?;
        Ok(prov)
    }
}

/// Đưa thư mục tạm vào chỗ chính thức `<managed>/<tên họ>` (cùng volume: một lần rename). Đã có thì `Exists`, không ghi đè.
pub fn commit(staged: Staged, managed: &Path) -> Result<PathBuf, InstallError> {
    let base = dir_name(&staged.provenance.family)?;
    let names: Vec<std::ffi::OsString> = std::fs::read_dir(&staged.dir).map(|rd| rd.flatten().map(|e| e.file_name()).collect()).unwrap_or_default();
    // Library dùng chung `<Họ>/` với bản chép của người dùng: nếu thư mục họ đã có (không do Google tải) thì GỘP file vào đó khi không trùng
    // tên với file nào đang có; trùng tên → dùng thư mục riêng `<Họ> (Google Fonts)`. Không bao giờ đè hay đổi tên file có sẵn.
    for candidate in [base.clone(), format!("{base} (Google Fonts)")] {
        let target = managed.join(&candidate);
        if !target.exists() {
            return std::fs::rename(&staged.dir, &target).map(|_| target).map_err(|e| {
                let _ = std::fs::remove_dir_all(&staged.dir);
                InstallError::Io(e.to_string())
            });
        }
        if target.join(PROVENANCE).exists() {
            let _ = std::fs::remove_dir_all(&staged.dir);
            return Err(InstallError::Exists);
        }
        if names.iter().any(|n| target.join(n).exists()) {
            continue;
        }
        let mut moved: Vec<PathBuf> = Vec::new();
        for n in &names {
            let to = target.join(n);
            if let Err(e) = std::fs::rename(staged.dir.join(n), &to) {
                for m in &moved {
                    let _ = std::fs::remove_file(m); // chỉ là file ta vừa đặt vào
                }
                let _ = std::fs::remove_dir_all(&staged.dir);
                return Err(InstallError::Io(e.to_string()));
            }
            moved.push(to);
        }
        let _ = std::fs::remove_dir_all(&staged.dir);
        return Ok(target);
    }
    let _ = std::fs::remove_dir_all(&staged.dir);
    Err(InstallError::Exists)
}

pub fn read_provenance(family_dir: &Path) -> Option<Provenance> {
    serde_json::from_slice(&std::fs::read(family_dir.join(PROVENANCE)).ok()?).ok()
}

/// Dọn thư mục tạm bỏ lại do app thoát giữa chừng (chỉ đụng thư mục `.staging-*` trong `managed`).
pub fn sweep_staging(managed: &Path) {
    let Ok(rd) = std::fs::read_dir(managed) else { return };
    for e in rd.flatten() {
        if e.file_name().to_string_lossy().starts_with(STAGING_PREFIX) && e.path().is_dir() {
            let _ = std::fs::remove_dir_all(e.path());
        }
    }
}

fn unique() -> u64 {
    use std::sync::atomic::AtomicU64;
    static N: AtomicU64 = AtomicU64::new(0);
    N.fetch_add(1, Ordering::SeqCst)
}

/// Mọi file ghi trong `provenance.json` có mặt trong `dir` với đúng kích thước và sha256.
pub fn verify_dir(dir: &Path, p: &Provenance) -> bool {
    p.files.iter().all(|f| match std::fs::read(dir.join(&f.name)) {
        Ok(b) => b.len() as u64 == f.size && hex(&b) == f.sha256.to_lowercase(),
        Err(_) => false,
    }) && dir.join(PROVENANCE).is_file()
}

/// Chép thư mục họ (file phẳng) sang `dst` rồi kiểm lại bằng provenance; lỗi thì xoá bản chép dở.
pub fn copy_verified(src: &Path, dst: &Path, p: &Provenance) -> Result<(), InstallError> {
    let r = (|| -> std::io::Result<()> {
        std::fs::create_dir(dst)?;
        for e in std::fs::read_dir(src)? {
            let e = e?;
            if e.path().is_file() {
                std::fs::copy(e.path(), dst.join(e.file_name()))?;
            }
        }
        Ok(())
    })();
    if let Err(e) = r {
        let _ = std::fs::remove_dir_all(dst);
        return Err(InstallError::Io(e.to_string()));
    }
    if !verify_dir(dst, p) {
        let _ = std::fs::remove_dir_all(dst);
        return Err(InstallError::ShaMismatch(p.family.clone()));
    }
    Ok(())
}
