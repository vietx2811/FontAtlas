//! Điểm tính cách theo face (`face_personality`, dẫn xuất): head tính từ vector ảnh, hoặc nhãn Claude cho họ Google Fonts.
//! Khoá `(hash, face_index, dim)`; dòng `claude` thắng dòng `head`. Mức lưu chỉ `high` hoặc `none`.
use fontatlas_core::personality::{DIMS, Model, Score};
use rusqlite::{Connection, TransactionBehavior, params};

use crate::error::StoreError;
use crate::ingest::{FaceKey, hash_from_blob};
use crate::open::Store;

#[derive(Debug, Clone, PartialEq)]
pub struct PersonalityRow {
    pub dim: String,
    pub score: f32,
    pub confidence: f32,
    /// `claude` | `head`
    pub source: String,
}

/// Phiên bản ghi vào dòng head: kèm chiều hiển thị, để bật/tắt chiều cũng tính lại.
fn head_tag(m: &Model) -> String {
    format!("{}/{}", m.model_version, m.shown_dims().join(","))
}

fn upsert(c: &Connection, k: &FaceKey, s: &Score, source: &str, tag: &str) -> rusqlite::Result<usize> {
    c.prepare_cached(
        "INSERT INTO face_personality(hash,face_index,dim,score,confidence,level,model_version,source)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8)
         ON CONFLICT(hash,face_index,dim) DO UPDATE SET score=excluded.score, confidence=excluded.confidence,
           level=excluded.level, model_version=excluded.model_version, source=excluded.source
         WHERE excluded.source='claude' OR face_personality.source='head'",
    )?
    .execute(params![&k.hash[..], k.face_index, s.dim, s.score, s.confidence, if s.high { "high" } else { "none" }, tag, source])
}

impl Store {
    /// Chấm tối đa `limit` face đã có vector `raw_version` mà chưa có điểm của mô hình này (bỏ qua face có nhãn
    /// claude). Trả số face đã chấm; 0 = xong.
    pub fn personality_step(&mut self, raw_version: &str, model: &Model, limit: usize) -> Result<usize, StoreError> {
        let tag = head_tag(model);
        let tx = self.conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let rows: Vec<(Vec<u8>, u32, Vec<u8>)> = {
            let mut st = tx.prepare_cached(
                "SELECT e.hash, e.face_index, e.vec FROM embeddings e
                 WHERE e.model_version=?1 AND e.source='local' AND e.dim=?3 AND e.dtype='f32'
                   AND NOT EXISTS (SELECT 1 FROM face_personality p WHERE p.hash=e.hash AND p.face_index=e.face_index
                                   AND (p.source='claude' OR p.model_version=?2))
                 LIMIT ?4",
            )?;
            st.query_map(params![raw_version, tag, model.input_dim() as i64, limit as i64], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
                .collect::<Result<_, _>>()?
        };
        let mut done = 0;
        for (hash, face_index, blob) in rows {
            let v: Vec<f32> = blob.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
            let Some(scores) = model.score(&v) else { continue };
            let key = FaceKey { hash: hash_from_blob(hash)?, face_index };
            for s in &scores {
                upsert(&tx, &key, s, "head", &tag)?;
            }
            done += 1;
        }
        tx.commit()?;
        Ok(done)
    }

    /// Thay toàn bộ nhãn claude trong một giao dịch.
    pub fn set_claude_personality(&self, version: &str, rows: &[(FaceKey, &[Score])]) -> Result<(), StoreError> {
        let tx = self.conn.unchecked_transaction()?;
        tx.execute("DELETE FROM face_personality WHERE source='claude'", [])?;
        for (key, scores) in rows {
            // face có nhãn claude không giữ lại dòng head nào: mất nhãn thì head chấm lại đủ các chiều
            tx.execute("DELETE FROM face_personality WHERE hash=?1 AND face_index=?2", params![&key.hash[..], key.face_index])?;
            for s in *scores {
                upsert(&tx, key, s, "claude", version)?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    /// Chiều `high` của một face, theo thứ tự `DIMS`.
    pub fn face_personality(&self, key: &FaceKey) -> Result<Vec<PersonalityRow>, StoreError> {
        let mut st = self.conn.prepare_cached(
            "SELECT dim, score, confidence, source FROM face_personality WHERE hash=?1 AND face_index=?2 AND level='high'",
        )?;
        let mut out: Vec<PersonalityRow> = st
            .query_map(params![&key.hash[..], key.face_index], |r| {
                Ok(PersonalityRow { dim: r.get(0)?, score: r.get(1)?, confidence: r.get(2)?, source: r.get(3)? })
            })?
            .collect::<Result<_, _>>()?;
        // font Google: tag Feeling thay giá trị đo của cùng chiều khi đọc
        let mut st = self.conn.prepare_cached("SELECT path, score FROM gf_face_tags WHERE hash=?1 AND face_index=?2")?;
        for row in st.query_map(params![&key.hash[..], key.face_index], |r| Ok((r.get::<_, String>(0)?, r.get::<_, u8>(1)?)))? {
            let (path, score) = row?;
            let Some(dim) = fontatlas_core::gf_map::dim_of(&path) else { continue };
            out.retain(|p| p.dim != dim);
            out.push(PersonalityRow { dim: dim.to_string(), score: f32::from(score) / 100.0, confidence: 1.0, source: "google".into() });
        }
        out.sort_by_key(|p| DIMS.iter().position(|d| *d == p.dim));
        Ok(out)
    }

    /// (face đã có điểm, tổng face).
    pub fn personality_counts(&self) -> Result<(u32, u32), StoreError> {
        Ok(self.conn.query_row(
            "SELECT COALESCE(sum(EXISTS (SELECT 1 FROM face_personality p WHERE p.hash=fi.hash AND p.face_index=f.face_index)), 0),
                    count(*)
             FROM faces f JOIN files fi USING(file_id)",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?)
    }
}
