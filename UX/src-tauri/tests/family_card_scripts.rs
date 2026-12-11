//! Thẻ họ mang `scripts` (giao các face đã đo) và tự làm mới khi độ phủ ngôn ngữ vừa tính xong.
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use app_lib::dto::family_cards::*;
use app_lib::index_bundle::wait_rebuilt;
use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, family_cards, langs, sources};
use app_lib::state::{AppDirs, AppState};

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name)
}

#[test]
fn library_cards_carry_scripts_and_refresh_when_langs_finish() {
    let td = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&td.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = td.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    for f in ["roboto.ttf", "playfair_display.ttf"] {
        std::fs::copy(fixture(f), dir.join(f)).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));

    // chờ độ phủ ngôn ngữ tính xong rồi THẺ phải thấy (đệm thẻ không được giữ bản cũ không có scripts)
    langs::ensure_started(&st);
    let t = Instant::now();
    loop {
        let cards = family_cards::query_families(&st, &FamilyQueryDto::default()).unwrap().items;
        if cards.iter().all(|c| c.scripts.is_some()) && !cards.is_empty() {
            let roboto = cards.iter().find(|c| c.family.contains("Roboto")).unwrap();
            let s = roboto.scripts.as_ref().unwrap();
            assert!(s.contains(&"Latn".to_string()) && s.contains(&"Cyrl".to_string()) && s.contains(&"Grek".to_string()), "{s:?}");
            assert!(!s.contains(&"Arab".to_string()) && !s.contains(&"Thai".to_string()), "{s:?}");
            assert!(roboto.scripts_some.is_none(), "một face nên không có 'một số kiểu'");
            break;
        }
        assert!(t.elapsed() < Duration::from_secs(60), "thẻ không thấy scripts sau khi tính xong độ phủ");
        std::thread::sleep(Duration::from_millis(50));
    }
}
