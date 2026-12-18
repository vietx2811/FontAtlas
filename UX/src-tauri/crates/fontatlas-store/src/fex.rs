//! Nhập FontExplorer X: đọc bản chép của `FontDatabase.db` (file ngoài, không tin) và sổ nhập trong user.db để
//! chạy lại không tạo trùng, hoàn tác chỉ xoá đúng thứ lần nhập đã thêm.

use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::path::Path;

use rusqlite::{Connection, OpenFlags, OptionalExtension, params};
use unicode_normalization::UnicodeNormalization;

use crate::error::StoreError;
use crate::fold::vi_fold;
use crate::ingest::{FaceKey, hash_from_blob};
use crate::open::Store;

const MAX_FONTS: usize = 500_000;
const MAX_SETS: usize = 20_000;
const MAX_LINKS: usize = 2_000_000;
const MAX_TITLE: usize = 200;

/// Một face trong FEX, đủ để ghép và gắn tag.
#[derive(Debug, Clone)]
pub struct FexFont {
    pub container: i64,
    pub ps: String,
    pub family: String,
    pub style: String,
    /// 1..=5, 0 = không chấm.
    pub rating: u8,
    /// `fonts.labelColorID`, bằng 0 thì của `containers`; 0 = không nhãn.
    pub label: i64,
}

#[derive(Debug, Clone)]
pub struct FexSet {
    pub serial: i64,
    pub name: String,
    pub containers: Vec<i64>,
}

#[derive(Debug, Clone, Default)]
pub struct FexLibrary {
    pub fonts: Vec<FexFont>,
    /// Font Set cần tạo (chưa lọc Set rỗng).
    pub sets: Vec<FexSet>,
    /// Smart Set và Set có luật.
    pub smart: Vec<String>,
}

fn clip(s: Option<String>) -> String {
    s.unwrap_or_default().trim().chars().take(MAX_TITLE).collect::<String>().nfc().collect()
}

fn capped<T>(rows: impl Iterator<Item = rusqlite::Result<T>>, max: usize) -> Result<Vec<T>, StoreError> {
    let mut out = Vec::new();
    for r in rows {
        if out.len() >= max {
            return Err(StoreError::Invalid("FontDatabase quá lớn".into()));
        }
        out.push(r?);
    }
    Ok(out)
}

