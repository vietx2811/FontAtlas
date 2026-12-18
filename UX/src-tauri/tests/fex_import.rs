//! Nhập FontExplorer X → Font Sets và tags (kế hoạch spikes/core-engine/100-fex-import-plan.md).
//! Chỉ dùng dữ liệu tự dựng. `adapter` nối vào `services::fex_import`.
#[path = "common/fex.rs"]
mod fex;

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, library, sources};
use app_lib::state::{AppDirs, AppState};

/// Lớp nối giữa test và API thật. 02 chỉ cần sửa trong module này.
mod adapter {
    use super::*;
    use app_lib::services::fex_import;

    #[derive(Debug)]
    pub struct Report {
        /// Tên các Font Set sẽ tạo (preview) hoặc đã tạo (import).
        pub sets: Vec<String>,
        /// Set rỗng bị bỏ qua.
        pub skipped_empty: Vec<String>,
        /// Smart Set và Set có luật bị bỏ qua.
        pub skipped_smart: Vec<String>,
        /// Số lượt thành viên ghép được.
        pub matched: usize,
        /// Số face khác nhau ghép được.
        pub matched_fonts: usize,
        /// PostScript name của mục không ghép được.
        pub unmatched: Vec<String>,
        /// Mã để hoàn tác (rỗng ở preview).
        pub undo: String,
    }

    #[derive(Debug)]
    pub struct Undone {
        /// Set đã xoá.
        pub removed: Vec<String>,
        /// Trong số đó, Set người dùng đã sửa sau khi nhập.
        pub edited: Vec<String>,
    }

    fn report(r: app_lib::dto::fex::FexReportDto) -> Report {
        Report {
            sets: r.sets,
            skipped_empty: r.skipped_empty,
            skipped_smart: r.skipped_smart,
            matched: r.matched as usize,
            matched_fonts: r.matched_fonts as usize,
            unmatched: r.unmatched,
            undo: r.undo.unwrap_or_default(),
        }
    }

    pub fn preview(st: &Arc<AppState>, db: &Path) -> Result<Report, String> {
        fex_import::preview(st, db.to_str().unwrap()).map(report).map_err(|e| format!("{e:?}"))
    }

    pub fn import(st: &Arc<AppState>, db: &Path) -> Result<Report, String> {
        fex_import::import(st, db.to_str().unwrap()).map(report).map_err(|e| format!("{e:?}"))
    }

    pub fn undo(st: &Arc<AppState>, token: &str) -> Result<Undone, String> {
        let u = fex_import::undo(st, token).map_err(|e| format!("{e:?}"))?;
        Ok(Undone { removed: u.removed, edited: u.edited })
    }
}

fn code_of(st: &Arc<AppState>, db: &Path) -> String {
    app_lib::services::fex_import::preview(st, db.to_str().unwrap()).unwrap_err().code
}

fn setup(root: &Path, bulk: usize) -> Arc<AppState> {
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = root.join("Fonts");
    fex::write_library(&dir, bulk);
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(600)));
    st
}

fn fex_db(root: &Path, lib: &fex::Library) -> PathBuf {
    let path = root.join("FontDatabase.db");
    fex::write_fex_db(lib, &path);
    path
}

fn column(st: &Arc<AppState>, sql: &str) -> Vec<(String, String)> {
    st.with_user(|s| {
        let mut q = s.conn().prepare(sql).unwrap();
        let rows = q.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().collect::<Result<_, _>>().unwrap();
        Ok(rows)
    })
    .unwrap()
}

/// Những gì việc nhập được phép đổi (Set, thành viên, tag, gắn tag) và không được đổi (luật Smart Set, bật font).
#[derive(Debug, PartialEq)]
struct UserState {
    sets: BTreeMap<String, BTreeSet<String>>,
    tags: BTreeMap<String, BTreeSet<String>>,
    smart_rules: usize,
    activations: usize,
}

/// Mỗi face được ghi là "PostScript@hash" để phân biệt bản trùng.
fn user_state(st: &Arc<AppState>) -> UserState {
    let faces: BTreeMap<String, String> = {
        let q = app_lib::dto::library::FaceQueryDto { limit: 5000, ..Default::default() };
        let mut out = BTreeMap::new();
        for r in library::query_faces(st, &q).unwrap().items {
            out.insert(format!("{}:{}", r.hash_hex, r.face_index), r.family);
        }
        out
    };
    let group = |sql: &str| {
        let mut m: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        for (name, key) in column(st, sql) {
            let entry = m.entry(name).or_default();
            if !key.is_empty() {
                let family = faces.get(&key.to_lowercase()).cloned().unwrap_or_default();
                entry.insert(format!("{family}|{key}"));
            }
        }
        m
    };
    UserState {
        sets: group(
            "SELECT c.name, COALESCE(lower(hex(i.hash)) || ':' || i.face_index, '') FROM u.collections c LEFT JOIN u.collection_items i USING(collection_id)",
        ),
        tags: group("SELECT t.name, COALESCE(lower(hex(f.hash)) || ':' || f.face_index, '') FROM u.tags t LEFT JOIN u.face_tags f USING(tag_id)"),
        smart_rules: column(st, "SELECT CAST(collection_id AS TEXT), '' FROM u.smart_rules").len(),
        activations: column(st, "SELECT reason, '' FROM u.activation_reasons").len(),
    }
}

