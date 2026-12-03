//! Library M1: nguồn Thư viện (`SourceKind::Library`), vị trí bản chép trong Thư viện và `files.font_revision`.
//! Thư viện không quét thư mục: file vào bằng `register_library_copy` sau khi chép + kiểm hash, hoặc `import_files`.
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use rusqlite::{OptionalExtension, params};

use crate::error::StoreError;
use crate::open::{Store, now_ms};
use crate::user::{Source, SourceKind};
use serde::Serialize;

/// Khoá cài đặt gốc Library (đường dẫn tuyệt đối; trống = mặc định).
pub const SETTING_LIBRARY_ROOT: &str = "library_root";

/// Số lần thử tối đa của một mục trong hàng đợi trước khi thành `failed`.
pub const QUEUE_MAX_TRIES: i64 = 3;

/// Mục đã nhận từ hàng đợi để chép.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QueueItem {
    pub hash: [u8; 32],
    pub src_path: PathBuf,
    pub family: String,
    pub bytes: u64,
    pub origin: String,
}

/// Một nhóm việc trong hàng đợi (một dòng trong khay Tác vụ).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OriginStat {
    pub origin: String,
    pub label: String,
    /// `pending` + `copying`.
    pub remaining: u32,
    pub failed: u32,
    pub bytes_remaining: u64,
}

/// Kế hoạch đồng bộ một nguồn vào Thư viện (theo hash, không đọc đĩa).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SyncPlan {
    pub hashes: Vec<[u8; 32]>,
    pub to_copy: u32,
    pub already: u32,
    pub bytes: u64,
}

/// Trạng thái bản Thư viện của một font.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LibState {
    In,
    Copying,
    None,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueStats {
    pub pending: u32,
    pub copying: u32,
    pub failed: u32,
    pub bytes_pending: u64,
}

