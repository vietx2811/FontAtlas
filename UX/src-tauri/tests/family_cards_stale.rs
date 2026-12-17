//! Đang quét mà một lượt dựng thẻ đắt: trả bản cũ (không dựng lại theo từng file quét được),
//! làm mới nền theo nhịp thưa, quét xong dựng đúng một lần. Thao tác của người dùng luôn thấy ngay.
//! MỘT test duy nhất: bộ đếm lượt dựng và công tắc test là của cả tiến trình.
use std::path::{Path, PathBuf};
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

#[test]
fn scan_serves_old_cards_until_it_ends() {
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
    while st.langs.is_running() {
        assert!(t.elapsed() < Duration::from_secs(60), "luồng nền không dừng");
        std::thread::sleep(Duration::from_millis(50));
    }

    let names = || family_cards::query_families(&st, &FamilyQueryDto::default()).unwrap().items.into_iter().map(|c| c.family).collect::<Vec<_>>();
    let rename = |to: &str| {
        let (s, _) = Store::open(&st.dirs.data).unwrap();
        let sql = format!("UPDATE faces SET family_name = '{to}', family_key = lower('{to}')");
        assert!(s.conn().execute(&sql, []).unwrap() > 0);
    };
    let never = Duration::from_secs(3600);
    let has = |want: &str| names().iter().any(|f| f == want);
    names();

    // mọi lượt dựng tính là đắt, đang quét: bản cũ, không dựng lại
    family_cards::stale_policy_for_test(Duration::ZERO, never, Some(true));
    let before = family_cards::builds();
    rename("Mid Scan");
    assert!(!has("Mid Scan"));
    assert_eq!(family_cards::builds(), before, "đang quét không được dựng lại trên đường truy vấn");

    // quét xong: dựng đúng một lần, ngay lượt hỏi kế tiếp
    family_cards::stale_policy_for_test(Duration::ZERO, never, Some(false));
    assert!(has("Mid Scan"));
    names();
    assert_eq!(family_cards::builds(), before + 1);

    // thao tác của người dùng (app tự báo đổi) thấy ngay dù đang quét
    family_cards::stale_policy_for_test(Duration::ZERO, never, Some(true));
    rename("User Action");
    family_cards::invalidate();
    assert!(has("User Action"));

    // quét dài: tới nhịp thì làm mới ở luồng nền, lượt hỏi không phải chờ
    family_cards::warm_in_background(&st);
    family_cards::stale_policy_for_test(Duration::ZERO, Duration::ZERO, Some(true));
    let before = family_cards::builds();
    rename("Refreshed");
    assert!(!has("Refreshed"), "lượt hỏi này trả bản cũ");
    let t = Instant::now();
    while !has("Refreshed") {
        assert!(t.elapsed() < Duration::from_secs(20), "luồng nền không làm mới đệm");
        std::thread::sleep(Duration::from_millis(20));
    }
    assert!(family_cards::builds() > before);

    // dựng rẻ (thư viện nhỏ): luôn mới, kể cả đang quét
    family_cards::stale_policy_for_test(never, never, Some(true));
    rename("Small Library");
    assert!(has("Small Library"));
}
