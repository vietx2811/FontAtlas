//! Tag Google Fonts của font trên máy (bảng dẫn xuất `gf_*` trong library.db): dựng lại được từ danh mục + file tag, tách hẳn
//! khỏi Tags của người dùng (user.db).

use rusqlite::{OptionalExtension, params};

use crate::error::StoreError;
use crate::ingest::{hash_from_blob, FaceKey};
use crate::open::Store;

/// Face cần thử khớp với danh mục Google Fonts (một vị trí file là đủ: cùng hash thì cùng nội dung).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GfCandidate {
    pub key: FaceKey,
    pub family: String,
    pub postscript_name: Option<String>,
    pub size: u64,
    pub path: String,
    /// sha256 đã tính lần trước (danh mục dùng sha256, thư viện dùng BLAKE3).
    pub sha256: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct GfFaceTags {
    /// `true`: đúng file của Google Fonts; `false`: trùng tên họ và PostScript.
    pub exact: bool,
    /// (đường dẫn tag, điểm), điểm giảm dần.
    pub tags: Vec<(String, u8)>,
}

impl Store {
    /// Dấu của tập face: đổi khi quét thêm, gỡ hoặc phân tích lại.
    pub fn gf_faces_stamp(&self) -> Result<String, StoreError> {
        Ok(self.conn.query_row("SELECT count(*) || ':' || COALESCE(max(face_id), 0) FROM faces", [], |r| r.get(0))?)
    }

    pub fn gf_candidates(&self) -> Result<Vec<GfCandidate>, StoreError> {
        let mut st = self.conn.prepare(
            "SELECT fi.hash, f.face_index, f.family_name, f.postscript_name, fi.size,
                    (SELECT l.path FROM file_locations l WHERE l.file_id = fi.file_id ORDER BY l.location_id LIMIT 1), s.sha256
             FROM faces f JOIN files fi ON fi.file_id = f.file_id LEFT JOIN gf_file_sha s ON s.hash = fi.hash",
        )?;
        let rows = st.query_map([], |r| {
            Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, u32>(1)?, r.get(2)?, r.get(3)?, r.get::<_, i64>(4)?, r.get::<_, Option<String>>(5)?, r.get(6)?))
        })?;
        let mut out = Vec::new();
        for r in rows {
            let (hash, face_index, family, postscript_name, size, path, sha256) = r?;
            let Some(path) = path else { continue };
            out.push(GfCandidate { key: FaceKey { hash: hash_from_blob(hash)?, face_index }, family, postscript_name, size: size.max(0) as u64, path, sha256 });
        }
        Ok(out)
    }

    pub fn gf_set_sha(&self, hash: &[u8; 32], sha256: &str) -> Result<(), StoreError> {
        self.conn.execute("INSERT OR REPLACE INTO gf_file_sha (hash, sha256) VALUES (?1, ?2)", params![&hash[..], sha256])?;
        Ok(())
    }

    pub fn gf_tags_sig(&self) -> Result<Option<String>, StoreError> {
        Ok(self.conn.query_row("SELECT sig FROM gf_tags_state WHERE id = 1", [], |r| r.get(0)).optional()?)
    }

    /// Thay toàn bộ kết quả khớp trong một giao dịch; `sig` ghi lại đầu vào đã dùng.
    pub fn gf_replace_tags(&self, sig: &str, rows: &[(FaceKey, GfFaceTags)]) -> Result<(), StoreError> {
        let tx = self.conn.unchecked_transaction()?;
        tx.execute("DELETE FROM gf_face_tags", [])?;
        {
            let mut ins = tx.prepare("INSERT OR REPLACE INTO gf_face_tags (hash, face_index, path, score, exact) VALUES (?1,?2,?3,?4,?5)")?;
            for (key, m) in rows {
                for (path, score) in &m.tags {
                    ins.execute(params![&key.hash[..], key.face_index, path, score, m.exact])?;
                }
            }
        }
        tx.execute("INSERT OR REPLACE INTO gf_tags_state (id, sig) VALUES (1, ?1)", [sig])?;
        tx.commit()?;
        Ok(())
    }

    pub fn gf_face_tags(&self, key: &FaceKey) -> Result<Option<GfFaceTags>, StoreError> {
        let mut st = self.conn.prepare("SELECT path, score, exact FROM gf_face_tags WHERE hash = ?1 AND face_index = ?2 ORDER BY score DESC, path")?;
        let rows = st.query_map(params![&key.hash[..], key.face_index], |r| Ok((r.get::<_, String>(0)?, r.get::<_, u8>(1)?, r.get::<_, bool>(2)?)))?;
        let mut out = GfFaceTags::default();
        for r in rows {
            let (path, score, exact) = r?;
            out.exact = exact;
            out.tags.push((path, score));
        }
        Ok((!out.tags.is_empty()).then_some(out))
    }

    /// Mọi cặp (tag, face) để đếm facet.
    /// Khoá các face đã có ít nhất một tag.
    pub fn gf_tagged_keys(&self) -> Result<std::collections::HashSet<([u8; 32], u32)>, StoreError> {
        let mut st = self.conn.prepare("SELECT DISTINCT hash, face_index FROM gf_face_tags WHERE path NOT LIKE '/Monospace/%' AND path NOT LIKE '/Purpose/%' AND path NOT LIKE '/Special use/%'")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, u32>(1)?)))?;
        let mut out = std::collections::HashSet::new();
        for r in rows {
            let (hash, face_index) = r?;
            out.insert((hash_from_blob(hash)?, face_index));
        }
        Ok(out)
    }

    pub fn gf_tag_scores(&self) -> Result<Vec<(String, u8, FaceKey)>, StoreError> {
        let mut st = self.conn.prepare("SELECT path, score, hash, face_index FROM gf_face_tags")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, u8>(1)?, r.get::<_, Vec<u8>>(2)?, r.get::<_, u32>(3)?)))?;
        let mut out = Vec::new();
        for r in rows {
            let (path, score, hash, face_index) = r?;
            out.push((path, score, FaceKey { hash: hash_from_blob(hash)?, face_index }));
        }
        Ok(out)
    }

    pub fn gf_tag_faces(&self) -> Result<Vec<(String, FaceKey)>, StoreError> {
        let mut st = self.conn.prepare("SELECT path, hash, face_index FROM gf_face_tags")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Vec<u8>>(1)?, r.get::<_, u32>(2)?)))?;
        let mut out = Vec::new();
        for r in rows {
            let (path, hash, face_index) = r?;
            out.push((path, FaceKey { hash: hash_from_blob(hash)?, face_index }));
        }
        Ok(out)
    }
}