fn families(members: &BTreeSet<String>) -> Vec<String> {
    members.iter().map(|m| m.split('|').next().unwrap().to_string()).collect()
}

fn face(st: &Arc<AppState>, family: &str) -> app_lib::dto::library::FaceKeyDto {
    let q = app_lib::dto::library::FaceQueryDto { limit: 500, ..Default::default() };
    let r = library::query_faces(st, &q).unwrap().items.into_iter().find(|r| r.family == family).unwrap();
    app_lib::dto::library::FaceKeyDto { hash_hex: r.hash_hex, face_index: r.face_index }
}

/// Face theo họ và style.
fn face_by_style(st: &Arc<AppState>, family: &str, style: &str) -> app_lib::dto::library::FaceKeyDto {
    let q = app_lib::dto::library::FaceQueryDto { limit: 500, ..Default::default() };
    let r = library::query_faces(st, &q).unwrap().items.into_iter().find(|r| r.family == family && r.subfamily.as_deref() == Some(style)).unwrap();
    app_lib::dto::library::FaceKeyDto { hash_hex: r.hash_hex, face_index: r.face_index }
}

fn set_id(st: &Arc<AppState>, name: &str) -> i64 {
    library::list_collections(st).unwrap().into_iter().find(|c| c.name == name).unwrap().id
}

// --- Kiểm chính fixture: chạy ngay, không chờ ai ---

#[test]
fn synthetic_library_scans_with_chosen_names_and_skips_broken_files() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), 3);
    let q = app_lib::dto::library::FaceQueryDto { limit: 500, ..Default::default() };
    let rows = library::query_faces(&st, &q).unwrap().items;
    let count = |name: &str| rows.iter().filter(|r| r.family == name).count();
    assert_eq!(count("Fex Alpha"), 2);
    assert_eq!(count("Chữ Đẹp Việt"), 1);
    assert_eq!(count("Fex Twin"), 2, "hai file cùng PostScript, khác hash");
    assert_eq!(count("Fex Bulk 0002"), 1);
    assert_eq!(count(fex::GONE.0), 0);
    assert_eq!(rows.len(), fex::NAMED.len() + 1 + 3, "file hỏng không thành face");
}

#[test]
fn large_fex_database_follows_the_schema() {
    let d = tempfile::tempdir().unwrap();
    let db = fex_db(d.path(), &fex::sample(fex::BULK));
    let c = rusqlite::Connection::open_with_flags(&db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
    let n = |sql: &str| c.query_row(sql, [], |r| r.get::<_, i64>(0)).unwrap() as usize;
    assert!(n("SELECT count(*) FROM fonts") >= 2000);
    assert_eq!(n("SELECT count(*) FROM containers WHERE count = 2"), 1, "một file nhiều face");
    assert_eq!(n("SELECT count(*) FROM containers WHERE isBroken"), 1);
    assert_eq!(n("SELECT count(*) FROM sourceItems WHERE type IN (31,32,33)"), 4);
    assert_eq!(n("SELECT count(*) FROM sourceItems s WHERE type = 6 OR serialID IN (SELECT serialID FROM smartGroupRules)"), 2);
    assert_eq!(n("SELECT count(*) FROM setContainers WHERE containerID NOT IN (SELECT containerID FROM containers)"), 0);
}

// --- Hợp đồng nhập ---

#[test]
fn preview_reports_and_writes_nothing() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), 20);
    let db = fex_db(d.path(), &fex::sample(20));
    let before = user_state(&st);
    let source = std::fs::read(&db).unwrap();
    let r = adapter::preview(&st, &db).unwrap();
    // Khách A 2 + Tết 3 + Rất lớn 20 + InDesign 1
    assert_eq!(r.matched, 26);
    assert_eq!(r.unmatched, vec![fex::GONE.2.to_string()]);
    assert_eq!(r.sets.len(), 4);
    assert!(r.skipped_empty.iter().any(|s| s == "Set rỗng"));
    assert_eq!(r.skipped_smart.len(), 2);
    assert_eq!(user_state(&st), before);
    assert_eq!(std::fs::read(&db).unwrap(), source, "file nguồn chỉ được đọc");
}

