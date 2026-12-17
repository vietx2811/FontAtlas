//! Dữ liệu người dùng trong user.db (schema `u`): nguồn, favorite, collection, tag.
use std::path::{Path, PathBuf};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use unicode_normalization::UnicodeNormalization;

use crate::error::StoreError;
use crate::fold::vi_fold;
use crate::ingest::{FaceKey, hash_from_blob};
use crate::open::{Store, now_ms};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SourceKind {
    Directory,
    System,
    GoogleFonts,
    AdobeFonts,
    Community,
    /// G8: font lẻ nhập từng file (thả file font ngoài mọi nguồn); không có thư mục, không quét, không theo dõi.
    Loose,
    /// G7b: bản sao đổi tên do Font Atlas tạo; nguồn hệ thống ẩn.
    Derived,
    /// Library M1: thư viện do Font Atlas quản lý (bản chép đảm bảo của font); luôn đúng một.
    Library,
}

impl SourceKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            SourceKind::Directory => "directory",
            SourceKind::System => "system",
            SourceKind::GoogleFonts => "google_fonts",
            SourceKind::AdobeFonts => "adobe_fonts",
            SourceKind::Community => "community",
            SourceKind::Loose => "loose",
            SourceKind::Derived => "derived",
            SourceKind::Library => "library",
        }
    }
    pub fn parse(s: &str) -> Option<SourceKind> {
        Some(match s {
            "directory" => SourceKind::Directory,
            "system" => SourceKind::System,
            "google_fonts" => SourceKind::GoogleFonts,
            "adobe_fonts" => SourceKind::AdobeFonts,
            "community" => SourceKind::Community,
            "loose" => SourceKind::Loose,
            "derived" => SourceKind::Derived,
            "library" => SourceKind::Library,
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Source {
    pub id: i64,
    pub kind: SourceKind,
    pub name: String,
    pub path: Option<String>,
    pub enabled: bool,
    pub created_at: i64,
}

/// Bản chụp một Font List vừa xoá, đủ để dựng lại đúng id cũ (`collections` là AUTOINCREMENT nên id không bị cấp lại).
#[derive(Debug, Clone)]
pub struct DeletedCollection {
    pub id: i64,
    legacy_id: Option<String>,
    name: String,
    color: Option<String>,
    position: i64,
    created_at: i64,
    updated_at: i64,
    /// (hash, face_index, added_at)
    items: Vec<(Vec<u8>, u32, i64)>,
    pairs: Vec<i64>,
    /// Luật (JSON) nếu là Smart Set.
    rules: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: i64,
    pub name: String,
    pub color: Option<String>,
    pub item_count: u32,
    /// Font Set động theo luật (Smart Set): thành viên không thêm/bỏ tay được.
    pub smart: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    pub id: i64,
    pub name: String,
    /// "user" | "google"
    pub source: String,
    pub face_count: u32,
}

/// Chuẩn hoá để so lồng nhau: canonicalize (lỗi thì giữ nguyên) → NFC.
pub(crate) fn norm_path(p: &Path) -> PathBuf {
    // APFS không phân biệt NFC/NFD nên canonicalize chạy được với dạng nào; NTFS thì có: lỗi → thử lại với dạng NFC rồi mới giữ nguyên.
    let nfc_form = || PathBuf::from(p.to_string_lossy().nfc().collect::<String>());
    let c = std::fs::canonicalize(p).or_else(|_| std::fs::canonicalize(nfc_form())).unwrap_or_else(|_| p.to_path_buf());
    PathBuf::from(c.to_string_lossy().nfc().collect::<String>())
}

/// Lấy hoặc tạo tag theo `vi_fold(name)`; tên rỗng sau gập → None.
pub(crate) fn tag_in(conn: &Connection, name: &str, now: i64) -> Result<Option<i64>, StoreError> {
    let key = vi_fold(name);
    if key.is_empty() {
        return Ok(None);
    }
    conn.execute(
        "INSERT INTO u.tags(name,name_key,created_at) VALUES (?1,?2,?3) ON CONFLICT(name_key) DO NOTHING",
        params![name.trim(), key, now],
    )?;
    Ok(Some(conn.query_row("SELECT tag_id FROM u.tags WHERE name_key=?1", [key], |r| r.get(0))?))
}

fn row_source(r: &rusqlite::Row) -> rusqlite::Result<(i64, String, String, Option<String>, bool, i64)> {
    Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))
}

fn to_source(t: (i64, String, String, Option<String>, bool, i64)) -> Source {
    Source {
        id: t.0,
        kind: SourceKind::parse(&t.1).unwrap_or(SourceKind::Directory),
        name: t.2,
        path: t.3,
        enabled: t.4,
        created_at: t.5,
    }
}

const SOURCE_COLS: &str = "source_id, kind, name, path, enabled, created_at";

impl Store {
    /// Thêm nguồn. Trùng (kind, path) → id cũ. Lồng trong/chứa nguồn khác → `NestedSource`.
    pub fn add_source(&mut self, kind: SourceKind, name: &str, path: Option<&Path>) -> Result<i64, StoreError> {
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let path_s = path.map(|p| p.to_string_lossy().to_string());
        if let Some(id) = tx
            .query_row(
                "SELECT source_id FROM u.sources WHERE kind=?1 AND path IS ?2",
                params![kind.as_str(), path_s],
                |r| r.get::<_, i64>(0),
            )
            .optional()?
        {
            return Ok(id);
        }
        if let Some(p) = path {
            let new = norm_path(p);
            let mut st = tx.prepare("SELECT source_id, kind, path FROM u.sources WHERE path IS NOT NULL")?;
            let rows = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?)))?;
            for row in rows {
                let (id, k, ep) = row?;
                let old = norm_path(Path::new(&ep));
                if old == new && k == kind.as_str() {
                    return Ok(id);
                }
                if old.starts_with(&new) || new.starts_with(&old) {
                    return Err(StoreError::NestedSource { existing_id: id });
                }
            }
        }
        tx.execute(
            "INSERT INTO u.sources(kind,name,path,created_at) VALUES (?1,?2,?3,?4)",
            params![kind.as_str(), name, path_s, now_ms()],
        )?;
        let id = tx.last_insert_rowid();
        tx.commit()?;
        Ok(id)
    }

    /// Với mỗi face của `keys`: đã có trong Dự án `case_id` chưa? (G8: chỉ thêm và chỉ báo "đã thêm" cho face chưa có.)
    pub fn case_has_faces(&self, case_id: i64, keys: &[FaceKey]) -> Result<Vec<bool>, StoreError> {
        let mut st = self.conn.prepare("SELECT 1 FROM u.case_faces WHERE case_id=?1 AND hash=?2 AND face_index=?3")?;
        keys.iter().map(|k| Ok(st.exists(params![case_id, &k.hash[..], k.face_index])?)).collect()
    }

    /// Như [`Store::case_has_faces`] cho Collection.
    pub fn collection_has_faces(&self, collection_id: i64, keys: &[FaceKey]) -> Result<Vec<bool>, StoreError> {
        let mut st = self.conn.prepare("SELECT 1 FROM u.collection_items WHERE collection_id=?1 AND hash=?2 AND face_index=?3")?;
        keys.iter().map(|k| Ok(st.exists(params![collection_id, &k.hash[..], k.face_index])?)).collect()
    }

    pub fn sources(&self) -> Result<Vec<Source>, StoreError> {
        let mut st = self.conn.prepare(&format!("SELECT {SOURCE_COLS} FROM u.sources ORDER BY source_id"))?;
        let v = st.query_map([], row_source)?.collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(v.into_iter().map(to_source).collect())
    }

    pub fn source(&self, id: i64) -> Result<Source, StoreError> {
        self.conn
            .query_row(&format!("SELECT {SOURCE_COLS} FROM u.sources WHERE source_id=?1"), [id], row_source)
            .optional()?
            .map(to_source)
            .ok_or_else(|| StoreError::NotFound(format!("nguồn #{id}")))
    }

    pub fn set_favorite(&mut self, key: &FaceKey, on: bool) -> Result<(), StoreError> {
        if on {
            self.conn.execute(
                "INSERT OR IGNORE INTO u.favorites(hash,face_index,created_at) VALUES (?1,?2,?3)",
                params![&key.hash[..], key.face_index, now_ms()],
            )?;
        } else {
            self.conn.execute(
                "DELETE FROM u.favorites WHERE hash=?1 AND face_index=?2",
                params![&key.hash[..], key.face_index],
            )?;
        }
        Ok(())
    }

    pub fn favorites(&self) -> Result<Vec<FaceKey>, StoreError> {
        let mut st = self
            .conn
            .prepare("SELECT hash, face_index FROM u.favorites ORDER BY created_at, hash, face_index")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, u32>(1)?)))?;
        let mut out = Vec::new();
        for row in rows {
            let (h, i) = row?;
            out.push(FaceKey { hash: hash_from_blob(h)?, face_index: i });
        }
        Ok(out)
    }

    pub fn create_collection(&mut self, name: &str, color: Option<&str>) -> Result<i64, StoreError> {
        let now = now_ms();
        self.conn.execute(
            "INSERT INTO u.collections(name,color,created_at,updated_at) VALUES (?1,?2,?3,?3)",
            params![name, color, now],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn rename_collection(&mut self, id: i64, name: &str) -> Result<(), StoreError> {
        let n = self.conn.execute(
            "UPDATE u.collections SET name=?2, updated_at=?3 WHERE collection_id=?1",
            params![id, name, now_ms()],
        )?;
        if n == 0 {
            return Err(StoreError::NotFound(format!("collection #{id}")));
        }
        Ok(())
    }

    /// Xoá collection và lý do kích hoạt `collection:<id>` của nó trong cùng một transaction.
    /// Font hết lý do vẫn đang đăng ký trong hệ thống cho tới khi service gỡ
    /// (`ActivationService::on_collection_deleted`, hoặc `reconcile` lần mở app sau).
    pub fn delete_collection(&mut self, id: i64) -> Result<(), StoreError> {
        let tx = self.conn.transaction()?;
        tx.execute("DELETE FROM u.activation_reasons WHERE reason = ?1", [format!("collection:{id}")])?;
        tx.execute("DELETE FROM u.collections WHERE collection_id=?1", [id])?;
        tx.commit()?;
        Ok(())
    }

    /// Như `delete_collection`, trả về bản chụp để hoàn tác.
    pub fn delete_collection_for_undo(&mut self, id: i64) -> Result<DeletedCollection, StoreError> {
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let mut snap = tx
            .query_row(
                "SELECT legacy_id,name,color,position,created_at,updated_at FROM u.collections WHERE collection_id=?1",
                [id],
                |r| {
                    Ok(DeletedCollection {
                        id,
                        legacy_id: r.get(0)?,
                        name: r.get(1)?,
                        color: r.get(2)?,
                        position: r.get(3)?,
                        created_at: r.get(4)?,
                        updated_at: r.get(5)?,
                        items: Vec::new(),
                        pairs: Vec::new(),
                        rules: None,
                    })
                },
            )
            .optional()?
            .ok_or_else(|| StoreError::NotFound(format!("collection #{id}")))?;
        snap.items = tx
            .prepare("SELECT hash,face_index,added_at FROM u.collection_items WHERE collection_id=?1")?
            .query_map([id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<rusqlite::Result<_>>()?;
        snap.pairs = tx
            .prepare("SELECT pair_id FROM u.pairs WHERE collection_id=?1")?
            .query_map([id], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        snap.rules = tx.query_row("SELECT rules FROM u.smart_rules WHERE collection_id=?1", [id], |r| r.get(0)).optional()?;
        tx.execute("DELETE FROM u.activation_reasons WHERE reason = ?1", [format!("collection:{id}")])?;
        tx.execute("DELETE FROM u.collections WHERE collection_id=?1", [id])?;
        tx.commit()?;
        Ok(snap)
    }

    /// Dựng lại Font List đã xoá (cùng id, màu, font, liên kết cặp). KHÔNG bật lại font.
    pub fn restore_collection(&mut self, c: &DeletedCollection) -> Result<(), StoreError> {
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        tx.execute(
            "INSERT INTO u.collections(collection_id,legacy_id,name,color,position,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
            params![c.id, c.legacy_id, c.name, c.color, c.position, c.created_at, c.updated_at],
        )?;
        for (hash, face, at) in &c.items {
            tx.execute(
                "INSERT OR IGNORE INTO u.collection_items(collection_id,hash,face_index,added_at) VALUES (?1,?2,?3,?4)",
                params![c.id, hash, face, at],
            )?;
        }
        if let Some(rules) = &c.rules {
            tx.execute("INSERT INTO u.smart_rules(collection_id,rules,updated_at) VALUES (?1,?2,?3)", params![c.id, rules, now_ms()])?;
        }
        for p in &c.pairs {
            tx.execute("UPDATE u.pairs SET collection_id=?1 WHERE pair_id=?2 AND collection_id IS NULL", params![c.id, p])?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Thành viên của Smart Set do luật quyết định: thêm/bỏ tay sẽ mất ở lần đồng bộ sau.
    fn reject_smart(&self, id: i64) -> Result<(), StoreError> {
        if self.is_smart_set(id)? {
            return Err(StoreError::Invalid("Smart Set: thành viên theo luật, không thêm/bỏ tay".into()));
        }
        Ok(())
    }

    pub fn add_to_collection(&mut self, id: i64, keys: &[FaceKey]) -> Result<usize, StoreError> {
        self.reject_smart(id)?;
        let now = now_ms();
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let mut n = 0;
        for k in keys {
            n += tx.execute(
                "INSERT OR IGNORE INTO u.collection_items(collection_id,hash,face_index,added_at) VALUES (?1,?2,?3,?4)",
                params![id, &k.hash[..], k.face_index, now],
            )?;
        }
        tx.commit()?;
        Ok(n)
    }

    pub fn remove_from_collection(&mut self, id: i64, keys: &[FaceKey]) -> Result<usize, StoreError> {
        self.reject_smart(id)?;
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let mut n = 0;
        for k in keys {
            n += tx.execute(
                "DELETE FROM u.collection_items WHERE collection_id=?1 AND hash=?2 AND face_index=?3",
                params![id, &k.hash[..], k.face_index],
            )?;
        }
        tx.commit()?;
        Ok(n)
    }

    pub fn collections(&self) -> Result<Vec<Collection>, StoreError> {
        let mut st = self.conn.prepare(
            "SELECT c.collection_id, c.name, c.color,
                    (SELECT count(*) FROM u.collection_items i WHERE i.collection_id = c.collection_id),
                    EXISTS (SELECT 1 FROM u.smart_rules s WHERE s.collection_id = c.collection_id)
             FROM u.collections c ORDER BY c.position, c.name, c.collection_id",
        )?;
        let v = st
            .query_map([], |r| {
                Ok(Collection { id: r.get(0)?, name: r.get(1)?, color: r.get(2)?, item_count: r.get(3)?, smart: r.get(4)? })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(v)
    }

    pub fn tag(&mut self, name: &str) -> Result<i64, StoreError> {
        tag_in(&self.conn, name, now_ms())?.ok_or_else(|| StoreError::NotFound("tag rỗng".into()))
    }

    pub fn tag_faces(&mut self, tag_id: i64, keys: &[FaceKey]) -> Result<usize, StoreError> {
        let now = now_ms();
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let mut n = 0;
        for k in keys {
            n += tx.execute(
                "INSERT OR IGNORE INTO u.face_tags(tag_id,hash,face_index,added_at) VALUES (?1,?2,?3,?4)",
                params![tag_id, &k.hash[..], k.face_index, now],
            )?;
        }
        tx.commit()?;
        Ok(n)
    }

    pub fn untag_faces(&mut self, tag_id: i64, keys: &[FaceKey]) -> Result<usize, StoreError> {
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let mut n = 0;
        for k in keys {
            n += tx.execute(
                "DELETE FROM u.face_tags WHERE tag_id=?1 AND hash=?2 AND face_index=?3",
                params![tag_id, &k.hash[..], k.face_index],
            )?;
        }
        tx.commit()?;
        Ok(n)
    }

    /// Đổi tên Tag giữ nguyên `face_tags`. `name` đã trim; rỗng → `Invalid`; trùng (theo `vi_fold`) với Tag KHÁC →
    /// `Conflict` (không gộp ngầm); đổi hoa/thường/dấu của chính nó hợp lệ; id lạ → `NotFound`.
    pub fn rename_tag(&mut self, id: i64, name: &str) -> Result<Tag, StoreError> {
        // NFC trước khi trim/gập/lưu: "Phở" gõ rời dấu và dựng sẵn là cùng một tên
        let name: String = name.nfc().collect::<String>().trim().to_string();
        let name = name.as_str();
        let key = vi_fold(name);
        if key.is_empty() {
            return Err(StoreError::Invalid("tên tag trống".into()));
        }
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        // id lạ ⇒ not_found TRƯỚC khi xét trùng tên (không báo conflict cho thẻ không tồn tại)
        let exists: bool = tx.query_row("SELECT EXISTS (SELECT 1 FROM u.tags WHERE tag_id=?1)", [id], |r| r.get(0))?;
        if !exists {
            return Err(StoreError::NotFound(format!("tag #{id}")));
        }
        let other: Option<i64> =
            tx.query_row("SELECT tag_id FROM u.tags WHERE name_key=?1 AND tag_id<>?2", params![key, id], |r| r.get(0)).optional()?;
        if other.is_some() {
            return Err(StoreError::Conflict(format!("đã có tag \"{name}\"")));
        }
        let n = tx.execute("UPDATE u.tags SET name=?2, name_key=?3 WHERE tag_id=?1", params![id, name, key])?;
        if n == 0 {
            return Err(StoreError::NotFound(format!("tag #{id}")));
        }
        let face_count = tx.query_row("SELECT count(*) FROM u.face_tags WHERE tag_id=?1", [id], |r| r.get(0))?;
        tx.commit()?;
        let source: String = self.conn.query_row("SELECT source FROM u.tags WHERE tag_id=?1", [id], |r| r.get(0))?;
        Ok(Tag { id, name: name.to_string(), source, face_count })
    }

    /// Xoá Tag và mọi gán thẻ của nó (không đụng font/Collection/Dự án). Trả số face bị bỏ thẻ; id lạ → `NotFound`.
    pub fn delete_tag(&mut self, id: i64) -> Result<u32, StoreError> {
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let n: u32 = tx.query_row("SELECT (SELECT count(*) FROM u.face_tags WHERE tag_id=?1) + (SELECT count(*) FROM u.family_tags WHERE tag_id=?1)", [id], |r| r.get(0))?;
        tx.execute("DELETE FROM u.face_tags WHERE tag_id=?1", [id])?;
        tx.execute("DELETE FROM u.family_tags WHERE tag_id=?1", [id])?;
        // tên tag Google đã xoá: giữ dấu (tag_id rỗng) để không tạo lại, kể cả khi SQLite dùng lại id
        tx.execute("UPDATE u.gf_tag_names SET tag_id=NULL WHERE tag_id=?1", [id])?;
        if tx.execute("DELETE FROM u.tags WHERE tag_id=?1", [id])? == 0 {
            return Err(StoreError::NotFound(format!("tag #{id}")));
        }
        tx.commit()?;
        Ok(n)
    }

    /// Gắn tag từ Google Fonts. Tag người dùng cùng tên được dùng lại; chạy lại không tạo trùng; tag đã bị xoá
    /// không tạo lại; cặp (tag, face) đã từng gắn mà người dùng gỡ thì không gắn lại.
    pub fn apply_gf_tags(&mut self, rows: &[(String, FaceKey)]) -> Result<(), StoreError> {
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        {
            let mut known = tx.prepare("SELECT tag_id FROM u.gf_tag_names WHERE name_key=?1")?;
            let mut applied = tx.prepare("INSERT OR IGNORE INTO u.gf_tag_applied(name_key,hash,face_index) VALUES (?1,?2,?3)")?;
            let mut attach = tx.prepare("INSERT OR IGNORE INTO u.face_tags(tag_id,hash,face_index,added_at) VALUES (?1,?2,?3,?4)")?;
            let mut ids: std::collections::HashMap<String, Option<i64>> = std::collections::HashMap::new();
            for (name, key) in rows {
                let name_key = vi_fold(name);
                let id = match ids.get(&name_key) {
                    Some(id) => *id,
                    None => {
                        let id = match known.query_row([&name_key], |r| r.get::<_, Option<i64>>(0)).optional()? {
                            Some(id) => id,
                            None => {
                                let mine = tx.query_row("SELECT tag_id FROM u.tags WHERE name_key=?1", [&name_key], |r| r.get(0)).optional()?;
                                let id: i64 = match mine {
                                    Some(id) => id,
                                    None => {
                                        tx.execute("INSERT INTO u.tags(name,name_key,created_at,source) VALUES (?1,?2,?3,'google')", params![name, name_key, now_ms()])?;
                                        tx.last_insert_rowid()
                                    }
                                };
                                tx.execute("INSERT INTO u.gf_tag_names(name_key,tag_id) VALUES (?1,?2)", params![name_key, id])?;
                                Some(id)
                            }
                        };
                        ids.insert(name_key.clone(), id);
                        id
                    }
                };
                let Some(id) = id else { continue };
                if applied.execute(params![name_key, &key.hash[..], key.face_index])? == 1 {
                    attach.execute(params![id, &key.hash[..], key.face_index, now_ms()])?;
                }
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn tags(&self) -> Result<Vec<Tag>, StoreError> {
        let mut st = self.conn.prepare(
            "SELECT t.tag_id, t.name, t.source, (SELECT count(*) FROM u.face_tags ft WHERE ft.tag_id = t.tag_id) + (SELECT count(*) FROM u.family_tags fx WHERE fx.tag_id = t.tag_id)
             FROM u.tags t ORDER BY t.name_key",
        )?;
        let v = st
            .query_map([], |r| Ok(Tag { id: r.get(0)?, name: r.get(1)?, source: r.get(2)?, face_count: r.get(3)? }))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(v)
    }

    pub fn tags_of(&self, key: &FaceKey) -> Result<Vec<Tag>, StoreError> {
        let mut st = self.conn.prepare(
            "SELECT t.tag_id, t.name, t.source, (SELECT count(*) FROM u.face_tags x WHERE x.tag_id = t.tag_id) + (SELECT count(*) FROM u.family_tags fx WHERE fx.tag_id = t.tag_id)
             FROM u.tags t JOIN u.face_tags ft ON ft.tag_id = t.tag_id
             WHERE ft.hash = ?1 AND ft.face_index = ?2 ORDER BY t.name_key",
        )?;
        let v = st
            .query_map(params![&key.hash[..], key.face_index], |r| {
                Ok(Tag { id: r.get(0)?, name: r.get(1)?, source: r.get(2)?, face_count: r.get(3)? })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(v)
    }

    // ---------- yêu thích / tag theo HỌ (family_key đã chuẩn hoá bởi lớp gọi) ----------

    pub fn set_family_favorite(&mut self, source: &str, family_key: &str, on: bool) -> Result<(), StoreError> {
        if on {
            self.conn.execute("INSERT OR IGNORE INTO u.family_favorites(source,family_key,created_at) VALUES (?1,?2,?3)", params![source, family_key, now_ms()])?;
        } else {
            self.conn.execute("DELETE FROM u.family_favorites WHERE source=?1 AND family_key=?2", params![source, family_key])?;
        }
        Ok(())
    }

    /// Họ yêu thích của một nguồn (family_key).
    pub fn family_favorites(&self, source: &str) -> Result<std::collections::HashSet<String>, StoreError> {
        let mut st = self.conn.prepare("SELECT family_key FROM u.family_favorites WHERE source=?1")?;
        let v = st.query_map([source], |r| r.get::<_, String>(0))?.collect::<rusqlite::Result<_>>()?;
        Ok(v)
    }

    pub fn tag_families(&mut self, tag_id: i64, source: &str, family_keys: &[String]) -> Result<usize, StoreError> {
        let now = now_ms();
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let mut n = 0;
        for k in family_keys {
            n += tx.execute("INSERT OR IGNORE INTO u.family_tags(tag_id,source,family_key,added_at) VALUES (?1,?2,?3,?4)", params![tag_id, source, k, now])?;
        }
        tx.commit()?;
        Ok(n)
    }

    pub fn untag_families(&mut self, tag_id: i64, source: &str, family_keys: &[String]) -> Result<usize, StoreError> {
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let mut n = 0;
        for k in family_keys {
            n += tx.execute("DELETE FROM u.family_tags WHERE tag_id=?1 AND source=?2 AND family_key=?3", params![tag_id, source, k])?;
        }
        tx.commit()?;
        Ok(n)
    }

    /// (family_key, tag_id) của một nguồn.
    pub fn family_tag_pairs(&self, source: &str) -> Result<Vec<(String, i64)>, StoreError> {
        let mut st = self.conn.prepare("SELECT family_key, tag_id FROM u.family_tags WHERE source=?1")?;
        let v = st.query_map([source], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(v)
    }

    /// Mọi (face, tag_id): để dựng tag theo họ cho thẻ family mà không hỏi từng face.
    pub fn face_tag_pairs(&self) -> Result<Vec<(FaceKey, i64)>, StoreError> {
        let mut st = self.conn.prepare("SELECT hash, face_index, tag_id FROM u.face_tags")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, u32>(1)?, r.get::<_, i64>(2)?)))?;
        let mut out = Vec::new();
        for r in rows {
            let (h, i, t) = r?;
            out.push((FaceKey { hash: hash_from_blob(h)?, face_index: i }, t));
        }
        Ok(out)
    }

    /// Lấy và XOÁ yêu thích/tag của một họ (dùng khi họ vừa tải xong: face thừa hưởng đúng một lần).
    pub fn take_family_marks(&mut self, source: &str, family_key: &str) -> Result<(bool, Vec<i64>), StoreError> {
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let fav = tx.execute("DELETE FROM u.family_favorites WHERE source=?1 AND family_key=?2", params![source, family_key])? > 0;
        let tags: Vec<i64> = {
            let mut st = tx.prepare("SELECT tag_id FROM u.family_tags WHERE source=?1 AND family_key=?2")?;
            st.query_map(params![source, family_key], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?
        };
        tx.execute("DELETE FROM u.family_tags WHERE source=?1 AND family_key=?2", params![source, family_key])?;
        tx.commit()?;
        Ok((fav, tags))
    }
}
