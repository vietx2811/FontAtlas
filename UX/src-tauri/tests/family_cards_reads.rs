//! Đệm thẻ chỉ huỷ khi các bảng trong `CARD_LIBRARY_TABLES` đổi: bảng library.db nào truy vấn thẻ đọc mà không khai
//! thì thẻ sẽ hiện dữ liệu cũ. Test này ghi lại mọi bảng được đọc bằng sqlite authorizer.
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use app_lib::dto::family_cards::*;
use app_lib::index_bundle::wait_rebuilt;
use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, family_cards, sources};
use app_lib::state::{AppDirs, AppState};
use rusqlite::hooks::{AuthAction, AuthContext, Authorization};

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name)
}

type Reads = Arc<Mutex<BTreeSet<String>>>;

fn watch(conn: &rusqlite::Connection, reads: &Reads) {
    let reads = reads.clone();
    conn.flush_prepared_statement_cache();
    conn.authorizer(Some(move |c: AuthContext<'_>| {
        if let AuthAction::Read { table_name, .. } = c.action
            && c.database_name == Some("main")
        {
            reads.lock().unwrap().insert(table_name.to_string());
        }
        Authorization::Allow
    }));
}

/// Đọc khi dựng thẻ nhưng KHÔNG đổi nội dung thẻ: thêm vào đây phải giải thích vì sao.
/// `face_langs`, `face_lang_state`: chỉ để gắn `scripts`; việc nền ghi liên tục nên KHÔNG băm theo từng lần ghi: dấu đệm dùng
/// `LangSupervisor::cards_epoch` (thưa, tăng khi hết lượt hoặc mỗi 1000 face). Test `family_card_scripts` kiểm thẻ vẫn thấy `scripts`.
const NOT_IN_CARDS: &[&str] = &["face_langs", "face_lang_state"];

#[test]
fn every_library_table_the_cards_read_is_declared() {
    let td = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&td.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = td.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    for f in ["public_sans_vf.ttf", "roboto.ttf"] {
        std::fs::copy(fixture(f), dir.join(f)).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));

    let reads: Reads = Default::default();
    st.with_store(|s| {
        watch(s.conn(), &reads);
        Ok(())
    })
    .unwrap();
    st.with_user(|u| {
        watch(u.conn(), &reads);
        Ok(())
    })
    .unwrap();
    family_cards::invalidate();
    family_cards::query_families(&st, &FamilyQueryDto::default()).unwrap();

    let read = reads.lock().unwrap().clone();
    // chắc rằng đang quan sát đúng kết nối mà thẻ dùng
    for t in ["faces", "files", "analyses"] {
        assert!(read.contains(t), "không thấy đọc {t}: {read:?}");
    }
    let declared: BTreeSet<String> = family_cards::library_read_tables().iter().chain(NOT_IN_CARDS).map(|t| t.to_string()).collect();
    let missing: Vec<&String> = read.iter().filter(|t| !t.starts_with("sqlite_") && !declared.contains(*t)).collect();
    assert!(missing.is_empty(), "thẻ đọc bảng library.db chưa khai trong CARD_LIBRARY_TABLES: {missing:?}");
}