/// Kết quả xếp hàng: `needs_confirm_bytes` có giá trị = vượt trần, CHƯA xếp gì.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct EnqueueReport {
    pub queued: u32,
    pub already: u32,
    /// Không có bản chép được (chỉ còn bản cloud chưa tải, mất, hoặc của Adobe CC).
    pub unavailable: u32,
    pub bytes: u64,
    pub needs_confirm_bytes: Option<u64>,
}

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
            // vị trí đã thuộc nguồn KHÁC (vd thư mục theo dõi): không cướp sang Library
            Some((_, sid)) if sid != lib.id => return Err(StoreError::Conflict(format!("đường dẫn đã thuộc nguồn khác: {p}"))),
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

    /// Trong `hashes`, những file không còn bản nào trên máy (chỉ trên cloud) kèm cỡ.
    pub fn library_cloud_only(&self, hashes: &[[u8; 32]]) -> Result<Vec<([u8; 32], u64)>, StoreError> {
        let mut st = self.conn.prepare(
            "SELECT size FROM main.files fi WHERE fi.hash = ?1
               AND EXISTS (SELECT 1 FROM main.file_locations l WHERE l.file_id = fi.file_id AND l.missing = 0)
               AND NOT EXISTS (SELECT 1 FROM main.file_locations l WHERE l.file_id = fi.file_id AND l.missing = 0 AND l.cloud_only = 0)",
        )?;
        let mut out = Vec::new();
        for h in hashes {
            if let Some(size) = st.query_row([&h[..]], |r| r.get::<_, i64>(0)).optional()? {
                out.push((*h, size.max(0) as u64));
            }
        }
        Ok(out)
    }

    /// Trả mục đang chép về `pending` mà không tính một lần thử (chưa hề thử tải).
    pub fn library_queue_release(&mut self, hash: &[u8; 32]) -> Result<(), StoreError> {
        self.conn.execute("UPDATE u.library_queue SET state='pending' WHERE hash=?1 AND state='copying'", [&hash[..]])?;
        Ok(())
    }

    /// Đường dẫn của nguồn đang chỉ còn trên cloud.
    pub fn cloud_only_paths(&self, source_id: i64) -> Result<Vec<String>, StoreError> {
        let mut st = self.conn.prepare("SELECT path FROM main.file_locations WHERE source_id=?1 AND missing=0 AND cloud_only=1")?;
        Ok(st.query_map([source_id], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?)
    }

    /// Xếp các font (theo hash) vào hàng đợi sao chép vào Thư viện. Bỏ qua hash đã có bản Thư viện (`already`); không có nguồn đọc được
    /// (cloud chưa tải, mất, Adobe CC) → `unavailable`. Hash đã nằm trong hàng đợi: `failed` được đặt lại `pending` (thử lại có chủ ý), còn lại giữ.
    /// Tổng dung lượng mới > `confirm_over` → không xếp gì, trả `needs_confirm_bytes`. Idempotent.
    pub fn library_enqueue(&mut self, hashes: &[[u8; 32]], origin: &str, label: &str, confirm_over: Option<u64>) -> Result<EnqueueReport, StoreError> {
        let mut rep = EnqueueReport::default();
        let mut plan: Vec<([u8; 32], String, String, u64)> = Vec::new();
        for h in hashes {
            if self.library_location(h)?.is_some() {
                rep.already += 1;
                continue;
            }
            let Some(t) = self.file_target(h)? else {
                rep.unavailable += 1;
                continue;
            };
            let (size, has_faces): (i64, bool) = self.conn.query_row(
                "SELECT size, EXISTS (SELECT 1 FROM main.faces f WHERE f.file_id = main.files.file_id) FROM main.files WHERE hash=?1",
                [&h[..]],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?;
            // file không nạp được (hỏng, không phải font): không bao giờ chép vào Library
            if !has_faces {
                rep.unavailable += 1;
                continue;
            }
            let cloud_only = |p: &Path| -> bool {
                self.conn.query_row("SELECT cloud_only FROM main.file_locations WHERE path=?1", [p.to_string_lossy()], |r| r.get::<_, i64>(0)).unwrap_or(1) != 0
            };
            // Đồng bộ thư mục (`sync:`) nhận cả bản còn trên cloud — bộ chép tải về trước; ghim/yêu thích thì không tự tải.
            let allow_cloud = origin.starts_with("sync:");
            let usable = |l: &&crate::activation::FileLocation| !l.missing && !l.in_library && !crate::rescan::is_adobe_cc_path(&l.path);
            let local = t.locations.iter().filter(usable).find(|l| !cloud_only(&l.path));
            let Some(src) = local.or_else(|| t.locations.iter().filter(usable).find(|_| allow_cloud)) else {
                rep.unavailable += 1;
                continue;
            };
            let family: String = self
                .conn
                .query_row("SELECT family_name FROM main.faces f JOIN main.files fi ON fi.file_id=f.file_id WHERE fi.hash=?1 ORDER BY f.face_index LIMIT 1", [&h[..]], |r| r.get(0))
                .optional()?
                .unwrap_or_default();
            plan.push((*h, src.path.to_string_lossy().into_owned(), family, size.max(0) as u64));
        }
        let new_bytes: u64 = plan.iter().map(|p| p.3).sum();
        if let Some(limit) = confirm_over
            && new_bytes > limit
        {
            rep.needs_confirm_bytes = Some(new_bytes);
            return Ok(rep);
        }
        let now = now_ms();
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        for (h, src, family, bytes) in plan {
            let n = tx.execute(
                "INSERT INTO u.library_queue(hash,src_path,family,bytes,state,tries,created_at,origin,label) VALUES (?1,?2,?3,?4,'pending',0,?5,?6,?7)
                 ON CONFLICT(hash) DO UPDATE SET state='pending', tries=0, error=NULL, src_path=excluded.src_path WHERE state='failed'",
                params![&h[..], src, family, bytes as i64, now, origin, label],
            )?;
            if n > 0 {
                rep.queued += 1;
                rep.bytes += bytes;
            } else {
                rep.already += 1;
            }
        }
        tx.commit()?;
        Ok(rep)
    }

    /// Nhận tối đa `n` mục `pending` (cũ nhất trước) và đặt `copying`.
    pub fn library_queue_take(&mut self, n: usize) -> Result<Vec<QueueItem>, StoreError> {
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let items: Vec<QueueItem> = {
            let mut st = tx.prepare("SELECT hash, src_path, family, bytes, origin FROM u.library_queue WHERE state='pending' ORDER BY created_at, hash LIMIT ?1")?;
            let rows = st.query_map([n as i64], |r| Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)?, r.get::<_, String>(4)?)))?;
            let mut v = Vec::new();
            for row in rows {
                let (h, p, f, b, o) = row?;
                let hash: [u8; 32] = h.try_into().map_err(|_| StoreError::BadHash("hàng đợi".into()))?;
                v.push(QueueItem { hash, src_path: PathBuf::from(p), family: f, bytes: b.max(0) as u64, origin: o });
            }
            v
        };
        for it in &items {
            tx.execute("UPDATE u.library_queue SET state='copying' WHERE hash=?1", [&it.hash[..]])?;
        }
        tx.commit()?;
        Ok(items)
    }

    /// Chép xong: bỏ khỏi hàng đợi.
    /// Có `forget_path` (file vừa thả, đăng ký tạm ở nguồn `loose`) thì bỏ vị trí đó: font nay chỉ còn bản Thư viện (file gốc không đụng).
    pub fn library_queue_done(&mut self, hash: &[u8; 32]) -> Result<(), StoreError> {
        let forget: Option<String> = self.conn.query_row("SELECT forget_path FROM u.library_queue WHERE hash=?1", [&hash[..]], |r| r.get(0)).optional()?.flatten();
        if let Some(p) = forget
            && self.library_location(hash)?.is_some()
        {
            self.conn.execute(
                "DELETE FROM main.file_locations WHERE path=?1 AND source_id IN (SELECT source_id FROM u.sources WHERE kind='loose')",
                [p],
            )?;
        }
        self.conn.execute("DELETE FROM u.library_queue WHERE hash=?1", [&hash[..]])?;
        Ok(())
    }

    /// Đặt đường dẫn đăng ký tạm cần bỏ khi chép xong (xem `library_queue_done`).
    pub fn library_queue_set_forget(&mut self, hash: &[u8; 32], path: &Path) -> Result<(), StoreError> {
        self.conn.execute("UPDATE u.library_queue SET forget_path=?2 WHERE hash=?1", params![&hash[..], path.to_string_lossy()])?;
        Ok(())
    }

    /// Mỗi nhóm việc còn trong hàng đợi (cho khay Tác vụ).
    pub fn library_queue_origins(&self) -> Result<Vec<OriginStat>, StoreError> {
        let mut st = self.conn.prepare(
            "SELECT origin, max(label), coalesce(sum(state IN ('pending','copying')),0), coalesce(sum(state='failed'),0),
                    coalesce(sum(CASE WHEN state IN ('pending','copying') THEN bytes END),0) FROM u.library_queue GROUP BY origin ORDER BY min(created_at)",
        )?;
        let rows = st.query_map([], |r| {
            Ok(OriginStat { origin: r.get(0)?, label: r.get(1)?, remaining: r.get(2)?, failed: r.get(3)?, bytes_remaining: r.get::<_, i64>(4)?.max(0) as u64 })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Huỷ một nhóm việc: bỏ các mục chưa chép (`pending`/`failed`); mục đang chép xong rồi thôi. Trả số mục bỏ.
    pub fn library_queue_cancel_origin(&mut self, origin: &str) -> Result<usize, StoreError> {
        Ok(self.conn.execute("DELETE FROM u.library_queue WHERE origin=?1 AND state IN ('pending','failed')", [origin])?)
    }

    /// Mọi hash (không missing) của một nguồn mà chưa có bản Thư viện, kèm tổng dung lượng; `already` = hash đã có bản Thư viện.
    pub fn library_sync_plan(&self, source_id: i64) -> Result<SyncPlan, StoreError> {
        let mut st = self.conn.prepare(
            "SELECT fi.hash, fi.size,
                    EXISTS (SELECT 1 FROM main.file_locations l2 JOIN u.sources s ON s.source_id=l2.source_id AND s.kind='library'
                             WHERE l2.file_id=fi.file_id AND l2.missing=0)
               FROM main.files fi WHERE fi.file_id IN (SELECT file_id FROM main.file_locations WHERE source_id=?1 AND missing=0)
              ORDER BY fi.file_id",
        )?;
        let rows = st.query_map([source_id], |r| Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)? != 0)))?;
        let mut plan = SyncPlan::default();
        for row in rows {
            let (h, size, inlib) = row?;
            if inlib {
                plan.already += 1;
            } else if let Ok(h) = <[u8; 32]>::try_from(h) {
                plan.hashes.push(h);
                plan.to_copy += 1;
                plan.bytes += size.max(0) as u64;
            }
        }
        Ok(plan)
    }

    /// (số file, tổng byte) đang có trong Thư viện (không missing).
    pub fn library_totals(&self) -> Result<(u64, u64), StoreError> {
        Ok(self.conn.query_row(
            "SELECT count(*), coalesce(sum(fi.size),0) FROM main.files fi WHERE EXISTS
               (SELECT 1 FROM main.file_locations l JOIN u.sources s ON s.source_id=l.source_id AND s.kind='library' WHERE l.file_id=fi.file_id AND l.missing=0)",
            [],
            |r| Ok((r.get::<_, i64>(0)?.max(0) as u64, r.get::<_, i64>(1)?.max(0) as u64)),
        )?)
    }

    /// Số font của nguồn chưa có bản Thư viện.
    pub fn library_not_in_library(&self, source_id: i64) -> Result<u32, StoreError> {
        Ok(self.conn.query_row(
            "SELECT count(*) FROM main.files fi WHERE fi.file_id IN (SELECT file_id FROM main.file_locations WHERE source_id=?1 AND missing=0)
               AND NOT EXISTS (SELECT 1 FROM main.file_locations l2 JOIN u.sources s ON s.source_id=l2.source_id AND s.kind='library'
                                WHERE l2.file_id=fi.file_id AND l2.missing=0)",
            [source_id],
            |r| r.get(0),
        )?)
    }

    /// Biến một nguồn thư mục thành nguồn Library tại chỗ (vị trí file giữ nguyên, nên các font ở đó lập tức là "trong Library").
    /// Lỗi `Conflict` nếu đã có nguồn Library khác.
    pub fn convert_source_to_library(&mut self, source_id: i64, name: &str) -> Result<(), StoreError> {
        if let Some(l) = self.library_source()?
            && l.id != source_id
        {
            return Err(StoreError::Conflict("đã có nguồn Library".into()));
        }
        self.conn.execute("UPDATE u.sources SET kind='library', name=?2 WHERE source_id=?1", params![source_id, name])?;
        Ok(())
    }

    /// Số vị trí (kể cả missing) của một nguồn.
    pub fn source_location_count(&self, source_id: i64) -> Result<u64, StoreError> {
        Ok(self.conn.query_row("SELECT count(*) FROM main.file_locations WHERE source_id=?1", [source_id], |r| r.get::<_, i64>(0))?.max(0) as u64)
    }

    /// Trạng thái Thư viện từng hash: `In` (có bản chưa missing) > `Copying` (đang trong hàng đợi) > `None`.
    pub fn library_states(&self, hashes: &[[u8; 32]]) -> Result<Vec<LibState>, StoreError> {
        let mut inl = self.conn.prepare_cached(
            "SELECT 1 FROM main.file_locations l JOIN main.files f ON f.file_id=l.file_id JOIN u.sources s ON s.source_id=l.source_id AND s.kind='library'
              WHERE f.hash=?1 AND l.missing=0 LIMIT 1",
        )?;
        let mut q = self.conn.prepare_cached("SELECT 1 FROM u.library_queue WHERE hash=?1 AND state IN ('pending','copying')")?;
        let mut out = Vec::with_capacity(hashes.len());
        for h in hashes {
            out.push(if inl.exists([&h[..]])? {
                LibState::In
            } else if q.exists([&h[..]])? {
                LibState::Copying
            } else {
                LibState::None
            });
        }
        Ok(out)
    }

    /// Bỏ bản ghi vị trí của các đường dẫn (mọi nguồn; file trên đĩa không đụng): dùng khi file tại đường dẫn đó vừa đổi nội dung và sắp
    /// được lập chỉ mục lại. Trả số bản ghi bỏ.
    pub fn forget_locations(&mut self, paths: &[PathBuf]) -> Result<usize, StoreError> {
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let mut n = 0;
        for p in paths {
            n += tx.execute("DELETE FROM main.file_locations WHERE path=?1", [p.to_string_lossy()])?;
        }
        tx.commit()?;
        Ok(n)
    }

    /// Bỏ bản ghi vị trí của `path` nếu thuộc nguồn `loose` (file trên đĩa không đụng).
    pub fn forget_loose_location(&mut self, path: &Path) -> Result<usize, StoreError> {
        Ok(self.conn.execute(
            "DELETE FROM main.file_locations WHERE path=?1 AND source_id IN (SELECT source_id FROM u.sources WHERE kind='loose')",
            [path.to_string_lossy()],
        )?)
    }

    /// File (theo hash) có ít nhất một face nạp được.
    pub fn file_has_faces(&self, hash: &[u8; 32]) -> Result<bool, StoreError> {
        Ok(self.conn.query_row(
            "SELECT EXISTS (SELECT 1 FROM main.faces f JOIN main.files fi ON fi.file_id=f.file_id WHERE fi.hash=?1)",
            [&hash[..]],
            |r| r.get(0),
        )?)
    }

    /// Hash của file đã đăng ký tại đường dẫn này (mọi nguồn).
    pub fn hash_at_path(&self, path: &Path) -> Result<Option<[u8; 32]>, StoreError> {
        let h: Option<Vec<u8>> = self
            .conn
            .query_row("SELECT f.hash FROM main.file_locations l JOIN main.files f ON f.file_id=l.file_id WHERE l.path=?1", [path.to_string_lossy()], |r| r.get(0))
            .optional()?;
        Ok(h.and_then(|h| <[u8; 32]>::try_from(h).ok()))
    }

    /// Đổi tiền tố đường dẫn của mọi vị trí thuộc nguồn Thư viện từ `old` sang `new` (sau khi đã chuyển thư mục) và cập nhật gốc nguồn.
    /// Trả số vị trí đổi. Hash/phân tích giữ nguyên (không quét lại).
    pub fn relocate_library(&mut self, old: &Path, new: &Path) -> Result<usize, StoreError> {
        let lib = self.library_source()?.ok_or_else(|| StoreError::NotFound("nguồn Thư viện".into()))?;
        let (o, n) = (old.to_string_lossy().into_owned(), new.to_string_lossy().into_owned());
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let changed = tx.execute(
            "UPDATE main.file_locations SET path = ?2 || substr(path, length(?1) + 1) WHERE source_id=?3 AND substr(path, 1, length(?1) + 1) = ?1 || '/'",
            params![o, n, lib.id],
        )?;
        tx.execute("UPDATE u.sources SET path=?2 WHERE source_id=?1", params![lib.id, n])?;
        // gốc Library trong cài đặt đổi CÙNG giao dịch: chỉ mục và cài đặt không bao giờ lệch nhau
        tx.execute("INSERT OR REPLACE INTO u.settings(key,value) VALUES (?1,?2)", params![SETTING_LIBRARY_ROOT, n])?;
        tx.commit()?;
        Ok(changed)
    }

    /// Chép lỗi: `retry` và còn lượt → `pending` (tăng `tries`), ngược lại `failed` kèm mã lỗi.
    pub fn library_queue_fail(&mut self, hash: &[u8; 32], error: &str, retry: bool) -> Result<(), StoreError> {
        self.conn.execute(
            "UPDATE u.library_queue SET tries=tries+1, error=?2, state=CASE WHEN ?3 AND tries+1 < ?4 THEN 'pending' ELSE 'failed' END WHERE hash=?1",
            params![&hash[..], error, retry, QUEUE_MAX_TRIES],
        )?;
        Ok(())
    }

    /// Trả `copying` còn sót (app tắt giữa chừng) về `pending`. Trả số mục.
    pub fn library_queue_reset_copying(&mut self) -> Result<usize, StoreError> {
        Ok(self.conn.execute("UPDATE u.library_queue SET state='pending' WHERE state='copying'", [])?)
    }

    pub fn library_queue_stats(&self) -> Result<QueueStats, StoreError> {
        Ok(self.conn.query_row(
            "SELECT coalesce(sum(state='pending'),0), coalesce(sum(state='copying'),0), coalesce(sum(state='failed'),0),
                    coalesce(sum(CASE WHEN state IN ('pending','copying') THEN bytes END),0) FROM u.library_queue",
            [],
            |r| Ok(QueueStats { pending: r.get(0)?, copying: r.get(1)?, failed: r.get(2)?, bytes_pending: r.get::<_, i64>(3)?.max(0) as u64 }),
        )?)
    }

    /// Trạng thái mục theo hash: `Some("pending"|"copying"|"failed")` nếu đang trong hàng đợi.
    pub fn library_queue_state(&self, hash: &[u8; 32]) -> Result<Option<String>, StoreError> {
        Ok(self.conn.query_row("SELECT state FROM u.library_queue WHERE hash=?1", [&hash[..]], |r| r.get(0)).optional()?)
    }
}