#[test]
fn import_creates_font_sets_and_tags() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), 20);
    let db = fex_db(d.path(), &fex::sample(20));
    let r = adapter::import(&st, &db).unwrap();
    assert_eq!(r.skipped_smart.len(), 2, "Smart Set mặc định và Set có luật");
    let after = user_state(&st);
    let names: Vec<&str> = after.sets.keys().map(String::as_str).collect();
    assert_eq!(names, ["Dự án Tết – Đặc biệt", "InDesign · Poster", "Khách A", "Rất lớn"]);
    assert_eq!(families(&after.sets["Khách A"]), ["Fex Alpha", "Fex Alpha"]);
    assert_eq!(families(&after.sets["Dự án Tết – Đặc biệt"]), ["Chữ Đẹp Việt", "Fex Beta", "Fex Twin"], "bản trùng chỉ lấy một");
    assert_eq!(after.sets["Rất lớn"].len(), 20);
    assert_eq!(families(&after.tags["Rating 4"]), ["Fex Alpha"]);
    let labels: Vec<&str> = after.tags.keys().filter(|n| n.starts_with("Label ")).map(String::as_str).collect();
    assert_eq!(labels, ["Label 2", "Label 5"]);
    assert_eq!(families(&after.tags["Label 2"]), ["Fex Beta"], "fonts.labelColorID khác 0 thắng containers");
    assert_eq!(families(&after.tags["Label 5"]), ["Chữ Đẹp Việt"], "fonts = 0 thì lấy containers");
    assert!(!after.tags.contains_key("Rating 5"), "mục không ghép được thì không tạo tag");
    assert_eq!(after.smart_rules, 0, "không tạo Smart Set");
    assert_eq!(after.activations, 0, "không nhập trạng thái bật");
    let unique: BTreeSet<&str> = after.sets.values().chain(after.tags.values()).flatten().filter_map(|m| m.split('|').nth(1)).collect();
    assert_eq!(r.matched_fonts, unique.len(), "một face nằm ở nhiều Set/tag chỉ đếm một lần");
}

#[test]
fn import_never_merges_into_an_existing_set() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), 0);
    library::create_collection(&st, "Khách A", None).unwrap();
    let db = fex_db(d.path(), &fex::sample(0));
    adapter::import(&st, &db).unwrap();
    let after = user_state(&st);
    assert!(after.sets["Khách A"].is_empty(), "Set có sẵn giữ nguyên");
    assert!(after.sets.iter().any(|(n, m)| n != "Khách A" && n.starts_with("Khách A") && m.len() == 2), "Set mới có hậu tố");
}

#[test]
fn importing_the_same_file_twice_changes_nothing_more() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), 20);
    let db = fex_db(d.path(), &fex::sample(20));
    adapter::import(&st, &db).unwrap();
    let once = user_state(&st);
    adapter::import(&st, &db).unwrap();
    assert_eq!(user_state(&st), once);
}

/// Sổ nhập nhớ theo dấu vân tay DB + serialID, không theo tên.
#[test]
fn reimport_after_renaming_an_imported_set_creates_nothing() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), 0);
    let db = fex_db(d.path(), &fex::sample(0));
    adapter::import(&st, &db).unwrap();
    library::rename_collection(&st, set_id(&st, "Khách A"), "Khách B").unwrap();
    let renamed = user_state(&st);
    adapter::import(&st, &db).unwrap();
    assert_eq!(user_state(&st), renamed);
}

#[test]
fn undo_removes_only_what_the_import_added_and_keeps_existing_tags() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), 20);
    // tag trùng tên đã có sẵn, gắn trên một face mà việc nhập không đụng tới
    let tag = library::create_tag(&st, "Rating 4").unwrap().id;
    library::tag_faces(&st, tag, &[face(&st, "Fex Gamma")]).unwrap();
    library::create_collection(&st, "Khách A", None).unwrap();
    let before = user_state(&st);
    let db = fex_db(d.path(), &fex::sample(20));
    let r = adapter::import(&st, &db).unwrap();
    assert_eq!(families(&user_state(&st).tags["Rating 4"]).len(), 2);
    let u = adapter::undo(&st, &r.undo).unwrap();
    assert_eq!(u.removed.len(), 4);
    assert!(u.edited.is_empty());
    assert_eq!(user_state(&st), before);
    // nhập lại sau hoàn tác vẫn được
    adapter::import(&st, &db).unwrap();
    assert_ne!(user_state(&st), before);
}

#[test]
fn undo_keeps_a_tagging_the_user_already_had_on_the_same_face() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), 0);
    let tag = library::create_tag(&st, "Rating 4").unwrap().id;
    library::tag_faces(&st, tag, &[face_by_style(&st, "Fex Alpha", "Regular")]).unwrap();
    let before = user_state(&st);
    let db = fex_db(d.path(), &fex::sample(0));
    let r = adapter::import(&st, &db).unwrap();
    adapter::undo(&st, &r.undo).unwrap();
    assert_eq!(user_state(&st), before);
}

