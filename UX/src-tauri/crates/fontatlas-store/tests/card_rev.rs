mod common;
use common::*;
use fontatlas_store::Store;

fn rev(s: &Store) -> (i64, i64) {
    s.card_revision().unwrap()
}

#[test]
fn counter_moves_only_when_card_data_changes() {
    let d = tmp();
    let db = d.path().join("db");
    let s = open_store(&db);
    let run = |sql: &str| s.conn().execute(sql, []).unwrap();
    let start = rev(&s);
    let schemas = |s: &Store| -> (i64, i64) {
        let v = |sql: &str| s.conn().query_row(sql, [], |r| r.get(0)).unwrap();
        (v("PRAGMA main.schema_version"), v("PRAGMA u.schema_version"))
    };
    let schema = schemas(&s);
    let again = Store::open(&db).unwrap().0;
    assert_eq!(rev(&again), start, "mở lại không tăng số");
    assert_eq!(schemas(&again), schema, "mở lại không tạo lại trigger");

    // library.db
    run("INSERT INTO files(hash, size, container, num_faces, first_seen_at) VALUES (zeroblob(32), 1, 'sfnt', 1, 0)");
    let added = rev(&s);
    assert!(added.0 > start.0 && added.1 == start.1);
    run("UPDATE files SET size = 1");
    assert_eq!(rev(&s), added, "ghi lại y nguyên không tăng số");
    run("UPDATE files SET size = 2");
    assert!(rev(&s).0 > added.0);

    // tag Google Fonts quyết định class/tính cách của thẻ
    let before = rev(&s);
    run("INSERT INTO gf_face_tags(hash, face_index, path, score, exact) VALUES (zeroblob(32), 0, '/Feeling/Calm', 50, 1)");
    assert!(rev(&s).0 > before.0, "đồng bộ tag phải tăng số");

    // user.db
    let before = rev(&s);
    run("INSERT INTO u.sources(kind, name, created_at) VALUES ('directory', 'A', 0)");
    assert!(rev(&s).1 > before.1 && rev(&s).0 == before.0);

    let before = rev(&s);
    run("INSERT INTO u.settings(key, value) VALUES ('ui.state', '{}')");
    run("UPDATE u.settings SET value = 'x' WHERE key = 'ui.state'");
    run("DELETE FROM u.settings WHERE key = 'ui.state'");
    assert_eq!(rev(&s), before, "cài đặt giao diện không tính");
    run("INSERT INTO u.settings(key, value) VALUES ('other', '1')");
    assert!(rev(&s).1 > before.1);
}

#[test]
fn every_user_table_is_counted_or_ignored_on_purpose() {
    let d = tmp();
    let s = open_store(&d.path().join("db"));
    let missing: Vec<String> = s
        .conn()
        .prepare(
            "SELECT t.name FROM u.sqlite_master t WHERE t.type = 'table' AND t.name NOT LIKE 'sqlite_%'
             AND t.name NOT IN ('recent_faces', 'ai_log', 'ai_share_log', 'card_rev')
             AND (SELECT count(*) FROM u.sqlite_master g WHERE g.type = 'trigger' AND g.tbl_name = t.name AND g.name LIKE 'card_rev_%') <> 3",
        )
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    assert!(missing.is_empty(), "{missing:?}");
}
