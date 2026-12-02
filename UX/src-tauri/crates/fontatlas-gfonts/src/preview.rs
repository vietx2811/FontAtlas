//! Xem trước font chưa tải: lấy file Regular của họ vào thư mục cache riêng (KHÔNG cài, KHÔNG kích hoạt, KHÔNG vào chỉ mục).
//! Tên file cache = sha256 của file (nội dung đã kiểm), nên cùng file không tải hai lần và tên không đoán được từ đường dẫn.

use std::path::{Path, PathBuf};

use crate::catalog::{FileEntry, Family};
use crate::http::{self, Got, HttpError};
use crate::install::file_url;

/// Tối đa tải đồng thời cho xem trước.
pub const CONCURRENCY: usize = 4;
pub const MAX_CACHE_BYTES: u64 = 200 * 1024 * 1024;
const MAX_FILE: usize = 16 * 1024 * 1024;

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

/// Tải (nếu chưa có) và trả đường dẫn file cache. Sai sha256/kích thước → lỗi, không ghi gì.
pub async fn fetch_one(client: &reqwest::Client, raw_base: &str, local_only: bool, commit: &str, e: &FileEntry, dir: &Path) -> Result<PathBuf, HttpError> {
    // sha256 làm tên file: phải đúng 64 hex (không đi qua danh mục đã kiểm thì không tin)
    if e.sha256.len() != 64 || !e.sha256.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(HttpError::Bad("bad_sha256".into()));
    }
    let dest = cached_path(dir, e);
    if dest.is_file() {
        // chạm mtime để LRU coi là mới dùng
        let _ = std::fs::File::options().append(true).open(&dest).and_then(|f| f.set_modified(std::time::SystemTime::now()));
        return Ok(dest);
    }
    let url = file_url(raw_base, commit, &e.path);
    let bytes = match http::get(client, &url, local_only, None, (e.size as usize).min(MAX_FILE).saturating_add(1)).await? {
        Got::Body { bytes, .. } => bytes,
        Got::NotModified => return Err(HttpError::Bad("304".into())),
    };
    use sha2::{Digest, Sha256};
    let got: String = Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
    if bytes.len() as u64 != e.size || got != e.sha256.to_lowercase() {
        return Err(HttpError::Bad("sha_mismatch".into()));
    }
    std::fs::create_dir_all(dir).map_err(|er| HttpError::Bad(er.to_string()))?;
    let tmp = dir.join(format!(".{}.part", cache_name(e)));
    std::fs::write(&tmp, &bytes).and_then(|_| std::fs::rename(&tmp, &dest)).map_err(|er| HttpError::Bad(er.to_string()))?;
    Ok(dest)
}

/// Nhiều họ cùng lúc (tối đa `CONCURRENCY`). Trả kết quả theo thứ tự đầu vào.
pub async fn fetch_many(client: &reqwest::Client, raw_base: &str, local_only: bool, commit: &str, items: Vec<FileEntry>, dir: &Path) -> Vec<Result<PathBuf, HttpError>> {
    type Fetched = Result<PathBuf, HttpError>;
    let mut out: Vec<Option<Fetched>> = (0..items.len()).map(|_| None).collect();
    for (chunk_no, chunk) in items.chunks(CONCURRENCY).enumerate() {
        let futs = chunk.iter().map(|e| fetch_one(client, raw_base, local_only, commit, e, dir));
        // chạy đồng thời trong một chunk bằng cách thăm dò tuần tự các future trên cùng luồng
        let results = join_all(futs.collect()).await;
        for (i, r) in results.into_iter().enumerate() {
            out[chunk_no * CONCURRENCY + i] = Some(r);
        }
    }
    out.into_iter().map(|r| r.unwrap_or(Err(HttpError::Bad("missing".into())))).collect()
}

async fn join_all<F: std::future::Future>(futs: Vec<F>) -> Vec<F::Output> {
    use std::pin::Pin;
    use std::task::Poll;
    type Slot<F> = (Pin<Box<F>>, Option<<F as std::future::Future>::Output>);
    let mut slots: Vec<Slot<F>> = futs.into_iter().map(|f| (Box::pin(f), None)).collect();
    std::future::poll_fn(move |cx| {
        let mut pending = false;
        for (f, out) in slots.iter_mut() {
            if out.is_none() {
                match f.as_mut().poll(cx) {
                    Poll::Ready(v) => *out = Some(v),
                    Poll::Pending => pending = true,
                }
            }
        }
        if pending { Poll::Pending } else { Poll::Ready(slots.iter_mut().filter_map(|(_, o)| o.take()).collect()) }
    })
    .await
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
