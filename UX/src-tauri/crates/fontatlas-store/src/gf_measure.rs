//! Kho số đo của font Google CHƯA tải ("đo trước"): file riêng `gf-measure.db`, không phải thư viện, không vào Index hay đếm font.
//! Khoá theo sha256 của file trong danh mục; đổi `analyzer_version` thì chỉ phần cũ được đo lại.
use std::collections::HashSet;
use std::path::Path;

use rusqlite::{Connection, params};

use crate::error::StoreError;

pub struct GfMeasureDb {
    conn: Connection,
}

/// Một face đã đo (ba khối JSON như bảng `analyses`).
pub struct GfMeasuredFace {
    pub face_index: u32,
    pub metadata_json: String,
    pub vietnamese_json: String,
    pub anatomy_json: String,
}

impl GfMeasureDb {
    pub fn open(path: &Path) -> Result<GfMeasureDb, StoreError> {
        let conn = Connection::open(path)?;
        conn.busy_timeout(std::time::Duration::from_secs(5))?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS gf_measure (
               sha256           TEXT NOT NULL,
               face_index       INTEGER NOT NULL,   -- -1: file không đo được
               family           TEXT NOT NULL,
               analyzer_version TEXT NOT NULL,
               metadata_json    TEXT NOT NULL DEFAULT '',
               vietnamese_json  TEXT NOT NULL DEFAULT '',
               anatomy_json     TEXT NOT NULL DEFAULT '',
               measured_at      INTEGER NOT NULL DEFAULT (strftime('%s','now')),
               PRIMARY KEY (sha256, face_index)
             ) WITHOUT ROWID",
        )?;
        Ok(GfMeasureDb { conn })
    }

    /// sha256 đã đo (hoặc đã biết là không đo được) bằng đúng phiên bản này.
    pub fn done(&self, analyzer_version: &str) -> Result<HashSet<String>, StoreError> {
        let mut st = self.conn.prepare("SELECT DISTINCT sha256 FROM gf_measure WHERE analyzer_version = ?1")?;
        Ok(st.query_map([analyzer_version], |r| r.get::<_, String>(0))?.collect::<rusqlite::Result<_>>()?)
    }

    /// Thay toàn bộ bản đo của một file. `faces` rỗng = ghi dấu "không đo được".
    pub fn put(&mut self, sha256: &str, family: &str, analyzer_version: &str, faces: &[GfMeasuredFace]) -> Result<(), StoreError> {
        let tx = self.conn.transaction()?;
        tx.execute("DELETE FROM gf_measure WHERE sha256 = ?1", [sha256])?;
        const SQL: &str = "INSERT INTO gf_measure(sha256, face_index, family, analyzer_version, metadata_json, vietnamese_json, anatomy_json) VALUES (?1,?2,?3,?4,?5,?6,?7)";
        if faces.is_empty() {
            tx.execute(SQL, params![sha256, -1, family, analyzer_version, "", "", ""])?;
        }
        for f in faces {
            tx.execute(SQL, params![sha256, f.face_index, family, analyzer_version, f.metadata_json, f.vietnamese_json, f.anatomy_json])?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Bỏ bản đo của file không còn trong danh mục.
    pub fn retain(&mut self, keep: &HashSet<String>) -> Result<(), StoreError> {
        let all: Vec<String> = {
            let mut st = self.conn.prepare("SELECT DISTINCT sha256 FROM gf_measure")?;
            st.query_map([], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?
        };
        let tx = self.conn.transaction()?;
        for s in all.iter().filter(|s| !keep.contains(*s)) {
            tx.execute("DELETE FROM gf_measure WHERE sha256 = ?1", [s])?;
        }
        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_stale_versions_need_measuring_again_and_dropped_files_are_forgotten() {
        let d = tempfile::tempdir().unwrap();
        let mut db = GfMeasureDb::open(&d.path().join("m.db")).unwrap();
        db.put("a", "A", "v1", &[]).unwrap();
        db.put("b", "B", "v2", &[GfMeasuredFace { face_index: 0, metadata_json: "{}".into(), vietnamese_json: "{}".into(), anatomy_json: "{}".into() }]).unwrap();
        assert_eq!(db.done("v2").unwrap(), HashSet::from(["b".to_string()]));
        db.put("a", "A", "v2", &[]).unwrap();
        assert_eq!(db.done("v2").unwrap().len(), 2);
        assert!(db.done("v1").unwrap().is_empty());
        db.retain(&HashSet::from(["a".to_string()])).unwrap();
        assert_eq!(db.done("v2").unwrap(), HashSet::from(["a".to_string()]));
    }
}
