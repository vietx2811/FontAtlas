//! Hãng chữ / người thiết kế (library v10): bảng dẫn xuất `face_makers`, dựng lại được từ cột của `faces`.
use fontatlas_core::makers::{MAKERS_VERSION, designers, foundry};
use rusqlite::{Connection, params};

use crate::error::StoreError;
use crate::ingest::FaceKey;
use crate::fold::vi_fold;
use crate::open::Store;

const BACKFILL_KEY: &str = "makers_backfill";
const BATCH: i64 = 2000;

/// Ghi lại dòng 'file' của một face. Dòng designer từ Google Fonts (`gf`) được giữ và thay cho designer trong file;
/// dòng 'vendor' bị thay khi file có hãng.
pub(crate) fn write(conn: &Connection, face_id: i64, manufacturer: Option<&str>, designer: Option<&str>) -> rusqlite::Result<()> {
    conn.prepare_cached("DELETE FROM face_makers WHERE face_id = ?1 AND source <> 'gf'")?.execute([face_id])?;
    let has_gf: bool = conn
        .prepare_cached("SELECT EXISTS (SELECT 1 FROM face_makers WHERE face_id = ?1 AND kind = 'designer')")?
        .query_row([face_id], |r| r.get(0))?;
    let mut ins = conn.prepare_cached(
        "INSERT OR IGNORE INTO face_makers(face_id, kind, key, name, source) VALUES (?1, ?2, ?3, ?4, 'file')",
    )?;
    if let Some(name) = manufacturer.and_then(foundry) {
        ins.execute(params![face_id, "foundry", vi_fold(&name), name])?;
    }
    if !has_gf {
        for name in designer.map(designers).unwrap_or_default() {
            ins.execute(params![face_id, "designer", vi_fold(&name), name])?;
        }
    }
    Ok(())
}

/// Dựng `face_makers` (và điền `vendor_id` từ bản phân tích đã lưu, không đọc file) cho mọi face, một lần cho mỗi `MAKERS_VERSION`.
pub(crate) fn backfill(conn: &Connection) -> Result<usize, StoreError> {
    let done: Option<i64> = conn.query_row("SELECT value FROM meta WHERE key = ?1", [BACKFILL_KEY], |r| r.get(0)).ok();
    if done == Some(i64::from(MAKERS_VERSION)) {
        return Ok(0);
    }
    let mut last = 0i64;
    let mut n = 0;
    loop {
        let rows: Vec<(i64, Option<String>, Option<String>)> = {
            let mut st = conn.prepare_cached(
                "SELECT face_id, manufacturer, designer FROM faces WHERE face_id > ?1 ORDER BY face_id LIMIT ?2",
            )?;
            st.query_map(params![last, BATCH], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<rusqlite::Result<_>>()?
        };
        let Some(&(max_id, _, _)) = rows.last() else { break };
        let tx = conn.unchecked_transaction()?;
        tx.execute(
            "UPDATE faces SET vendor_id = (
                 SELECT CASE WHEN json_valid(a.metadata_json) THEN json_extract(a.metadata_json, '$.vendor_id') END
                   FROM files fi JOIN analyses a ON a.hash = fi.hash
                  WHERE fi.file_id = faces.file_id AND a.face_index = faces.face_index AND a.source = 'local'
                  ORDER BY a.analyzed_at DESC, a.rowid DESC LIMIT 1)
             WHERE face_id > ?1 AND face_id <= ?2 AND vendor_id IS NULL",
            params![last, max_id],
        )?;
        for (id, manufacturer, designer) in &rows {
            write(&tx, *id, manufacturer.as_deref(), designer.as_deref())?;
            n += 1;
        }
        tx.commit()?;
        last = max_id;
    }
    refresh_vendor(conn)?;
    conn.execute("INSERT OR REPLACE INTO meta(key, value) VALUES (?1, ?2)", params![BACKFILL_KEY, MAKERS_VERSION])?;
    Ok(n)
}

/// Mã vendor dùng chung cho nhiều hãng hoặc mã rác: không bao giờ mượn tên qua chúng.
const SHARED_VENDORS: &[&str] = &["GOOG", "NONE", "UKWN", "ALTS", "PFED"];

fn borrowable(vendor: &str) -> bool {
    let v = vendor.trim();
    !v.is_empty() && !vendor.contains('\0') && !SHARED_VENDORS.iter().any(|s| s.eq_ignore_ascii_case(v))
}

