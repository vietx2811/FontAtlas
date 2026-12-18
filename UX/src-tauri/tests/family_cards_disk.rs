//! Thẻ đã dựng được lưu xuống thư mục cache: mở lại app trên cùng dữ liệu không dựng lại; dữ liệu đổi thì dựng.
//! MỘT test duy nhất: công tắc test và bộ đếm là của cả tiến trình.
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use app_lib::dto::family_cards::*;
use app_lib::index_bundle::wait_rebuilt;
use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, family_cards, sources};
use app_lib::state::{AppDirs, AppState};
use fontatlas_store::Store;

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name)
}

fn open(data: &Path) -> Arc<AppState> {
    let st = AppState::new(AppDirs::under(data), Box::new(NoActivation));
    boot::run_boot(&st);
    st
}

fn settle(st: &AppState) {
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(wait_rebuilt(st, Duration::from_secs(60)));
    let t = Instant::now();
    while st.langs.is_running() || st.scans.status().running {
        assert!(t.elapsed() < Duration::from_secs(60), "luồng nền không dừng");
        std::thread::sleep(Duration::from_millis(50));
    }
}

fn names(st: &AppState) -> Vec<(String, Option<String>, u32)> {
    let page = family_cards::query_families(st, &FamilyQueryDto::default()).unwrap();
    page.items.into_iter().map(|c| (c.family, c.class, c.style_count)).collect()
}

#[test]
fn cards_survive_a_restart_until_the_data_changes() {
    let td = tempfile::tempdir().unwrap();
    let data = td.path().join("data");
    let dir = td.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    for f in ["roboto.ttf", "open_sans.ttf"] {
        std::fs::copy(fixture(f), dir.join(f)).unwrap();
    }
    let file = data.join("cache").join("family-cards.json");
    // mọi lượt dựng tính là đắt để được lưu
    family_cards::stale_policy_for_test(Duration::ZERO, Duration::from_secs(3600), None);

    let st = open(&data);
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    settle(&st);
    let first = names(&st);
    family_cards::tick_for_test(&st).unwrap();
    assert!(file.exists(), "chưa lưu thẻ");
    drop(st);

    // "mở lại app": bộ nhớ trống
    family_cards::forget_memory_for_test();
    let st = open(&data);
    settle(&st);
    let before = family_cards::builds();
    assert_eq!(names(&st), first);
    assert_eq!(family_cards::builds(), before, "cùng dữ liệu không được dựng lại");

    // đổi trong phiên sau khi đã nạp: thấy ngay
    let rename = |to: &str| {
        let (s, _) = Store::open(&data).unwrap();
        let sql = format!("UPDATE faces SET family_name = '{to}', family_key = lower('{to}') WHERE family_name LIKE 'Roboto%'");
        assert!(s.conn().execute(&sql, []).unwrap() > 0);
    };
    rename("Changed Live");
    assert!(names(&st).iter().any(|c| c.0 == "Changed Live"));
    drop(st);

    // đổi khi app đóng: tệp cũ bị bỏ
    let (s, _) = Store::open(&data).unwrap();
    s.conn().execute("UPDATE faces SET family_name = 'Changed Closed', family_key = 'changed closed' WHERE family_name = 'Changed Live'", []).unwrap();
    drop(s);
    family_cards::forget_memory_for_test();
    let st = open(&data);
    settle(&st);
    assert!(names(&st).iter().any(|c| c.0 == "Changed Closed"));
    family_cards::tick_for_test(&st).unwrap();
    drop(st);

    // tệp hỏng: dựng lại, không lỗi
    std::fs::write(&file, b"{ hong").unwrap();
    family_cards::forget_memory_for_test();
    let st = open(&data);
    settle(&st);
    let before = family_cards::builds();
    assert!(names(&st).iter().any(|c| c.0 == "Changed Closed"));
    assert_eq!(family_cards::builds(), before + 1);
}
