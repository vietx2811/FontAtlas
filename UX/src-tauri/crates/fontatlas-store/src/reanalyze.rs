//! Phân tích lại theo FILE (không quét thư mục): chọn đích và ghi đè kết quả. Không đụng `file_locations`.
//! Cần cho nguồn không bao giờ được quét (Thư viện, font lẻ) khi đổi `ANALYZER_VERSION`, và cho "Phân tích lại".

use std::collections::HashSet;
use std::path::PathBuf;

use fontatlas_core::{ANALYZER_VERSION, FileReport};
use rusqlite::{OptionalExtension, params};

use crate::ingest::{FaceKey, hash_from_blob, hex_of, parse_hash, set_state, write_report};
use crate::open::now_ms;
use crate::{Store, StoreError};

/// Một file cần đọc lại. `paths` = vị trí còn trên máy; rỗng thì `blocked` (chỉ còn vị trí không được mở) hoặc
/// `cloud_only` (chưa tải về) nói vì sao, cả hai sai = mất file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReanalyzeTarget {
    pub hash: [u8; 32],
    pub paths: Vec<PathBuf>,
    pub cloud_only: bool,
    pub blocked: bool,
}

impl Store {
    fn target_of(&self, hash: [u8; 32], untouchable: &[i64]) -> Result<ReanalyzeTarget, StoreError> {
        let mut st = self.conn.prepare_cached(
            "SELECT l.path, l.source_id, l.cloud_only FROM files fi JOIN file_locations l USING(file_id)
             WHERE fi.hash = ?1 AND l.missing = 0 ORDER BY l.location_id",
        )?;
        let mut t = ReanalyzeTarget { hash, paths: Vec::new(), cloud_only: false, blocked: false };
        let mut rows = st.query([&hash[..]])?;
        while let Some(r) = rows.next()? {
            if untouchable.contains(&r.get::<_, i64>(1)?) {
                t.blocked = true;
                continue;
            }
            if r.get::<_, bool>(2)? {
                t.cloud_only = true;
            } else {
                t.paths.push(PathBuf::from(r.get::<_, String>(0)?));
            }
        }
        Ok(t)
    }

    /// Đích của các face được chọn: mỗi file một mục; khoá không còn trong thư viện bị bỏ.
    /// `untouchable`: nguồn không được mở file (Adobe Fonts).
    pub fn reanalyze_targets(&self, keys: &[FaceKey], untouchable: &[i64]) -> Result<Vec<ReanalyzeTarget>, StoreError> {
        let mut seen = HashSet::new();
        let mut known = self.conn.prepare_cached("SELECT 1 FROM files WHERE hash = ?1")?;
        let mut out = Vec::new();
        for k in keys {
            if seen.insert(k.hash) && known.exists([&k.hash[..]])? {
                out.push(self.target_of(k.hash, untouchable)?);
            }
        }
        Ok(out)
    }

    /// File chưa phân tích theo phiên bản hiện tại mà KHÔNG lượt quét nào sẽ đọc: không có vị trí sống trong `scanned`
    /// (các nguồn thư mục đang bật), còn ít nhất một vị trí đọc được ngoài `untouchable`.
    pub fn stale_targets(&self, scanned: &[i64], untouchable: &[i64]) -> Result<Vec<ReanalyzeTarget>, StoreError> {
        let rows: Vec<(Vec<u8>, String)> = {
            let mut st = self.conn.prepare(
                "SELECT fi.hash, (SELECT group_concat(l.source_id) FROM file_locations l WHERE l.file_id = fi.file_id AND l.missing = 0)
                 FROM files fi
                 WHERE NOT EXISTS (SELECT 1 FROM pipeline_state p WHERE p.hash = fi.hash AND p.face_index = -1 AND p.stage = 'load'
                                    AND p.status IN ('done','failed') AND p.version = ?1)
                 ORDER BY fi.file_id",
            )?;
            st.query_map([ANALYZER_VERSION], |r| Ok((r.get(0)?, r.get::<_, Option<String>>(1)?.unwrap_or_default())))?
                .collect::<rusqlite::Result<_>>()?
        };
        let mut out = Vec::new();
        for (h, sources) in rows {
            if sources.split(',').filter_map(|s| s.parse::<i64>().ok()).any(|s| scanned.contains(&s)) {
                continue;
            }
            let t = self.target_of(hash_from_blob(h)?, untouchable)?;
            if !t.paths.is_empty() {
                out.push(t);
            }
        }
        Ok(out)
    }

    /// Ghi đè kết quả phân tích của một file đã có. `Err((mã, chi tiết))` giữ dữ liệu cũ và đánh dấu lỗi như lượt quét
    /// (lỗi `io` là tạm thời → `pending`). Trả số face đã ghi.
    pub fn rewrite_analysis(&mut self, hash: &[u8; 32], result: Result<&FileReport, (&str, &str)>) -> Result<usize, StoreError> {
        let now = now_ms();
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let file_id: i64 = tx
            .query_row("SELECT file_id FROM files WHERE hash = ?1", [&hash[..]], |r| r.get(0))
            .optional()?
            .ok_or_else(|| StoreError::NotFound(format!("file {}", hex_of(hash))))?;
        let n = match result {
            Ok(r) => {
                if parse_hash(&r.hash_hex)? != *hash {
                    return Err(StoreError::BadHash(format!("report {} ≠ {}", r.hash_hex, hex_of(hash))));
                }
                write_report(&tx, file_id, hash, r, now)?
            }
            Err((code, detail)) => {
                let status = if code == "io" { "pending" } else { "failed" };
                set_state(&tx, hash, -1, "load", status, ANALYZER_VERSION, Some((code, detail)), now)?;
                0
            }
        };
        tx.commit()?;
        Ok(n)
    }

    /// Dữ liệu mà chỉ mục tìm kiếm đọc từ bản phân tích mới nhất của một file: (face_index, metadata, vietnamese, anatomy).
    /// So trước/sau khi phân tích lại để biết có cần dựng lại chỉ mục hay không.
    pub fn analysis_fingerprint(&self, hash: &[u8; 32]) -> Result<Vec<(u32, String, String, String)>, StoreError> {
        let mut st = self.conn.prepare_cached(
            "SELECT a.face_index, a.metadata_json, a.vietnamese_json, a.anatomy_json FROM analyses a
             WHERE a.hash = ?1 AND a.source = 'local'
               AND a.rowid = (SELECT a2.rowid FROM analyses a2 WHERE a2.hash = a.hash AND a2.face_index = a.face_index AND a2.source = 'local'
                              ORDER BY a2.analyzed_at DESC, a2.rowid DESC LIMIT 1)
             ORDER BY a.face_index",
        )?;
        let rows = st.query_map([&hash[..]], |r| Ok((r.get::<_, i64>(0)? as u32, r.get(1)?, r.get(2)?, r.get(3)?)))?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    /// Bỏ dấu "đã đo" của đặc trưng giải phẫu và độ phủ ngôn ngữ: luồng nền sẽ đo lại các file này.
    pub fn forget_derived(&self, hashes: &[[u8; 32]]) -> Result<(), StoreError> {
        let tx = self.conn.unchecked_transaction()?;
        for h in hashes {
            tx.execute("DELETE FROM face_traits WHERE hash = ?1", params![&h[..]])?;
            tx.execute("DELETE FROM face_lang_state WHERE hash = ?1", params![&h[..]])?;
        }
        tx.commit()?;
        Ok(())
    }
}
