//! Job nền anatomy2: quét xong thì mọi face có đặc trưng; script không đo hình dạng.
use std::path::Path;
use std::time::{Duration, Instant};

use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, sources};
use app_lib::state::{AppDirs, AppState};
use fontatlas_core::anatomy2::TRAITS_VERSION;
use fontatlas_store::FaceKey;

#[test]
fn scan_then_background_job_fills_face_traits_and_gates_scripts() {
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = d.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    let fx = |n: &str| std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(n);
    for n in ["roboto.ttf", "dancing_script_vf.ttf"] {
        std::fs::copy(fx(n), dir.join(n)).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(120)));
    let t = Instant::now();
    while st.langs.is_running() || !st.with_store(|s| Ok(s.traits_pending(TRAITS_VERSION, 1)?)).unwrap().is_empty() {
        assert!(t.elapsed() < Duration::from_secs(60), "job không xong");
        std::thread::sleep(Duration::from_millis(100));
    }
    let traits = |n: &str| {
        let bytes = std::fs::read(fx(n)).unwrap();
        let key = FaceKey { hash: *blake3::hash(&bytes).as_bytes(), face_index: 0 };
        st.with_store(|s| Ok(s.face_traits(&key, TRAITS_VERSION)?)).unwrap()
    };
    let roboto = traits("roboto.ttf");
    assert!(roboto.iter().any(|x| x.id == "zero_style" && x.code.as_deref() == Some("plain")), "{roboto:?}");
    let script = traits("dancing_script_vf.ttf");
    assert!(script.iter().any(|x| x.id == "zero_style" && x.reason.as_deref() == Some("not_applicable")), "{script:?}");
}

#[test]
fn job_pauses_while_app_is_in_use_and_resumes_when_idle() {
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    // cửa sổ đang focus và vừa có thao tác
    st.activity.set_focused(true);
    st.activity.set_idle_for_test(Some(0.0));
    let dir = d.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures/roboto.ttf"), dir.join("roboto.ttf")).unwrap();
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(120)));
    std::thread::sleep(Duration::from_secs(3));
    let pending = || st.with_store(|s| Ok(s.traits_pending(TRAITS_VERSION, 1)?)).unwrap().len();
    assert_eq!(pending(), 1, "job phải chờ khi app đang được dùng");
    // người dùng ngừng thao tác
    st.activity.set_idle_for_test(Some(60.0));
    let t = Instant::now();
    while pending() != 0 {
        assert!(t.elapsed() < Duration::from_secs(60), "job không chạy lại");
        std::thread::sleep(Duration::from_millis(100));
    }
}

#[test]
fn anatomy_facets_and_filter_expose_only_the_shipped_traits() {
    use app_lib::dto::library::{AnatomyFilterDto, FaceQueryDto};
    use app_lib::services::{analysis, library};
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = d.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    for n in ["roboto.ttf", "dancing_script_vf.ttf"] {
        std::fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(n), dir.join(n)).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(120)));
    let t = Instant::now();
    while st.langs.is_running() || !st.with_store(|s| Ok(s.traits_pending(TRAITS_VERSION, 1)?)).unwrap().is_empty() {
        assert!(t.elapsed() < Duration::from_secs(60), "job không xong");
        std::thread::sleep(Duration::from_millis(100));
    }
    let facets = analysis::anatomy_facets(&st, &FaceQueryDto::default()).unwrap();
    let ids: Vec<&str> = facets.iter().map(|f| f.trait_id.as_str()).collect();
    assert_eq!(ids, ["cap_i_bars", "dot_shape", "figures_default", "four_top", "m_legs", "one_flag", "seven_bar", "zero_style"]);
    let count = |fs: &[app_lib::dto::analysis::AnatomyFacetDto], id: &str, code: &str| fs.iter().find(|f| f.trait_id == id).unwrap().values.iter().find(|v| v.code == code).unwrap().count;
    assert_eq!((count(&facets, "zero_style", "plain"), count(&facets, "zero_style", "not_applicable"), count(&facets, "zero_style", "slashed")), (1, 1, 0));

    let filter = |id: &str, code: &str| FaceQueryDto { anatomy: vec![AnatomyFilterDto { trait_id: id.into(), codes: vec![code.into()] }], limit: 10, ..Default::default() };
    let total = |q: &FaceQueryDto| library::query_faces(&st, q).unwrap().total;
    assert_eq!(total(&filter("zero_style", "plain")), 1);
    assert_eq!(total(&filter("zero_style", "not_applicable")), 1);
    // chưa đạt gold: không lọc được (không trả cả thư viện)
    assert_eq!(total(&filter("vi_mark_collision", "none")), 0);
    // facet đếm kiểu faceted search: bỏ bộ lọc của chính nó, giữ bộ lọc khác
    let narrowed = analysis::anatomy_facets(&st, &filter("zero_style", "plain")).unwrap();
    assert_eq!(count(&narrowed, "zero_style", "not_applicable"), 1);
    assert_eq!(count(&narrowed, "four_top", "not_applicable"), 0);
}
