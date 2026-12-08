//! Xem trước font chưa tải: lấy file Regular của họ vào thư mục cache riêng (KHÔNG cài, KHÔNG kích hoạt, KHÔNG vào chỉ mục).
//! Tên file cache = sha256 của file (nội dung đã kiểm), nên cùng file không tải hai lần và tên không đoán được từ đường dẫn.

use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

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
        touch(&dest);
        return Ok(dest);
    }
    std::fs::create_dir_all(dir).map_err(|er| FetchError::Io(er.to_string()))?;
    f.fetch_to(commit, e, &dest, cancel).await?;
    Ok(dest)
}

/// Chạm mtime để LRU coi file là mới dùng.
pub fn touch(path: &Path) {
    let _ = std::fs::File::options().append(true).open(path).and_then(|f| f.set_modified(std::time::SystemTime::now()));
}

/// Như `fetch_one_cancellable`, nhưng bỏ ngay cả khi máy chủ chưa trả lời hoặc đang chờ thử lại.
pub async fn fetch_one_abortable(f: &Fetcher, commit: &str, e: &FileEntry, dir: &Path, cancel: &AtomicBool) -> Result<PathBuf, FetchError> {
    {
        let mut fut = Box::pin(fetch_one_cancellable(f, commit, e, dir, cancel));
        loop {
            match tokio::time::timeout(Duration::from_millis(50), &mut fut).await {
                Ok(r) => return r,
                Err(_) if cancel.load(Ordering::SeqCst) => break,
                Err(_) => {}
            }
        }
    }
    // lượt tải đã bị bỏ giữa chừng: tự dọn file dở
    let _ = std::fs::remove_file(cached_path(dir, e).with_extension("part"));
    Err(FetchError::Cancelled)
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

/// `.part` mới hơn mức này coi như một lượt tải đang ghi.
const PART_ALIVE: Duration = Duration::from_secs(3600);

/// Giữ thư mục cache ≤ `max` byte: xoá file lâu không dùng nhất (theo mtime) trước. Chỉ đụng file `<sha256>.ttf` và `.part`.
/// `.part` đang tải không bị xoá, trừ khi `max == 0` (xoá toàn bộ).
pub fn prune(dir: &Path, max: u64) {
    // hai lượt dọn song song sẽ tính sai tổng và xoá quá tay
    static ONE: Mutex<()> = Mutex::new(());
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut files: Vec<(SystemTime, u64, PathBuf)> = rd
        .flatten()
        .filter_map(|e| {
            let n = e.file_name().to_string_lossy().into_owned();
            let part = n.ends_with(".part");
            if !part && !n.ends_with(".ttf") {
                return None;
            }
            let m = e.metadata().ok()?;
            let used = m.modified().unwrap_or(std::time::UNIX_EPOCH);
            if part && max > 0 && used.elapsed().map_or(true, |age| age < PART_ALIVE) {
                return None;
            }
            m.is_file().then(|| (used, m.len(), e.path()))
        })
        .collect();
    let mut total: u64 = files.iter().map(|f| f.1).sum();
    files.sort();
    for (_, len, p) in files {
        // .part bỏ dở lâu thì dọn dù chưa vượt trần
        if total <= max && p.extension().is_none_or(|x| x != "part") {
            continue;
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
