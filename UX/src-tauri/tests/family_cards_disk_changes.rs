//! QA 1.0: sau mỗi loại thay đổi rồi mở lại app, thẻ đọc từ đĩa không được cũ. Chuẩn đối chiếu: dựng lại từ đầu.
//! MỘT test duy nhất: công tắc test và bộ đếm là của cả tiến trình.
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use app_lib::dto::family_cards::*;
use app_lib::dto::library::*;
use app_lib::index_bundle::wait_rebuilt;
use app_lib::services::{activation, boot, family_cards, library, sources};
use app_lib::state::{AppDirs, AppState};
use fontatlas_activate::{ActivationEngine, ActivationService, EngineError, FakeEngine, Scope};
use serde_json::Value;

struct Shared(Arc<FakeEngine>);
impl ActivationEngine for Shared {
    fn method(&self) -> &'static str { self.0.method() }
    fn register(&self, p: &Path, s: Scope) -> Result<(), EngineError> { self.0.register(p, s) }
    fn unregister(&self, p: &Path, s: Scope) -> Result<(), EngineError> { self.0.unregister(p, s) }
    fn available_postscript_names(&self) -> Result<HashSet<String>, EngineError> { self.0.available_postscript_names() }
    fn providers(&self, ps: &str) -> Result<Vec<PathBuf>, EngineError> { self.0.providers(ps) }
    fn postscript_names_in_file(&self, p: &Path) -> Result<Vec<String>, EngineError> { self.0.postscript_names_in_file(p) }
}

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name)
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

/// Mở app "mới": bộ nhớ đệm trống.
fn open(data: &Path, eng: &Arc<FakeEngine>) -> Arc<AppState> {
    family_cards::forget_memory_for_test();
    let st = AppState::new(AppDirs::under(data), Box::new(ActivationService::new(Shared(eng.clone()))));
    boot::run_boot(&st);
    settle(&st);
    st
}

fn cards(st: &Arc<AppState>) -> Vec<Value> {
    let page = family_cards::query_families(st, &FamilyQueryDto::default()).unwrap();
    page.items.iter().map(|c| serde_json::to_value(c).unwrap()).collect()
}

fn faces(st: &Arc<AppState>) -> Vec<FaceKeyDto> {
    library::query_faces(st, &FaceQueryDto { limit: 20, ..Default::default() })
        .unwrap()
        .items
        .iter()
        .map(|r| FaceKeyDto { hash_hex: r.hash_hex.clone(), face_index: r.face_index })
        .collect()
}

#[test]
fn reopening_after_each_change_never_shows_old_cards() {
    let td = tempfile::tempdir().unwrap();
    let data = td.path().join("data");
    let (a, b) = (td.path().join("Fonts"), td.path().join("More"));
    for (dir, names) in [(&a, ["roboto.ttf", "open_sans.ttf"].as_slice()), (&b, ["playfair_display.ttf"].as_slice())] {
        std::fs::create_dir_all(dir).unwrap();
        for f in names {
            std::fs::copy(fixture(f), dir.join(f)).unwrap();
        }
    }
    let file = data.join("cache").join("family-cards.json");
    let eng = Arc::new(FakeEngine::new());
    family_cards::stale_policy_for_test(Duration::ZERO, Duration::from_secs(3600), None);

    let st = open(&data, &eng);
    sources::add_source(&st, a.to_str().unwrap()).unwrap();
    settle(&st);
    let set = library::create_collection(&st, "Menu", None).unwrap();
    library::add_to_collection(&st, set.id, &faces(&st)[..1]).unwrap();
    drop(st);

    type Change<'a> = (&'static str, bool, Box<dyn Fn(&Arc<AppState>) + 'a>);
    let changes: Vec<Change<'_>> = vec![
        ("thêm font", true, Box::new(|st| { sources::add_source(st, b.to_str().unwrap()).unwrap(); })),
        ("yêu thích", true, Box::new(|st| library::set_favorite(st, &faces(st)[0], true).unwrap())),
        ("tag người dùng", true, Box::new(|st| {
            let tag = library::create_tag(st, "qa-tag").unwrap();
            library::tag_faces(st, tag.id, &faces(st)[..1]).unwrap();
        })),
        ("bật font", true, Box::new(|st| {
            let r = activation::activate(st, &faces(st)[..1], None, true, &mut |_| {}).unwrap();
            assert_eq!((r.changed, r.failed), (1, 0));
        })),
        ("đổi tên Font Set", false, Box::new(move |st| library::rename_collection(st, set.id, "Menu 2").unwrap())),
    ];

    for (name, visible, change) in &changes {
        // 1. lưu thẻ của trạng thái TRƯỚC thay đổi
        let st = open(&data, &eng);
        let before = cards(&st);
        family_cards::tick_for_test(&st).unwrap();
        assert!(file.exists(), "{name}: chưa lưu thẻ");
        // 2. thay đổi rồi đóng ngay, KHÔNG có nhịp nền nào lưu lại: tệp trên đĩa đang cũ
        change(&st);
        settle(&st);
        drop(st);
        // 3. mở lại
        let st = open(&data, &eng);
        let reopened = cards(&st);
        // 4. chuẩn: dựng từ đầu
        std::fs::remove_file(&file).ok();
        family_cards::forget_memory_for_test();
        let fresh = cards(&st);
        assert_eq!(reopened, fresh, "{name}: mở lại thấy thẻ cũ");
        if *visible {
            assert_ne!(before, fresh, "{name}: thay đổi không hiện trên thẻ, phép thử không nói gì");
        }
        eprintln!("QA {name}: khớp bản dựng mới; thẻ đổi = {}", before != fresh);
        // 5. lưu rồi mở lại lần nữa: dùng tệp, không dựng
        family_cards::tick_for_test(&st).unwrap();
        assert!(file.exists(), "{name}: chưa lưu thẻ mới");
        drop(st);
        let st = open(&data, &eng);
        let n = family_cards::builds();
        assert_eq!(cards(&st), fresh, "{name}: tệp đã lưu khác bản dựng");
        eprintln!("QA {name}: mở lại lần hai dựng thêm {} lượt", family_cards::builds() - n);
    }
}
