//! Bộ đếm thay đổi cho dữ liệu thẻ: trigger trên các bảng mà thẻ đọc tăng một số trong `card_rev` (mỗi file DB
//! một hàng). Người đọc so hai số thay vì băm lại toàn bộ các bảng sau mỗi lần ghi.

use rusqlite::{Connection, OptionalExtension};

use crate::{Store, StoreError};

/// Bảng library.db mà thẻ đọc. Bảng việc nền ghi liên tục (độ phủ ngôn ngữ, giải phẫu, embedding) KHÔNG ở đây.
pub const CARD_LIBRARY_TABLES: &[&str] = &["files", "file_locations", "faces", "analyses", "gf_face_tags"];
/// user.db: mọi bảng TRỪ những thứ không vào thẻ; bảng thêm sau này tự được tính.
const USER_IGNORED: &[&str] = &["recent_faces", "ai_log", "ai_share_log", "card_rev"];

/// Cột mà lượt quét/đối soát lúc mở app ghi lại dù không có gì đổi; thẻ không đọc.
const VOLATILE: &[(&str, &[&str])] = &[("file_locations", &["last_seen_at", "scan_gen"]), ("activation_state", &["verified_at", "updated_at"])];

fn quoted(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

/// Câu CREATE TRIGGER mong muốn. UPDATE chỉ tính khi có cột thật sự đổi (ghi lại y nguyên không huỷ đệm).
fn trigger_sql(conn: &Connection, schema: &str, table: &str, op: &str) -> rusqlite::Result<(String, String)> {
    let name = format!("card_rev_{table}_{}", op.to_ascii_lowercase());
    let columns: Vec<String> = conn
        .prepare("SELECT name FROM pragma_table_info(?1, ?2)")?
        .query_map([table, schema], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    let mut when: Vec<String> = Vec::new();
    if op == "UPDATE" {
        let changed = columns.iter().filter(|c| !VOLATILE.iter().any(|(t, cs)| *t == table && cs.contains(&c.as_str()))).map(|c| format!("old.{0} IS NOT new.{0}", quoted(c))).collect::<Vec<_>>();
        when.push(format!("({})", changed.join(" OR ")));
    }
    // cài đặt giao diện `ui.*` ghi ngay khi người dùng thao tác và không vào thẻ
    if table == "settings" {
        let row = if op == "DELETE" { "old" } else { "new" };
        when.push(format!("{row}.key NOT LIKE 'ui.%'"));
    }
    let when = if when.is_empty() { String::new() } else { format!(" WHEN {}", when.join(" AND ")) };
    let body = format!(
        "TRIGGER {name_q} AFTER {op} ON {table_q}{when} BEGIN UPDATE card_rev SET n = n + 1; END",
        name_q = quoted(&name),
        table_q = quoted(table),
    );
    Ok((name, body))
}

fn ensure_schema(conn: &Connection, schema: &str, tables: &[String]) -> rusqlite::Result<()> {
    conn.execute_batch(&format!(
        "CREATE TABLE IF NOT EXISTS {schema}.card_rev(id INTEGER PRIMARY KEY CHECK(id = 1), n INTEGER NOT NULL);"
    ))?;
    let seeded: bool = conn.query_row(&format!("SELECT EXISTS(SELECT 1 FROM {schema}.card_rev)"), [], |r| r.get(0))?;
    if !seeded {
        // số đầu ngẫu nhiên: DB dựng lại không trùng số của DB trước
        conn.execute(&format!("INSERT INTO {schema}.card_rev VALUES (1, abs(random() % 1000000000000))"), [])?;
    }
    for table in tables {
        for op in ["INSERT", "UPDATE", "DELETE"] {
            let (name, body) = trigger_sql(conn, schema, table, op)?;
            let have: Option<String> = conn
                .query_row(&format!("SELECT sql FROM {schema}.sqlite_master WHERE type = 'trigger' AND name = ?1"), [&name], |r| r.get(0))
                .optional()?;
            // SQLite lưu câu lệnh bỏ tiền tố schema; khác (bảng thêm cột) thì tạo lại
            if have.as_deref() == Some(format!("CREATE {body}").as_str()) {
                continue;
            }
            let create = body.replacen("TRIGGER ", &format!("TRIGGER {schema}."), 1);
            conn.execute_batch(&format!("DROP TRIGGER IF EXISTS {schema}.{}; CREATE {create};", quoted(&name)))?;
        }
    }
    Ok(())
}

/// Tạo bảng đếm và trigger còn thiếu (chỉ thêm; không đổi dữ liệu). Gọi sau khi migrate.
pub(crate) fn ensure(conn: &Connection) -> Result<(), StoreError> {
    let tx = conn.unchecked_transaction()?;
    let library: Vec<String> = CARD_LIBRARY_TABLES.iter().map(|t| t.to_string()).collect();
    ensure_schema(&tx, "main", &library)?;
    let user: Vec<String> = tx
        .prepare("SELECT name FROM u.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")?
        .query_map([], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<String>>>()?
        .into_iter()
        .filter(|t| !USER_IGNORED.contains(&t.as_str()))
        .collect();
    ensure_schema(&tx, "u", &user)?;
    tx.commit()?;
    Ok(())
}

impl Store {
    /// (số của library.db, số của user.db). Đổi khi và chỉ khi dữ liệu thẻ đọc đổi.
    pub fn card_revision(&self) -> Result<(i64, i64), StoreError> {
        let v = self
            .conn
            .prepare_cached("SELECT (SELECT n FROM main.card_rev), (SELECT n FROM u.card_rev)")?
            .query_row([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        Ok(v)
    }

    /// Dấu bền cho thẻ lưu đĩa: hai số của `card_revision`, `smart_rev` (kèm độ phủ ngôn ngữ, đặc trưng đo)
    /// và số face đã tính độ phủ (face không đạt ngôn ngữ nào chỉ ghi vào `face_lang_state`).
    pub fn card_marker(&self) -> Result<[i64; 5], StoreError> {
        let (library, user) = self.card_revision()?;
        let v = self
            .conn
            .prepare_cached(
                "SELECT (SELECT value FROM main.meta WHERE key = 'smart_epoch'), (SELECT value FROM main.meta WHERE key = 'smart_rev'),
                        (SELECT count(*) FROM main.face_lang_state)",
            )?
            .query_row([], |r| Ok([library, user, r.get(0)?, r.get(1)?, r.get(2)?]))?;
        Ok(v)
    }
}
