//! Xem trước font chưa tải: lấy file Regular của họ vào thư mục cache riêng (KHÔNG cài, KHÔNG kích hoạt, KHÔNG vào chỉ mục).
//! Tên file cache = sha256 của file (nội dung đã kiểm), nên cùng file không tải hai lần và tên không đoán được từ đường dẫn.

use std::path::{Path, PathBuf};

use crate::catalog::{FileEntry, Family};
use std::sync::atomic::AtomicBool;

use crate::fetch::{FetchError, Fetcher};
use crate::http;

/// Tối đa tải đồng thời cho xem trước.
pub const CONCURRENCY: usize = 4;
pub const MAX_CACHE_BYTES: u64 = 200 * 1024 * 1024;

/// File dùng để xem trước: style `normal` có weight gần 400 nhất, nếu không thì style đầu.
pub fn pick_regular(fam: &Family) -> Option<&FileEntry> {
    let best = fam
        .styles
        .iter()
        .min_by_key(|s| (s.style != "normal", (s.weight as i64 - 400).abs()))?;
    fam.files.iter().find(|f| f.path == best.file)
}

/// Tên file trong cache (đã kèm đuôi `.ttf`) cho một file của danh mục.
pub fn cache_name(e: &FileEntry) -> String {
    format!("{}.ttf", e.sha256.to_lowercase())
}

pub fn cached_path(dir: &Path, e: &FileEntry) -> PathBuf {
    dir.join(cache_name(e))
}

/// Tải (nếu chưa có) và trả đường dẫn file cache. Sai sha256/kích thước ở mọi nguồn → lỗi, không ghi gì.
pub async fn fetch_one(f: &Fetcher, commit: &str, e: &FileEntry, dir: &Path) -> Result<PathBuf, FetchError> {
    fetch_one_cancellable(f, commit, e, dir, &AtomicBool::new(false)).await
}

/// Như `fetch_one`, nhưng `cancel` bật thì bỏ file đang tải dở.
pub async fn fetch_one_cancellable(f: &Fetcher, commit: &str, e: &FileEntry, dir: &Path, cancel: &AtomicBool) -> Result<PathBuf, FetchError> {
    // sha256 làm tên file: phải đúng 64 hex
    if e.sha256.len() != 64 || !e.sha256.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(FetchError::Io("bad_sha256".into()));
    }
    let dest = cached_path(dir, e);
    if dest.is_file() {
        // chạm mtime để LRU coi là mới dùng
        let _ = std::fs::File::options().append(true).open(&dest).and_then(|f| f.set_modified(std::time::SystemTime::now()));
        return Ok(dest);
    }
    std::fs::create_dir_all(dir).map_err(|er| FetchError::Io(er.to_string()))?;
    f.fetch_to(commit, e, &dest, cancel).await?;
    Ok(dest)
}

/// Nhiều họ cùng lúc (tối đa `CONCURRENCY`). Trả kết quả theo thứ tự đầu vào.
pub async fn fetch_many(f: &Fetcher, commit: &str, items: Vec<FileEntry>, dir: &Path) -> Vec<Result<PathBuf, FetchError>> {
    let mut out = Vec::with_capacity(items.len());
    for chunk in items.chunks(CONCURRENCY) {
        out.extend(http::join_all(chunk.iter().map(|e| fetch_one(f, commit, e, dir)).collect()).await);
    }
    out
}

pub async fn fetch_many_cancellable(f: &Fetcher, commit: &str, items: Vec<FileEntry>, dir: &Path, cancel: &AtomicBool) -> Vec<Result<PathBuf, FetchError>> {
    let mut out = Vec::with_capacity(items.len());
    for chunk in items.chunks(CONCURRENCY) {
        out.extend(http::join_all(chunk.iter().map(|e| fetch_one_cancellable(f, commit, e, dir, cancel)).collect()).await);
    }
    out
}

/// Giữ thư mục cache ≤ `max` byte: xoá file cũ nhất (theo mtime) trước. Chỉ đụng file `<sha256>.ttf` và `.part` dở.
pub fn prune(dir: &Path, max: u64) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut files: Vec<(std::time::SystemTime, u64, PathBuf)> = rd
        .flatten()
        .filter(|e| {
            let n = e.file_name().to_string_lossy().into_owned();
            n.ends_with(".ttf") || n.ends_with(".part")
        })
        .filter_map(|e| {
            let m = e.metadata().ok()?;
            m.is_file().then(|| (m.modified().unwrap_or(std::time::UNIX_EPOCH), m.len(), e.path()))
        })
        .collect();
    let mut total: u64 = files.iter().map(|f| f.1).sum();
    files.sort();
    for (_, len, p) in files {
        if total <= max {
            break;
        }
        if std::fs::remove_file(&p).is_ok() {
            total = total.saturating_sub(len);
        }
    }
}

/// Xoá toàn bộ cache xem trước (cho nút xoá trong Cài đặt).
pub fn clear(dir: &Path) {
    prune(dir, 0);
}
