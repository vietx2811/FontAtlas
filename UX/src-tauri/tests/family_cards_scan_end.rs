//! Ngay sau khi quét xong, lượt hỏi đầu tiên không được chờ dựng lại thẻ: trả bản cũ, luồng nền dựng rồi báo
//! `CardsReady` để giao diện đọc lại. MỘT test duy nhất: công tắc test và bộ đếm là của cả tiến trình.
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering::SeqCst};
use std::time::{Duration, Instant};

use app_lib::dto::events::ScanEvent;
use app_lib::dto::family_cards::*;
use app_lib::index_bundle::wait_rebuilt;
use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, family_cards, sources};
use app_lib::state::{AppDirs, AppState};
use fontatlas_store::Store;

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name)
}

#[test]
fn first_query_after_a_scan_returns_at_once_and_cards_ready_follows() {
    let td = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&td.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = td.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::copy(fixture("roboto.ttf"), dir.join("roboto.ttf")).unwrap();
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));
    let t = Instant::now();
    while st.langs.is_running() || st.scans.status().running {
        assert!(t.elapsed() < Duration::from_secs(60), "luồng nền không dừng");
        std::thread::sleep(Duration::from_millis(50));
    }

    let ready = Arc::new(AtomicU32::new(0));
    let seen = ready.clone();
    st.hubs.scan.subscribe(Box::new(move |e| {
        if matches!(e, ScanEvent::CardsReady) {
            seen.fetch_add(1, SeqCst);
        }
    }));
    let has = |want: &str| family_cards::query_families(&st, &FamilyQueryDto::default()).unwrap().items.iter().any(|c| c.family == want);
    let rename = |to: &str| {
        let (s, _) = Store::open(&st.dirs.data).unwrap();
        let sql = format!("UPDATE faces SET family_name = '{to}', family_key = lower('{to}')");
        assert!(s.conn().execute(&sql, []).unwrap() > 0);
    };
    let never = Duration::from_secs(3600);

    // nhịp nền chạy tay: app thật có luồng làm ấm gọi nó mỗi 500 ms
    family_cards::stale_policy_for_test(Duration::ZERO, never, Some(true));
    family_cards::tick_for_test(&st).unwrap();
    has("Roboto");
    rename("Mid Scan");
    assert!(!has("Mid Scan"));

    // quét xong: lượt hỏi đầu KHÔNG dựng trên đường truy vấn
    family_cards::stale_policy_for_test(Duration::ZERO, never, Some(false));
    let before = family_cards::builds();
    assert!(!has("Mid Scan"));
    assert_eq!(family_cards::builds(), before);
    assert_eq!(ready.load(SeqCst), 0);

    // nhịp nền dựng một lần rồi báo sẵn sàng
    family_cards::tick_for_test(&st).unwrap();
    assert_eq!((family_cards::builds(), ready.load(SeqCst)), (before + 1, 1));
    assert!(has("Mid Scan"));
    family_cards::tick_for_test(&st).unwrap();
    assert_eq!((family_cards::builds(), ready.load(SeqCst)), (before + 1, 1));

    // đã lắng: trở lại luôn mới
    rename("Later");
    assert!(has("Later"));
}