#[test]
fn undo_deletes_a_set_edited_after_import_and_reports_it() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), 20);
    let db = fex_db(d.path(), &fex::sample(20));
    let r = adapter::import(&st, &db).unwrap();
    library::add_to_collection(&st, set_id(&st, "Khách A"), &[face(&st, "Fex Gamma")]).unwrap();
    let u = adapter::undo(&st, &r.undo).unwrap();
    assert_eq!(u.edited, vec!["Khách A".to_string()]);
    assert!(user_state(&st).sets.is_empty());
}

#[test]
fn undo_twice_is_not_an_error() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), 0);
    let db = fex_db(d.path(), &fex::sample(0));
    let r = adapter::import(&st, &db).unwrap();
    adapter::undo(&st, &r.undo).unwrap();
    let once = user_state(&st);
    let again = adapter::undo(&st, &r.undo).unwrap();
    assert!(again.removed.is_empty());
    assert_eq!(user_state(&st), once);
}

#[test]
fn bad_input_is_an_error_and_writes_nothing() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), 0);
    let before = user_state(&st);
    let cases: [(&str, &[u8]); 3] = [("rong.db", b""), ("rac.db", &[7u8; 8192]), ("cut.db", b"SQLite format 3\0\x10\0")];
    for (name, bytes) in cases {
        let p = d.path().join(name);
        std::fs::write(&p, bytes).unwrap();
        assert!(adapter::preview(&st, &p).is_err(), "{name}");
        assert!(adapter::import(&st, &p).is_err(), "{name}");
    }
    assert!(adapter::import(&st, &d.path().join("khong-co.db")).is_err());
    // SQLite hợp lệ nhưng không phải của FEX
    assert_eq!(code_of(&st, &d.path().join("rac.db")), "not_fex_db");
    let other = d.path().join("khac.db");
    let c = rusqlite::Connection::open(&other).unwrap();
    c.execute_batch("CREATE TABLE ghi_chu(x TEXT); INSERT INTO ghi_chu VALUES ('a');").unwrap();
    drop(c);
    assert!(adapter::import(&st, &other).is_err());
    assert_eq!(code_of(&st, &other), "not_fex_db");
    assert_eq!(code_of(&st, &d.path().join("khong-co.db")), "not_found");
    assert_eq!(user_state(&st), before);
}

/// Dò DB của FEX dưới HOME (ở đây là thư mục tạm, không đụng ~/Library thật).
#[test]
fn detect_finds_only_a_real_fex_database_under_the_given_home() {
    use app_lib::services::fex_import;
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), 0);
    let home = d.path().join("home");
    assert!(fex_import::detect(&st, &home).is_none(), "không có gì thì null, không lỗi");
    let dir = home.join("Library/Application Support/Linotype/FontExplorer X");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("FontExplorer X.fexsdb"), [7u8; 4096]).unwrap();
    assert!(fex_import::detect(&st, &home).is_none(), "file rác đúng tên không được nhận");
    let db = dir.join("FontDatabase.db");
    fex::write_fex_db(&fex::sample(0), &db);
    let found = fex_import::detect(&st, &home).unwrap();
    assert_eq!(PathBuf::from(&found.path), db.canonicalize().unwrap());
    // số trong chính file FEX: Set có thành viên, và tag từ điểm sao/nhãn
    let preview = adapter::preview(&st, &db).unwrap();
    assert!(found.sets >= preview.sets.len() as u32 && found.tags > 0, "{found:?}");
}

/// Dấu để sidebar gom nhóm "FontExplorer X": theo id Set, không theo tên; mất cùng lúc hoàn tác.
#[test]
fn imported_sets_are_flagged_from_fex_and_the_flag_goes_with_undo() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), 0);
    library::create_collection(&st, "Của tôi", None).unwrap();
    let flags = || -> BTreeMap<String, bool> { library::list_collections(&st).unwrap().into_iter().map(|c| (c.name, c.from_fex)).collect() };
    assert_eq!(flags(), BTreeMap::from([("Của tôi".to_string(), false)]));
    let db = fex_db(d.path(), &fex::sample(0));
    let r = adapter::import(&st, &db).unwrap();
    let after = flags();
    assert!(!r.sets.is_empty() && !after["Của tôi"]);
    assert_eq!(after.values().filter(|f| **f).count(), r.sets.len());
    library::rename_collection(&st, set_id(&st, "Khách A"), "Đổi tên").unwrap();
    assert!(flags()["Đổi tên"], "đổi tên không làm mất dấu");
    adapter::undo(&st, &r.undo).unwrap();
    assert_eq!(flags(), BTreeMap::from([("Của tôi".to_string(), false)]));
}
