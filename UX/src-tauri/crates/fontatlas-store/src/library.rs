//! Library M1: nguồn Thư viện (`SourceKind::Library`), vị trí bản chép trong Thư viện và `files.font_revision`.
//! Thư viện không quét thư mục: file vào bằng `register_library_copy` sau khi chép + kiểm hash, hoặc `import_files`.
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use rusqlite::{OptionalExtension, params};

use crate::error::StoreError;
use crate::open::{Store, now_ms};
use crate::user::{Source, SourceKind};

impl Store {
    /// Nguồn Thư viện (nếu đã tạo). Luôn tối đa một; nếu dữ liệu cũ có nhiều, lấy nguồn có id nhỏ nhất.
    pub fn library_source(&self) -> Result<Option<Source>, StoreError> {
        Ok(self.sources()?.into_iter().find(|s| s.kind == SourceKind::Library))
    }

    /// Tạo nguồn Thư viện tại `root` (đã có thì giữ nguyên, kể cả khác đường dẫn: đổi chỗ dùng `set_library_root`).
    pub fn ensure_library_source(&mut self, name: &str, root: &Path) -> Result<Source, StoreError> {
        if let Some(s) = self.library_source()? {
            return Ok(s);
        }
        let id = self.add_source(SourceKind::Library, name, Some(root))?;
        self.source(id)
    }

    /// Đổi đường dẫn gốc của nguồn Thư viện tại chỗ (id giữ nguyên). KHÔNG đụng `file_locations`: người gọi chịu đăng ký lại vị trí.
    pub fn set_library_root(&mut self, root: &Path) -> Result<(), StoreError> {
        let s = self.library_source()?.ok_or_else(|| StoreError::NotFound("nguồn Thư viện".into()))?;
        self.conn.execute("UPDATE u.sources SET path=?2 WHERE source_id=?1", params![s.id, root.to_string_lossy()])?;
        Ok(())
    }

    /// Bản chép của file (theo hash) nằm trong Thư viện và chưa missing; nhiều bản thì bản thấy gần nhất.
    pub fn library_location(&self, hash: &[u8; 32]) -> Result<Option<PathBuf>, StoreError> {
        let p: Option<String> = self
            .conn
            .query_row(
                "SELECT l.path FROM main.file_locations l JOIN main.files f ON f.file_id = l.file_id
                  JOIN u.sources s ON s.source_id = l.source_id AND s.kind = 'library'
                  WHERE f.hash = ?1 AND l.missing = 0 ORDER BY l.last_seen_at DESC, l.path LIMIT 1",
                [&hash[..]],
                |r| r.get(0),
            )
            .optional()?;
        Ok(p.map(PathBuf::from))
    }

    /// Ghi nhận bản chép đã kiểm hash của file `hash` tại `path` (trong Thư viện) — không băm, không phân tích lại.
    /// Idempotent. `hash` phải đã có trong `files`; `path` phải là file thường; trùng đường dẫn với file KHÁC → `Conflict`.
    pub fn register_library_copy(&mut self, hash: &[u8; 32], path: &Path) -> Result<(), StoreError> {
        let lib = self.library_source()?.ok_or_else(|| StoreError::NotFound("nguồn Thư viện".into()))?;
        let file_id: i64 = self
            .conn
            .query_row("SELECT file_id FROM main.files WHERE hash=?1", [&hash[..]], |r| r.get(0))
            .optional()?
            .ok_or_else(|| StoreError::NotFound("file chưa có trong thư viện dữ liệu".into()))?;
        let md = std::fs::metadata(path)?;
        if !md.is_file() {
            return Err(StoreError::Invalid("không phải file".into()));
        }
        let ns = |t: std::io::Result<std::time::SystemTime>| t.ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_nanos() as i64);
        let p = path.to_string_lossy();
        let now = now_ms();
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let existing: Option<(i64, i64)> =
            tx.query_row("SELECT file_id, source_id FROM main.file_locations WHERE path=?1", [p.as_ref()], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
        match existing {
            Some((fid, _)) if fid != file_id => return Err(StoreError::Conflict(format!("đường dẫn đã thuộc file khác: {p}"))),
            Some((_, sid)) => {
                tx.execute(
                    "UPDATE main.file_locations SET source_id=?2, size=?3, mtime_ns=?4, last_seen_at=?5, missing=0, cloud_only=0 WHERE path=?1",
                    params![p.as_ref(), lib.id, md.len() as i64, ns(md.modified()).unwrap_or(0), now],
                )?;
                let _ = sid;
            }
            None => {
                tx.execute(
                    "INSERT INTO main.file_locations(file_id, source_id, path, size, mtime_ns, last_seen_at, missing, scan_gen, cloud_only, created_ns, created_src)
                     VALUES (?1,?2,?3,?4,?5,?6,0,0,0,?7,'disk')",
                    params![file_id, lib.id, p.as_ref(), md.len() as i64, ns(md.modified()).unwrap_or(0), now, ns(md.created())],
                )?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    /// `head.fontRevision` đã lưu của file (None = chưa đọc hoặc font không có).
    pub fn font_revision(&self, hash: &[u8; 32]) -> Result<Option<f64>, StoreError> {
        Ok(self.conn.query_row("SELECT font_revision FROM main.files WHERE hash=?1", [&hash[..]], |r| r.get::<_, Option<f64>>(0)).optional()?.flatten())
    }

    pub fn set_font_revision(&mut self, hash: &[u8; 32], revision: f64) -> Result<(), StoreError> {
        self.conn.execute("UPDATE main.files SET font_revision=?2 WHERE hash=?1", params![&hash[..], revision])?;
        Ok(())
    }
}