/// Đọc một BẢN CHÉP của FontDatabase.db. Chỉ chạy truy vấn cố định, chọn theo tên cột.
pub fn read_fex_db(copy: &Path) -> Result<FexLibrary, StoreError> {
    // READ_WRITE để đọc được WAL của bản chép; query_only chặn mọi lệnh ghi
    let c = Connection::open_with_flags(copy, OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX)?;
    c.execute_batch("PRAGMA trusted_schema = OFF; PRAGMA query_only = ON;")?;
    for t in ["sourceItems", "setContainers", "containers", "fonts"] {
        // chỉ nhận bảng thật, không nhận view dựng sẵn để đánh lừa
        let ok: bool = c.query_row("SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1)", [t], |r| r.get(0))?;
        if !ok {
            return Err(StoreError::Invalid(format!("không phải FontDatabase của FontExplorer X (thiếu bảng {t})")));
        }
    }
    let fonts = {
        let mut st = c.prepare(
            "SELECT f.containerID, f.psName, f.familyName, f.style, COALESCE(f.rating,0),
                    COALESCE(NULLIF(f.labelColorID,0), k.labelColorID, 0)
             FROM fonts f JOIN containers k ON k.containerID = f.containerID
             WHERE COALESCE(f.isBroken,0) = 0 AND COALESCE(k.isBroken,0) = 0",
        )?;
        let rows = st.query_map([], |r| {
            Ok(FexFont {
                container: r.get(0)?,
                ps: clip(r.get(1)?),
                family: clip(r.get(2)?),
                style: clip(r.get(3)?),
                rating: u8::try_from(r.get::<_, i64>(4)?).ok().filter(|v| *v <= 5).unwrap_or(0),
                label: r.get::<_, i64>(5)?.max(0),
            })
        })?;
        capped(rows, MAX_FONTS)?
    };
    // (serial, type, tiêu đề, cha, có luật)
    let items: Vec<(i64, i64, String, i64, bool)> = {
        let has_rules: bool =
            c.query_row("SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE type='table' AND name='smartGroupRules')", [], |r| r.get(0))?;
        let ruled = if has_rules { "s.serialID IN (SELECT serialID FROM smartGroupRules)" } else { "0" };
        let mut st = c.prepare(&format!(
            "SELECT s.serialID, s.type, s.title, COALESCE(s.parentSerialID,0), {ruled} FROM sourceItems s
             WHERE s.type IN (6,7,31,32,33) ORDER BY s.serialID"
        ))?;
        let rows = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, clip(r.get(2)?), r.get(3)?, r.get(4)?)))?;
        capped(rows, MAX_SETS)?
    };
    let mut links: BTreeMap<i64, Vec<i64>> = BTreeMap::new();
    {
        let mut st = c.prepare("SELECT serialID, containerID FROM setContainers WHERE serialID IS NOT NULL AND containerID IS NOT NULL")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))?;
        for (s, k) in capped(rows, MAX_LINKS)? {
            links.entry(s).or_default().push(k);
        }
    }

    let mut out = FexLibrary { fonts, ..Default::default() };
    let mut apps: BTreeMap<i64, (String, Vec<i64>, bool)> = BTreeMap::new(); // cha 31: (tên, thành viên gộp, có con đặt tên)
    for (serial, kind, title, _, ruled) in &items {
        if *kind == 31 && !*ruled {
            apps.insert(*serial, (title.clone(), links.get(serial).cloned().unwrap_or_default(), false));
        }
    }
    let name_or = |title: &str, serial: i64| if title.is_empty() { format!("FEX {serial}") } else { title.to_string() };
    for (serial, kind, title, parent, ruled) in &items {
        let members = || links.get(serial).cloned().unwrap_or_default();
        if *kind == 6 || *ruled {
            out.smart.push(name_or(title, *serial));
        } else if *kind == 7 {
            out.sets.push(FexSet { serial: *serial, name: name_or(title, *serial), containers: members() });
        } else if *kind == 32 || *kind == 33 {
            let Some(app) = apps.get_mut(parent) else { continue };
            if title.is_empty() {
                app.1.extend(members());
            } else {
                app.2 = true;
                let name = format!("{} · {title}", name_or(&app.0, *parent));
                out.sets.push(FexSet { serial: *serial, name, containers: members() });
            }
        }
    }
    for (serial, (title, members, named_child)) in apps {
        // cha không có thành viên riêng nhưng đã có con đặt tên thì không phải "Set rỗng"
        if !members.is_empty() || !named_child {
            out.sets.push(FexSet { serial, name: name_or(&title, serial), containers: members });
        }
    }
    out.sets.sort_by_key(|s| s.serial);
    Ok(out)
}

/// Một face trên máy, để ghép.
#[derive(Debug, Clone)]
pub struct FexCandidate {
    pub key: FaceKey,
    pub ps: String,
    pub family: String,
    pub style: String,
    pub on_disk: bool,
    pub in_library: bool,
    pub path: String,
}

#[derive(Debug, Clone, Copy)]
pub struct FexSource<'a> {
    pub hash: &'a str,
    pub path: &'a str,
}

#[derive(Debug, Clone)]
pub struct FexPlanSet {
    pub serial: i64,
    pub name: String,
    pub faces: Vec<FaceKey>,
}

#[derive(Debug, Clone, Default)]
pub struct FexPlan {
    pub sets: Vec<FexPlanSet>,
    /// (tên tag, face)
    pub tags: Vec<(String, FaceKey)>,
}

#[derive(Debug, Clone, Default)]
pub struct FexApplied {
    /// 0 = không thêm gì.
    pub import_id: i64,
    pub sets: Vec<String>,
    pub already: Vec<String>,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Default)]
pub struct FexUndone {
    pub removed: Vec<String>,
    pub edited: Vec<String>,
}

fn members_digest(c: &Connection, id: i64) -> Result<String, StoreError> {
    let mut st = c.prepare("SELECT hash, face_index FROM u.collection_items WHERE collection_id=?1 ORDER BY hash, face_index")?;
    let rows = st.query_map([id], |r| Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, u32>(1)?)))?;
    let mut h = blake3::Hasher::new();
    for r in rows {
        let (hash, face) = r?;
        h.update(&hash);
        h.update(&face.to_le_bytes());
    }
    Ok(h.finalize().to_hex().to_string())
}

/// Collection đã tạo cho `serial` ở lần nhập trước của cùng DB: cùng nội dung file, hoặc cùng đường dẫn và tiêu đề.
fn previous_set(c: &Connection, src: FexSource, serial: i64, name: &str) -> Result<bool, StoreError> {
    Ok(c.query_row(
        "SELECT EXISTS (SELECT 1 FROM u.fex_sets s JOIN u.fex_imports i USING(import_id)
          WHERE s.serial=?1 AND (i.db_hash=?2 OR (i.db_path=?3 AND s.fex_name=?4)))",
        params![serial, src.hash, src.path, name],
        |r| r.get(0),
    )?)
}

