//! `face_traits` (anatomy2). Face chưa có dòng nào ở `traits_version` được coi là chờ đo.
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

use fontatlas_core::anatomy2::{NOT_APPLICABLE, SHIPPED, TraitValue, TRAITS_VERSION_PREVIOUS};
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

/// Số đặc trưng đã ship = độ dài mảng ô của mỗi face.
pub const SHIPPED_LEN: usize = SHIPPED.len();
/// Ô không có giá trị dùng được (thiếu hàng, không mã, mã lạ). Ô có giá trị = chỉ số trong `codes` của đặc trưng,
/// riêng `not_applicable` = `codes.len()` (cùng thứ tự danh sách giá trị của facet).
pub const SLOT_UNKNOWN: u8 = u8::MAX;

/// Ảnh chụp nhất quán của `face_traits` đã ship + hàng chờ: mỗi face (hash, face_index) → ô theo thứ tự `SHIPPED`.
/// Face không có hàng nào không có mặt trong `cells`.
#[derive(Debug, Default)]
pub struct TraitSnapshot {
    pub cells: HashMap<([u8; 32], u32), [u8; SHIPPED_LEN]>,
    pub pending: HashSet<([u8; 32], u32)>,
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

    /// (còn chờ đo, tổng) face còn file trên đĩa. Hai phép đếm, không nạp đường dẫn: dùng cho chỉ báo tiến độ.
    pub fn traits_progress(&self, version: &str) -> Result<(u64, u64), StoreError> {
        const LIVE: &str = "EXISTS (SELECT 1 FROM file_locations l WHERE l.file_id = f.file_id AND l.missing = 0)";
        let total: i64 = self.conn.query_row(&format!("SELECT count(*) FROM faces f WHERE {LIVE}"), [], |r| r.get(0))?;
        let pending: i64 = self.conn.query_row(
            &format!(
                "SELECT count(*) FROM faces f JOIN files fi ON fi.file_id = f.file_id
                 WHERE {LIVE} AND NOT EXISTS (SELECT 1 FROM face_traits t WHERE t.hash = fi.hash AND t.face_index = f.face_index AND t.traits_version = ?1)"
            ),
            [version],
            |r| r.get(0),
        )?;
        Ok((pending.clamp(0, total.max(0)) as u64, total.max(0) as u64))
    }

