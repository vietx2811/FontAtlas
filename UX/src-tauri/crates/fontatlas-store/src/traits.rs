//! `face_traits` (anatomy2). Face chưa có dòng nào ở `traits_version` được coi là chờ đo.
use std::path::PathBuf;

use fontatlas_core::anatomy2::TraitValue;
use rusqlite::params;

use crate::error::StoreError;
use crate::ingest::{FaceKey, hash_from_blob};
use crate::open::Store;

#[derive(Debug, Clone, PartialEq)]
pub struct StoredTrait {
    pub id: String,
    pub code: Option<String>,
    pub num: Option<f32>,
    /// `measured` | `estimated` | `failed`.
    pub quality: String,
    pub reason: Option<String>,
}

#[derive(Debug, Clone)]
pub struct TraitPending {
    pub key: FaceKey,
    pub path: PathBuf,
}

impl Store {
    /// Face còn file trên đĩa mà chưa đo ở `version`.
    pub fn traits_pending(&self, version: &str, limit: usize) -> Result<Vec<TraitPending>, StoreError> {
        let mut st = self.conn.prepare(
            "SELECT fi.hash, f.face_index, MIN(l.path)
             FROM faces f JOIN files fi ON fi.file_id = f.file_id
             JOIN file_locations l ON l.file_id = f.file_id AND l.missing = 0
             WHERE NOT EXISTS (SELECT 1 FROM face_traits t WHERE t.hash = fi.hash AND t.face_index = f.face_index AND t.traits_version = ?1)
             GROUP BY f.face_id ORDER BY f.face_id LIMIT ?2",
        )?;
        let rows = st.query_map(params![version, limit as i64], |r| Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, u32>(1)?, r.get::<_, String>(2)?)))?;
        let mut out = Vec::new();
        for r in rows {
            let (h, face_index, path) = r?;
            out.push(TraitPending { key: FaceKey { hash: hash_from_blob(h)?, face_index }, path: PathBuf::from(path) });
        }
        Ok(out)
    }

    /// Thay toàn bộ đặc trưng của một face ở `version`.
    pub fn put_face_traits(&self, key: &FaceKey, version: &str, traits: &[TraitValue]) -> Result<(), StoreError> {
        let tx = self.conn.unchecked_transaction()?;
        tx.execute("DELETE FROM face_traits WHERE hash = ?1 AND face_index = ?2 AND traits_version = ?3", params![&key.hash[..], key.face_index, version])?;
        {
            let mut ins = tx.prepare("INSERT INTO face_traits (hash, face_index, traits_version, trait_id, code, num, quality, reason) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)")?;
            for t in traits {
                let quality = match (t.reason, t.quality) {
                    (Some(_), _) | (None, fontatlas_core::Quality::Failed(_)) => "failed",
                    (None, fontatlas_core::Quality::Measured) => "measured",
                    _ => "estimated",
                };
                ins.execute(params![&key.hash[..], key.face_index, version, t.id, t.code, t.num.map(f64::from), quality, t.reason])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn face_traits(&self, key: &FaceKey, version: &str) -> Result<Vec<StoredTrait>, StoreError> {
        let mut st = self.conn.prepare("SELECT trait_id, code, num, quality, reason FROM face_traits WHERE hash = ?1 AND face_index = ?2 AND traits_version = ?3 ORDER BY trait_id")?;
        let rows = st.query_map(params![&key.hash[..], key.face_index, version], |r| {
            Ok(StoredTrait { id: r.get(0)?, code: r.get(1)?, num: r.get::<_, Option<f64>>(2)?.map(|v| v as f32), quality: r.get(3)?, reason: r.get(4)? })
        })?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }
}