fn previous_tagging(c: &Connection, src: FexSource, key: &str, face: &FaceKey) -> Result<bool, StoreError> {
    Ok(c.query_row(
        "SELECT EXISTS (SELECT 1 FROM u.fex_taggings t JOIN u.fex_imports i USING(import_id)
          WHERE (i.db_hash=?1 OR i.db_path=?2) AND t.name_key=?3 AND t.hash=?4 AND t.face_index=?5)",
        params![src.hash, src.path, key, &face.hash[..], face.face_index],
        |r| r.get(0),
    )?)
}

impl Store {
    /// Mọi face trên máy có tên PostScript.
    pub fn fex_candidates(&self) -> Result<Vec<FexCandidate>, StoreError> {
        let mut st = self.conn.prepare(
            "SELECT f.hash, fa.face_index, fa.postscript_name, fa.family_name, COALESCE(fa.subfamily,''),
                    EXISTS (SELECT 1 FROM file_locations l WHERE l.file_id = f.file_id AND l.missing = 0),
                    EXISTS (SELECT 1 FROM file_locations l JOIN u.sources s ON s.source_id = l.source_id
                            WHERE l.file_id = f.file_id AND l.missing = 0 AND s.kind = 'library'),
                    COALESCE((SELECT min(l.path) FROM file_locations l WHERE l.file_id = f.file_id), '')
             FROM faces fa JOIN files f ON f.file_id = fa.file_id
             WHERE fa.postscript_name IS NOT NULL",
        )?;
        let rows = st.query_map([], |r| {
            Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, u32>(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?))
        })?;
        let mut out = Vec::new();
        for r in rows {
            let (hash, face_index, ps, family, style, on_disk, in_library, path) = r?;
            out.push(FexCandidate { key: FaceKey { hash: hash_from_blob(hash)?, face_index }, ps, family, style, on_disk, in_library, path });
        }
        Ok(out)
    }

    /// Tên các Set của `plan` đã nhập từ cùng DB trước đó.
    pub fn fex_already(&self, src: FexSource, plan: &FexPlan) -> Result<HashSet<i64>, StoreError> {
        let mut out = HashSet::new();
        for s in &plan.sets {
            if previous_set(&self.conn, src, s.serial, &s.name)? {
                out.insert(s.serial);
            }
        }
        Ok(out)
    }

    /// Áp kế hoạch trong một transaction và ghi sổ. Set đã nhập thì bỏ qua (không đè sửa đổi của người dùng);
    /// lượt gắn tag đã từng nhập thì không gắn lại.
    pub fn fex_apply(&mut self, src: FexSource, plan: &FexPlan, now_ms: i64) -> Result<FexApplied, StoreError> {
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        tx.execute("INSERT INTO u.fex_imports(db_hash, db_path, created_at) VALUES (?1,?2,?3)", params![src.hash, src.path, now_ms])?;
        let import_id = tx.last_insert_rowid();
        let mut out = FexApplied { import_id, ..Default::default() };
        let mut wrote = false;

        let mut taken: HashSet<String> = {
            let mut st = tx.prepare("SELECT name FROM u.collections")?;
            let names = st.query_map([], |r| r.get::<_, String>(0))?.collect::<rusqlite::Result<Vec<_>>>()?;
            names.iter().map(|n| vi_fold(n)).collect()
        };
        for s in &plan.sets {
            if previous_set(&tx, src, s.serial, &s.name)? {
                out.already.push(s.name.clone());
                continue;
            }
            let mut name = s.name.clone();
            let mut n = 2;
            while !taken.insert(vi_fold(&name)) {
                name = format!("{} ({n})", s.name);
                n += 1;
            }
            tx.execute("INSERT INTO u.collections(name,color,created_at,updated_at) VALUES (?1,NULL,?2,?2)", params![name, now_ms])?;
            let id = tx.last_insert_rowid();
            for k in &s.faces {
                tx.execute(
                    "INSERT OR IGNORE INTO u.collection_items(collection_id,hash,face_index,added_at) VALUES (?1,?2,?3,?4)",
                    params![id, &k.hash[..], k.face_index, now_ms],
                )?;
            }
            tx.execute(
                "INSERT INTO u.fex_sets(import_id, serial, fex_name, collection_id, name, members) VALUES (?1,?2,?3,?4,?5,?6)",
                params![import_id, s.serial, s.name, id, name, members_digest(&tx, id)?],
            )?;
            out.sets.push(name);
            wrote = true;
        }

        let mut used = BTreeSet::new();
        for (tag, face) in &plan.tags {
            let key = vi_fold(tag);
            if previous_tagging(&tx, src, &key, face)? {
                continue;
            }
            let existing: Option<i64> = tx.query_row("SELECT tag_id FROM u.tags WHERE name_key=?1", [&key], |r| r.get(0)).optional()?;
            let tag_id = match existing {
                Some(id) => id,
                None => {
                    tx.execute("INSERT INTO u.tags(name,name_key,created_at) VALUES (?1,?2,?3)", params![tag, key, now_ms])?;
                    let id = tx.last_insert_rowid();
                    tx.execute("INSERT INTO u.fex_tags(import_id, tag_id) VALUES (?1,?2)", params![import_id, id])?;
                    id
                }
            };
            let added = tx.execute(
                "INSERT OR IGNORE INTO u.face_tags(tag_id,hash,face_index,added_at) VALUES (?1,?2,?3,?4)",
                params![tag_id, &face.hash[..], face.face_index, now_ms],
            )?;
            if added > 0 {
                tx.execute(
                    "INSERT INTO u.fex_taggings(import_id, tag_id, name_key, hash, face_index) VALUES (?1,?2,?3,?4,?5)",
                    params![import_id, tag_id, key, &face.hash[..], face.face_index],
                )?;
                used.insert(tag.clone());
                wrote = true;
            }
        }
        out.tags = used.into_iter().collect();
        if wrote {
            tx.commit()?;
        } else {
            out.import_id = 0; // bỏ transaction: không để lại dòng sổ rỗng
        }
        Ok(out)
    }

    /// Id mọi Font Set do nhập FontExplorer X tạo (còn tồn tại).
    pub fn fex_set_ids(&self) -> Result<HashSet<i64>, StoreError> {
        let mut st = self.conn.prepare("SELECT collection_id FROM u.fex_sets")?;
        let ids = st.query_map([], |r| r.get(0))?.collect::<rusqlite::Result<HashSet<i64>>>()?;
        Ok(ids)
    }

    /// Các Font Set của lần nhập còn tồn tại (service tắt font của chúng trước khi hoàn tác).
    pub fn fex_import_sets(&self, import_id: i64) -> Result<Vec<i64>, StoreError> {
        let mut st = self.conn.prepare("SELECT collection_id FROM u.fex_sets WHERE import_id=?1")?;
        let ids = st.query_map([import_id], |r| r.get(0))?.collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(ids)
    }

    /// Xoá đúng những thứ lần nhập đã thêm. Tag do nó tạo mà người dùng đã gắn thêm chỗ khác thì giữ. Gọi lại
    /// lần nữa không làm gì.
    pub fn fex_undo(&mut self, import_id: i64) -> Result<FexUndone, StoreError> {
        let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let mut out = FexUndone::default();
        let sets: Vec<(i64, String, String, String)> = {
            let mut st = tx.prepare(
                "SELECT s.collection_id, s.name, s.members, c.name FROM u.fex_sets s JOIN u.collections c USING(collection_id)
                 WHERE s.import_id=?1 ORDER BY s.serial",
            )?;
            st.query_map([import_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?.collect::<rusqlite::Result<_>>()?
        };
        for (id, name, digest, current) in sets {
            if current != name || members_digest(&tx, id)? != digest {
                out.edited.push(current.clone());
            }
            tx.execute("DELETE FROM u.activation_reasons WHERE reason = ?1", [format!("collection:{id}")])?;
            tx.execute("DELETE FROM u.collections WHERE collection_id=?1", [id])?;
            out.removed.push(current);
        }
        tx.execute(
            "DELETE FROM u.face_tags WHERE (tag_id, hash, face_index) IN
               (SELECT tag_id, hash, face_index FROM u.fex_taggings WHERE import_id=?1)",
            [import_id],
        )?;
        tx.execute(
            "DELETE FROM u.tags WHERE tag_id IN (SELECT tag_id FROM u.fex_tags WHERE import_id=?1)
               AND NOT EXISTS (SELECT 1 FROM u.face_tags x WHERE x.tag_id = tags.tag_id)
               AND NOT EXISTS (SELECT 1 FROM u.family_tags y WHERE y.tag_id = tags.tag_id)",
            [import_id],
        )?;
        tx.execute("DELETE FROM u.fex_imports WHERE import_id=?1", [import_id])?;
        tx.commit()?;
        Ok(out)
    }
}
