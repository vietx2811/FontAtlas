//! Dấu bền (`card_marker`) của thẻ lưu đĩa: MỌI bảng nuôi thẻ đổi (lúc app đóng) thì dấu đổi; mở lại và quét lại y nguyên thì không.
mod common;
use common::*;
use fontatlas_store::Store;
use std::path::Path;

fn hash(db: &Path) -> [i64; 5] {
    Store::open(db).unwrap().0.card_marker().unwrap()
}

/// Chèn một hàng giả vào bảng bất kỳ (bỏ CHECK/khoá ngoại): bảng thêm sau này tự được thử.
fn insert_row(s: &Store, schema: &str, table: &str, n: i64) {
    let columns: Vec<(String, String, bool, bool)> = s
        .conn()
        .prepare("SELECT name, type, \"notnull\", pk FROM pragma_table_info(?1, ?2)")
        .unwrap()
        .query_map([table, schema], |r| Ok((r.get(0)?, r.get(1)?, r.get::<_, i64>(2)? != 0, r.get::<_, i64>(3)? != 0)))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    let used: Vec<&(String, String, bool, bool)> = columns.iter().filter(|c| c.2 || c.3 || c.0 == "value" || c.0 == "name").collect();
    let names = used.iter().map(|c| format!("\"{}\"", c.0)).collect::<Vec<_>>().join(", ");
    let values = used
        .iter()
        .map(|c| match c.1.to_ascii_uppercase().as_str() {
            "INTEGER" => format!("{}", 987_000 + n),
            "REAL" => format!("{n}.5"),
            "BLOB" => "randomblob(32)".into(),
            _ => format!("'zz-{n}'"),
        })
        .collect::<Vec<_>>()
        .join(", ");
    s.conn().execute(&format!("INSERT INTO {schema}.\"{table}\" ({names}) VALUES ({values})"), []).unwrap_or_else(|e| panic!("{schema}.{table}: {e}"));
}

#[test]
fn every_card_source_changes_the_hash_after_reopen() {
    let d = tmp();
    let db = d.path().join("db");
    let s = open_store(&db);
    let user: Vec<String> = s
        .conn()
        .prepare("SELECT name FROM u.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('recent_faces', 'ai_log', 'ai_share_log', 'card_rev') ORDER BY name")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    drop(s);
    for t in ["sources", "collections", "tags", "settings"] {
        assert!(user.iter().any(|u| u == t), "thiếu bảng {t}: {user:?}");
    }
    let library = ["files", "file_locations", "faces", "analyses", "gf_face_tags", "face_langs", "face_lang_state"];
    let all = library.iter().map(|t| ("main", t.to_string())).chain(user.iter().map(|t| ("u", t.clone())));
    let mut last = hash(&db);
    assert_eq!(hash(&db), last, "mở lại không đổi dấu");
    for (n, (schema, table)) in all.enumerate() {
        let s = Store::open(&db).unwrap().0;
        s.conn().execute_batch("PRAGMA foreign_keys = OFF; PRAGMA ignore_check_constraints = ON;").unwrap();
        insert_row(&s, schema, &table, n as i64);
        drop(s);
        let now = hash(&db);
        assert_ne!(now, last, "{schema}.{table}: chèn không đổi dấu");
        last = now;
        // sửa tại chỗ rồi xoá cũng phải đổi
        let s = Store::open(&db).unwrap().0;
        s.conn().execute(&format!("DELETE FROM {schema}.\"{table}\" WHERE rowid = 0"), []).ok();
        drop(s);
    }

    let s = Store::open(&db).unwrap().0;
    let run = |sql: &str| assert!(s.conn().execute(sql, []).unwrap() > 0, "{sql}");
    // đổi tại chỗ
    for sql in ["UPDATE files SET size = size + 1", "UPDATE faces SET family_name = 'khac'", "UPDATE u.collections SET name = 'khac'", "UPDATE file_locations SET missing = 1 - missing"] {
        let before = s.card_marker().unwrap();
        run(sql);
        assert_ne!(s.card_marker().unwrap(), before, "{sql}");
    }
    // lượt quét lại và giao diện ghi: không đổi
    let before = s.card_marker().unwrap();
    run("UPDATE file_locations SET last_seen_at = last_seen_at + 1, scan_gen = scan_gen + 1");
    run("INSERT INTO u.settings(key, value) VALUES ('ui.state', '{}')");
    assert_eq!(s.card_marker().unwrap(), before);
    // lượt đối soát lúc mở app chỉ đóng dấu giờ kiểm lại lên font đang bật
    let before = s.card_marker().unwrap();
    run("UPDATE u.activation_state SET verified_at = 5, updated_at = updated_at + 1");
    assert_eq!(s.card_marker().unwrap(), before);
    // app ghi lại cài đặt y nguyên mỗi lần mở
    let mut s = s;
    s.set_setting("other.key", "1").unwrap();
    let before = s.card_marker().unwrap();
    s.set_setting("other.key", "1").unwrap();
    assert_eq!(s.card_marker().unwrap(), before);
    s.set_setting("other.key", "2").unwrap();
    assert_ne!(s.card_marker().unwrap(), before);
}