    /// Ghi đặc trưng của một face ở `version`, xoá MỌI hàng cũ của face đó (kể cả version trước): chỉ là dữ liệu suy ra, mỗi face
    /// chỉ giữ một version nên bảng không phình theo mỗi lần tăng version.
    pub fn put_face_traits(&self, key: &FaceKey, version: &str, traits: &[TraitValue]) -> Result<(), StoreError> {
        let tx = self.conn.unchecked_transaction()?;
        tx.execute("DELETE FROM face_traits WHERE hash = ?1 AND face_index = ?2", params![&key.hash[..], key.face_index])?;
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

    /// Giá trị facet của mọi face ở `version`, chỉ đặc trưng đã ship: (face, trait_id, mã | `not_applicable` | `None` = chưa biết).
    pub fn shipped_trait_values(&self, version: &str) -> Result<Vec<(FaceKey, String, Option<String>)>, StoreError> {
        let marks = vec!["?"; SHIPPED.len()].join(",");
        let mut st = self.conn.prepare(&format!(
            "SELECT hash, face_index, trait_id, COALESCE(code, CASE WHEN reason = '{NOT_APPLICABLE}' THEN reason END)
             FROM face_traits WHERE traits_version = ? AND trait_id IN ({marks})"
        ))?;
        let args = std::iter::once(version).chain(SHIPPED.iter().map(|(id, _)| *id));
        let rows = st.query_map(rusqlite::params_from_iter(args), |r| Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, u32>(1)?, r.get(2)?, r.get(3)?)))?;
        let mut out = Vec::new();
        for r in rows {
            let (h, face_index, id, value) = r?;
            out.push((FaceKey { hash: hash_from_blob(h)?, face_index }, id, value));
        }
        Ok(out)
    }

    /// Giá trị đã ship của mọi face VÀ hàng chờ đo, đọc trong MỘT giao dịch đọc: job nền ghi bằng kết nối khác, đọc rời thì
    /// face vừa ghi (hoặc vừa bị xoá để đo lại) không nằm ở bên nào và bị đếm thành `unknown`.
    pub fn trait_snapshot(&self, version: &str) -> Result<TraitSnapshot, StoreError> {
        let tx = self.conn.unchecked_transaction()?;
        let marks = vec!["?"; SHIPPED.len()].join(",");
        let mut cells: HashMap<([u8; 32], u32), [u8; SHIPPED_LEN]> = HashMap::new();
        // mặt chưa đo lại vẫn đếm theo version trước; `put_face_traits` xoá hàng cũ nên mỗi mặt chỉ có một version
        let ids = || [version, TRAITS_VERSION_PREVIOUS].into_iter().chain(SHIPPED.iter().map(|(id, _)| *id));
        // Hai truy vấn thay cho COALESCE(code, reason): hàng có mã chỉ cần cột của chỉ mục (trait_id, code, hash, face_index,
        // version) nên không phải nhảy vào bảng; chỉ hàng không mã mới tra `reason`.
        let mut put = |r: &rusqlite::Row<'_>, code_slot: &dyn Fn(usize, Option<&str>) -> u8| -> Result<(), StoreError> {
            let hash = hash_from_blob(r.get::<_, Vec<u8>>(0)?)?;
            let key = (hash, r.get::<_, u32>(1)?);
            let trait_id = r.get_ref(2)?.as_str().unwrap_or("");
            let Some(t) = SHIPPED.iter().position(|(id, _)| *id == trait_id) else { return Ok(()) };
            let code = match r.get_ref(3) {
                Ok(rusqlite::types::ValueRef::Text(v)) => std::str::from_utf8(v).ok(),
                _ => None,
            };
            cells.entry(key).or_insert([SLOT_UNKNOWN; SHIPPED_LEN])[t] = code_slot(t, code);
            Ok(())
        };
        {
            let mut st = self.conn.prepare(&format!(
                "SELECT hash, face_index, trait_id, code FROM face_traits
                 WHERE traits_version IN (?, ?) AND trait_id IN ({marks}) AND code IS NOT NULL"
            ))?;
            let mut rows = st.query(rusqlite::params_from_iter(ids()))?;
            while let Some(r) = rows.next()? {
                put(r, &|t, code| {
                    let codes = SHIPPED[t].1;
                    code.and_then(|v| codes.iter().position(|c| *c == v).or((v == NOT_APPLICABLE).then_some(codes.len()))).map_or(SLOT_UNKNOWN, |i| i as u8)
                })?;
            }
        }
        {
            let mut st = self.conn.prepare(&format!(
                "SELECT hash, face_index, trait_id, NULL FROM face_traits
                 WHERE traits_version IN (?, ?) AND trait_id IN ({marks}) AND code IS NULL AND reason = '{NOT_APPLICABLE}'"
            ))?;
            let mut rows = st.query(rusqlite::params_from_iter(ids()))?;
            while let Some(r) = rows.next()? {
                put(r, &|t, _| SHIPPED[t].1.len() as u8)?;
            }
        }
        // "đang đo" trên facet chỉ là mặt chưa có số đo nào đọc được (cả version trước)
        let mut old = self.conn.prepare("SELECT EXISTS (SELECT 1 FROM face_traits WHERE hash = ?1 AND face_index = ?2 AND traits_version = ?3)")?;
        let mut pending = std::collections::HashSet::new();
        for p in self.traits_pending(version, usize::MAX >> 1)? {
            let measured_before: bool = old.query_row(params![&p.key.hash[..], p.key.face_index, TRAITS_VERSION_PREVIOUS], |r| r.get(0))?;
            if !measured_before {
                pending.insert((p.key.hash, p.key.face_index));
            }
        }
        drop(old);
        tx.commit()?;
        Ok(TraitSnapshot { cells, pending })
    }

    /// Khoá family của mọi face (để đếm facet theo family).
    pub fn face_family_keys(&self) -> Result<Vec<(FaceKey, String)>, StoreError> {
        let mut st = self.conn.prepare("SELECT fi.hash, f.face_index, f.family_key FROM faces f JOIN files fi ON fi.file_id = f.file_id")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, u32>(1)?, r.get::<_, String>(2)?)))?;
        let mut out = Vec::new();
        for r in rows {
            let (h, face_index, fam) = r?;
            out.push((FaceKey { hash: hash_from_blob(h)?, face_index }, fam));
        }
        Ok(out)
    }

    /// Đặc trưng của face ở `version`; chưa đo lại thì trả số đo version trước (rỗng = chưa đo).
    pub fn face_traits(&self, key: &FaceKey, version: &str) -> Result<Vec<StoredTrait>, StoreError> {
        let rows = self.face_traits_at(key, version)?;
        if rows.is_empty() { self.face_traits_at(key, TRAITS_VERSION_PREVIOUS) } else { Ok(rows) }
    }

    fn face_traits_at(&self, key: &FaceKey, version: &str) -> Result<Vec<StoredTrait>, StoreError> {
        let mut st = self.conn.prepare("SELECT trait_id, code, num, quality, reason FROM face_traits WHERE hash = ?1 AND face_index = ?2 AND traits_version = ?3 ORDER BY trait_id")?;
        let rows = st.query_map(params![&key.hash[..], key.face_index, version], |r| {
            Ok(StoredTrait { id: r.get(0)?, code: r.get(1)?, num: r.get::<_, Option<f64>>(2)?.map(|v| v as f32), quality: r.get(3)?, reason: r.get(4)? })
        })?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }
}
