//! Đệm thẻ họ sống tới khi dữ liệu đổi (không hết hạn theo giờ), và thấy cả thay đổi không đi qua `invalidate()`.
//! MỘT test duy nhất: bộ đếm lượt dựng là của cả tiến trình.
use std::path::{Path, PathBuf};
use std::time::Duration;

use app_lib::dto::family_cards::*;
use app_lib::index_bundle::wait_rebuilt;
use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, family_cards, gf, sources};
use app_lib::state::{AppDirs, AppState};
use fontatlas_gfonts::catalog::{Catalog, Family};
use fontatlas_store::Store;

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name)
}

fn catalogue(name: &str) -> Catalog {
    let family = Family {
        family: name.into(),
        dir: "ofl/x".into(),
        category: "SERIF".into(),
        designers: vec![],
        license: "OFL".into(),
        date_added: None,
        axes: vec![],
        subsets: vec!["latin".into()],
        vietnamese: false,
        styles: vec![],
        files: vec![],
        license_file: None,
    };
    Catalog { schema_version: 1, repo_commit: "0".repeat(40), families: vec![family] }
}

#[test]
fn cache_lives_until_data_changes() {
    let td = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&td.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = td.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::copy(fixture("roboto.ttf"), dir.join("roboto.ttf")).unwrap();
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    let settle = || {
        assert!(st.scans.wait_idle(Duration::from_secs(60)));
        assert!(wait_rebuilt(&st, Duration::from_secs(60)));
        // chờ các luồng nền (độ phủ ngôn ngữ, giải phẫu) ghi xong
        let t = std::time::Instant::now();
        while st.langs.is_running() {
            assert!(t.elapsed() < Duration::from_secs(60), "luồng nền không dừng");
            std::thread::sleep(Duration::from_millis(50));
        }
    };
    settle();

    let cards = || family_cards::query_families(&st, &FamilyQueryDto::default()).unwrap().items;
    // mỗi thay đổi: lượt hỏi kế tiếp dựng lại ĐÚNG một lần, lượt sau dùng đệm
    let rebuilds = |what: &str, change: &dyn Fn()| {
        cards();
        let before = family_cards::builds();
        cards();
        assert_eq!(family_cards::builds(), before, "{what}: trước thay đổi phải trúng đệm");
        change();
        let out = cards();
        assert_eq!(family_cards::builds(), before + 1, "{what}: không dựng lại");
        cards();
        assert_eq!(family_cards::builds(), before + 1, "{what}: đệm mới không được giữ");
        out
    };

    cards();
    let before = family_cards::builds();
    std::thread::sleep(Duration::from_millis(2600));
    cards();
    assert_eq!(family_cards::builds(), before, "đệm phải sống qua hơn 2 s");

    // các ghi dưới đây đi thẳng xuống DB bằng kết nối riêng, KHÔNG gọi invalidate()
    let write = |sql: &str| {
        let (s, _) = Store::open(&st.dirs.data).unwrap();
        assert!(s.conn().execute(sql, []).unwrap() > 0, "{sql}");
    };
    let out = rebuilds("thư viện (quét ghi)", &|| write("UPDATE faces SET family_name = 'Renamed', family_key = 'renamed'"));
    assert!(out.iter().any(|c| c.family == "Renamed"));
    let out = rebuilds("yêu thích/tag (user.db)", &|| write("INSERT INTO u.favorites (hash, face_index, created_at) SELECT fi.hash, f.face_index, 0 FROM faces f JOIN files fi ON fi.file_id = f.file_id"));
    assert!(out.iter().any(|c| c.family == "Renamed" && c.is_favorite));
    let out = rebuilds("bật font", &|| write("INSERT INTO u.activation_state (hash, state, scope, method, updated_at) SELECT hash, 'active', 'session', 'fake', 0 FROM files"));
    assert!(out.iter().any(|c| c.availability == FamilyAvailabilityDto::Active));

    let out = rebuilds("danh mục Google", &|| gf::set_catalog_for_test(&st, catalogue("Catalog One")));
    assert!(out.iter().any(|c| c.family == "Catalog One"));
    let out = rebuilds("danh mục Google đổi", &|| gf::set_catalog_for_test(&st, catalogue("Catalog Two")));
    assert!(out.iter().any(|c| c.family == "Catalog Two") && out.iter().all(|c| c.family != "Catalog One"));

    rebuilds("quét thêm font", &|| {
        std::fs::copy(fixture("open_sans.ttf"), dir.join("open_sans.ttf")).unwrap();
        sources::rescan_sources(&st, None).unwrap();
        settle();
    });
    rebuilds("invalidate() trực tiếp", &family_cards::invalidate);

    // giao diện lưu trạng thái của chính nó vào user.db ngay khi người dùng thao tác: không đụng gì tới thẻ
    cards();
    let before = family_cards::builds();
    let (mut s, _) = Store::open(&st.dirs.data).unwrap();
    for (key, value) in [("ui.state", "{}"), ("ui.recent_views", "[]"), ("ui.sort", "x")] {
        s.set_setting(key, value).unwrap();
        cards();
        assert_eq!(family_cards::builds(), before, "{key}: cài đặt giao diện không được huỷ đệm");
    }
    // việc nền (độ phủ ngôn ngữ, giải phẫu) ghi liên tục vào library.db: bảng thẻ không đọc thì không huỷ đệm
    let before = family_cards::builds();
    write("UPDATE face_lang_state SET db_version = db_version || 'x'");
    cards();
    assert_eq!(family_cards::builds(), before, "ghi độ phủ ngôn ngữ không được huỷ đệm");
    rebuilds("cài đặt khác", &|| {
        let (mut s, _) = Store::open(&st.dirs.data).unwrap();
        s.set_setting("some_data_setting", "1").unwrap();
    });
    s.set_setting("ui.state", "{\"a\":1}").unwrap();

    // nhiều lượt hỏi cùng lúc khi đệm trống: chỉ MỘT lượt dựng, các lượt kia chờ rồi dùng chung
    family_cards::invalidate();
    let before = family_cards::builds();
    std::thread::scope(|sc| {
        for _ in 0..6 {
            sc.spawn(|| cards());
        }
    });
    assert_eq!(family_cards::builds(), before + 1, "không dựng song song");

    // làm ấm sau khi mở app: không ai hỏi mà đệm vẫn được dựng, lượt hỏi đầu trúng đệm
    family_cards::invalidate();
    let before = family_cards::builds();
    family_cards::warm_in_background(&st);
    let t = std::time::Instant::now();
    while family_cards::builds() == before {
        assert!(t.elapsed() < Duration::from_secs(10), "luồng làm ấm không dựng đệm");
        std::thread::sleep(Duration::from_millis(20));
    }
    cards();
    assert_eq!(family_cards::builds(), before + 1, "lượt hỏi đầu phải trúng đệm đã làm ấm");
}
