//! Mở dữ liệu cho tiến trình chỉ đọc bên ngoài (MCP): không ghi được bất cứ gì, lệch phiên bản thì báo lỗi rõ.
mod common;
use common::*;
use fontatlas_store::{Store, StoreError};

fn seeded() -> (tempfile::TempDir, std::path::PathBuf) {
    let d = tmp();
    // tên thư mục có ký tự đặc biệt của URI để chắc đường dẫn được mã hoá đúng
    let dir = d.path().join("db có # ? %");
    drop(open_store(&dir));
    (d, dir)
}

#[test]
fn strict_reader_reads_but_cannot_write_either_database() {
    let (_d, dir) = seeded();
    let s = Store::open_reader_strict(&dir).unwrap();
    assert!(s.conn().query_row("SELECT count(*) FROM faces", [], |r| r.get::<_, i64>(0)).is_ok());
    assert!(s.conn().query_row("SELECT count(*) FROM u.sources", [], |r| r.get::<_, i64>(0)).is_ok());
    // bảng tạm (truy vấn lọc theo danh sách font cần) vẫn dùng được
    s.conn().execute_batch("CREATE TEMP TABLE scope(face_id INTEGER); INSERT INTO temp.scope VALUES (1);").unwrap();
    // cả hai file mở mode=ro (không dựa vào query_only)
    assert!(s.conn().execute("UPDATE meta SET value = value", []).is_err(), "library.db phải chỉ đọc");
    assert!(s.conn().execute("CREATE TABLE u.x(a)", []).is_err(), "user.db phải chỉ đọc");
}

#[test]
fn strict_reader_rejects_missing_older_and_newer_schemas_without_creating_files() {
    let d = tmp();
    let empty = d.path().join("none");
    std::fs::create_dir_all(&empty).unwrap();
    assert!(matches!(Store::open_reader_strict(&empty), Err(StoreError::NotInitialized)));
    assert_eq!(std::fs::read_dir(&empty).unwrap().count(), 0, "không được tạo file");

    for (file, delta, code) in [("library.db", 1, "newer_schema"), ("library.db", -1, "outdated_schema"), ("user.db", 1, "newer_schema"), ("user.db", -1, "outdated_schema")] {
        let (_d, dir) = seeded();
        let c = rusqlite::Connection::open(dir.join(file)).unwrap();
        let v: i64 = c.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        c.execute_batch(&format!("PRAGMA user_version = {};", v + delta)).unwrap();
        drop(c);
        let e = Store::open_reader_strict(&dir).err().unwrap();
        assert_eq!(e.code(), code, "{file} {delta}: {e}");
    }
}