/// Face không có hãng trong file: mượn tên của cùng `vendor_id` chỉ khi MỌI face có tên ở mã đó cùng một hãng và có từ 2 face.
/// Không đủ điều kiện thì để trống ("không rõ"), không hiện mã thô. Dựng lại toàn bộ dòng 'vendor'. Trả số dòng đã ghi.
fn refresh_vendor(conn: &Connection) -> Result<usize, StoreError> {
    let tx = conn.unchecked_transaction()?;
    tx.execute("DELETE FROM face_makers WHERE source = 'vendor'", [])?;
    let names: std::collections::HashMap<String, (String, String)> = tx
        .prepare(
            "SELECT f.vendor_id, min(m.key), min(m.name) FROM faces f JOIN face_makers m ON m.face_id = f.face_id
              WHERE m.kind = 'foundry' AND m.source = 'file' AND f.vendor_id IS NOT NULL
              GROUP BY f.vendor_id HAVING count(DISTINCT m.key) = 1 AND count(DISTINCT m.face_id) >= 2",
        )?
        .query_map([], |r| Ok((r.get(0)?, (r.get(1)?, r.get(2)?))))?
        .collect::<rusqlite::Result<_>>()?;
    let missing: Vec<(i64, String)> = tx
        .prepare(
            "SELECT face_id, vendor_id FROM faces f
              WHERE vendor_id IS NOT NULL
                AND NOT EXISTS (SELECT 1 FROM face_makers m WHERE m.face_id = f.face_id AND m.kind = 'foundry')",
        )?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    let mut n = 0;
    {
        let mut ins =
            tx.prepare("INSERT INTO face_makers(face_id, kind, key, name, source) VALUES (?1, 'foundry', ?2, ?3, 'vendor')")?;
        for (id, vendor) in &missing {
            if let Some((key, name)) = names.get(vendor).filter(|_| borrowable(vendor)) {
                ins.execute(params![id, key, name])?;
                n += 1;
            }
        }
    }
    tx.commit()?;
    Ok(n)
}

impl Store {
    /// Gọi sau mỗi lượt quét có đổi thư viện.
    pub fn refresh_vendor_makers(&mut self) -> Result<usize, StoreError> {
        refresh_vendor(&self.conn)
    }

    /// Thay toàn bộ designer nguồn Google Fonts: face trong `rows` dùng danh sách này, face không còn khớp trở lại
    /// designer trong file.
    /// (kind, key, name) của một face, designer theo tên.
    pub fn face_makers(&self, face_id: i64) -> Result<Vec<(String, String, String)>, StoreError> {
        let mut st = self.conn.prepare("SELECT kind, key, name FROM face_makers WHERE face_id=?1 ORDER BY kind, key")?;
        let v = st.query_map([face_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<rusqlite::Result<_>>()?;
        Ok(v)
    }

    pub fn set_gf_designers(&mut self, rows: &[(FaceKey, Vec<String>)]) -> Result<(), StoreError> {
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let old: Vec<(i64, Option<String>, Option<String>)> = tx
            .prepare(
                "SELECT face_id, manufacturer, designer FROM faces
                  WHERE face_id IN (SELECT face_id FROM face_makers WHERE source = 'gf')",
            )?
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<rusqlite::Result<_>>()?;
        tx.execute("DELETE FROM face_makers WHERE source = 'gf'", [])?;
        for (id, manufacturer, designer) in &old {
            write(&tx, *id, manufacturer.as_deref(), designer.as_deref())?;
        }
        {
            let mut face = tx.prepare(
                "SELECT f.face_id FROM faces f JOIN files fi ON fi.file_id = f.file_id WHERE fi.hash = ?1 AND f.face_index = ?2",
            )?;
            let mut del = tx.prepare("DELETE FROM face_makers WHERE face_id = ?1 AND kind = 'designer'")?;
            let mut ins = tx.prepare(
                "INSERT OR IGNORE INTO face_makers(face_id, kind, key, name, source) VALUES (?1, 'designer', ?2, ?3, 'gf')",
            )?;
            for (key, names) in rows {
                let ids: Vec<i64> =
                    face.query_map(params![&key.hash[..], key.face_index], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?;
                for id in ids {
                    del.execute([id])?;
                    for name in names.iter().flat_map(|n| designers(n)) {
                        ins.execute(params![id, vi_fold(&name), name])?;
                    }
                }
            }
        }
        tx.commit()?;
        refresh_vendor(&self.conn)?;
        Ok(())
    }
}
