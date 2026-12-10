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
fn job_keeps_running_while_app_is_in_use_and_only_waits_when_paused_by_the_user() {
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    // cửa sổ đang focus và vừa có thao tác: job vẫn chạy (chỉ hạ QoS, nghỉ thêm mỗi face)
    st.activity.set_focused(true);
    st.activity.set_idle_for_test(Some(0.0));
    let dir = d.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures/roboto.ttf"), dir.join("roboto.ttf")).unwrap();
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(120)));
    let pending = || st.with_store(|s| Ok(s.traits_pending(TRAITS_VERSION, 1)?)).unwrap().len();
    let t = Instant::now();
    while pending() != 0 {
        assert!(t.elapsed() < Duration::from_secs(60), "job phải chạy dù app đang được dùng");
        std::thread::sleep(Duration::from_millis(50));
    }
    // người dùng bấm Tạm dừng: font mới không được đo cho tới khi tiếp tục
    app_lib::services::anatomy::set_user_paused_for_test(&st, true);
    std::fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures/open_sans.ttf"), dir.join("open_sans.ttf")).unwrap();
    sources::rescan_sources(&st, None).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(120)));
    std::thread::sleep(Duration::from_secs(3));
    assert_eq!(pending(), 1, "đã tạm dừng thì job phải chờ");
    app_lib::services::anatomy::set_user_paused_for_test(&st, false);
    let t = Instant::now();
    while pending() != 0 {
        assert!(t.elapsed() < Duration::from_secs(60), "job không chạy lại");
        std::thread::sleep(Duration::from_millis(100));
    }
}

#[test]
fn anatomy_facets_and_filter_expose_only_the_shipped_traits() {
    use app_lib::dto::library::{AnatomyFilterDto, FaceQueryDto, AnatomyGroupDto};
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
    assert_eq!(ids, ["a_storey", "apex_a", "apex_m", "apex_v", "apex_w", "cap_i_bars", "dot_shape", "figures_default", "four_top", "g_storey", "m_legs", "one_flag", "q_tail", "seven_bar", "zero_style"]);
    let count = |fs: &[app_lib::dto::analysis::AnatomyFacetDto], id: &str, code: &str| fs.iter().find(|f| f.trait_id == id).unwrap().values.iter().find(|v| v.code == code).unwrap().count;
    assert_eq!((count(&facets, "zero_style", "plain"), count(&facets, "zero_style", "not_applicable"), count(&facets, "zero_style", "slashed")), (1, 1, 0));
    assert_eq!((count(&facets, "q_tail", "outside"), count(&facets, "q_tail", "not_applicable")), (1, 1));
    // Roboto: a hai tầng, g một tầng; Dancing Script không áp dụng
    assert_eq!((count(&facets, "a_storey", "double"), count(&facets, "g_storey", "single"), count(&facets, "g_storey", "not_applicable")), (1, 1, 1));

    // đã đo xong: không còn face nào chờ
    assert!(facets.iter().all(|f| f.pending == 0), "{:?}", facets.iter().map(|f| f.pending).collect::<Vec<_>>());
    // đưa Roboto về trạng thái chờ đo (như sau khi tăng TRAITS_VERSION): vào `pending`, không lẫn vào `unknown`
    let roboto = st
        .with_store(|s| {
            let keys = s.face_family_keys()?;
            Ok(keys.into_iter().map(|(k, _)| k).find(|k| s.face_traits(k, TRAITS_VERSION).unwrap().iter().any(|t| t.id == "a_storey" && t.code.as_deref() == Some("double"))).unwrap())
        })
        .unwrap();
    let before: Vec<_> = facets.iter().map(|f| f.unknown).collect();
    let saved = st.with_store(|s| Ok(s.face_traits(&roboto, TRAITS_VERSION)?)).unwrap();
    st.with_store(|s| Ok(s.put_face_traits(&roboto, TRAITS_VERSION, &[])?)).unwrap();
    for group in [AnatomyGroupDto::Face, AnatomyGroupDto::Family] {
        let waiting = analysis::anatomy_facets(&st, &FaceQueryDto { anatomy_group: group, ..Default::default() }).unwrap();
        for (f, unknown) in waiting.iter().zip(&before) {
            assert_eq!(f.pending, 1, "{} {group:?}", f.trait_id);
            assert!(f.unknown <= *unknown, "face chờ đo không được tính là không rõ: {}", f.trait_id);
        }
        assert_eq!(count(&waiting, "a_storey", "double"), 0);
    }
    // đo lại để phần còn lại của test thấy đủ dữ liệu
    assert!(!saved.is_empty());
    app_lib::services::traits::run_pass(&st);
    assert!(analysis::anatomy_facets(&st, &FaceQueryDto::default()).unwrap().iter().all(|f| f.pending == 0));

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

#[test]
fn anatomy_facets_flag_beta_values_and_count_by_family() {
    use app_lib::dto::library::{AnatomyFilterDto, AnatomyGroupDto, FaceQueryDto};
    use app_lib::services::{analysis, library};
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = d.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    // ba kiểu Roboto = một family; Dancing Script = family thứ hai (script, không áp dụng)
    for n in ["roboto.ttf", "roboto_vf.ttf", "roboto_italic_vf.ttf", "dancing_script_vf.ttf"] {
        std::fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(n), dir.join(n)).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(120)));
    let t = Instant::now();
    while st.langs.is_running() || !st.with_store(|s| Ok(s.traits_pending(TRAITS_VERSION, 1)?)).unwrap().is_empty() {
        assert!(t.elapsed() < Duration::from_secs(60), "job không xong");
        std::thread::sleep(Duration::from_millis(100));
    }
    let value = |fs: &[app_lib::dto::analysis::AnatomyFacetDto], id: &str, code: &str| fs.iter().find(|f| f.trait_id == id).unwrap().values.iter().find(|v| v.code == code).unwrap().clone();
    let by_face = analysis::anatomy_facets(&st, &FaceQueryDto::default()).unwrap();
    // beta theo bảng held-out: dotted 15 mẫu, plain 161 mẫu đủ recall; not_applicable không phải lớp đo
    assert!(value(&by_face, "zero_style", "dotted").beta);
    assert!(!value(&by_face, "zero_style", "plain").beta);
    assert!(!value(&by_face, "zero_style", "not_applicable").beta);

    let family = |q: FaceQueryDto| FaceQueryDto { anatomy_group: AnatomyGroupDto::Family, ..q };
    let faces_of = |q: &FaceQueryDto| library::query_faces(&st, &FaceQueryDto { limit: 100, ..q.clone() }).unwrap();
    let all = faces_of(&FaceQueryDto::default());
    let roboto_faces = all.items.iter().filter(|r| r.family.starts_with("Roboto")).count() as u32;
    assert!(roboto_faces >= 2, "fixture phải có ≥ 2 kiểu Roboto: {roboto_faces}");
    let plain_faces = value(&by_face, "zero_style", "plain").count;
    assert!(plain_faces >= 2);
    let by_family = analysis::anatomy_facets(&st, &family(FaceQueryDto::default())).unwrap();
    // đếm theo family: các kiểu Roboto gộp thành 1; script là family thứ hai
    assert_eq!(value(&by_family, "zero_style", "plain").count, 1, "{by_family:?}");
    assert_eq!(value(&by_family, "zero_style", "not_applicable").count, 1);
    assert!(value(&by_family, "zero_style", "plain").beta == value(&by_face, "zero_style", "plain").beta);

    // lọc theo family: family có ≥ 1 kiểu khớp thì lấy cả family; không có kiểu nào khớp thì loại
    let plain = |g: AnatomyGroupDto| FaceQueryDto { anatomy: vec![AnatomyFilterDto { trait_id: "zero_style".into(), codes: vec!["plain".into()] }], anatomy_group: g, ..Default::default() };
    assert_eq!(faces_of(&plain(AnatomyGroupDto::Face)).total as u32, plain_faces);
    let fam = faces_of(&plain(AnatomyGroupDto::Family));
    assert_eq!(fam.total as u32, roboto_faces, "cả family Roboto");
    assert!(fam.items.iter().all(|r| r.family.starts_with("Roboto")));
    // facet của đặc trưng khác, khi đã lọc family: chỉ đếm family còn lại
    let narrowed = analysis::anatomy_facets(&st, &family(plain(AnatomyGroupDto::Family))).unwrap();
    assert_eq!(value(&narrowed, "zero_style", "not_applicable").count, 1, "bỏ bộ lọc của chính nó");
    assert_eq!(value(&narrowed, "four_top", "not_applicable").count, 0);
    // một kiểu Roboto mang giá trị khác: family vẫn tính cả hai, lọc theo family lấy cả family
    let bytes = std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures/roboto.ttf")).unwrap();
    let key = FaceKey { hash: *blake3::hash(&bytes).as_bytes(), face_index: 0 };
    let slashed = fontatlas_core::anatomy2::TraitValue { id: "zero_style", code: Some("slashed"), num: None, quality: fontatlas_core::Quality::Measured, reason: None };
    st.with_store(|s| Ok(s.put_face_traits(&key, TRAITS_VERSION, &[slashed])?)).unwrap();
    let slashed_q = |g| FaceQueryDto { anatomy: vec![AnatomyFilterDto { trait_id: "zero_style".into(), codes: vec!["slashed".into()] }], anatomy_group: g, ..Default::default() };
    assert_eq!(faces_of(&slashed_q(AnatomyGroupDto::Face)).total, 1);
    let fam = faces_of(&slashed_q(AnatomyGroupDto::Family));
    assert_eq!(fam.total as u32, roboto_faces, "một kiểu khớp thì lấy cả family Roboto");
    assert!(fam.items.iter().all(|r| r.family.starts_with("Roboto")));
    let mixed = analysis::anatomy_facets(&st, &family(FaceQueryDto::default())).unwrap();
    assert_eq!((value(&mixed, "zero_style", "slashed").count, value(&mixed, "zero_style", "plain").count, value(&mixed, "zero_style", "not_applicable").count), (1, 1, 1));
    assert_eq!(mixed.iter().find(|f| f.trait_id == "zero_style").unwrap().unknown, 0);
    let by_face = analysis::anatomy_facets(&st, &FaceQueryDto::default()).unwrap();
    assert_eq!((value(&by_face, "zero_style", "slashed").count, value(&by_face, "zero_style", "plain").count), (1, plain_faces - 1));
    // kiểu thiếu giá trị: family đó cũng tính vào "unknown" (≥ 1 kiểu chưa biết)
    let key2 = FaceKey { hash: *blake3::hash(&std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures/roboto_vf.ttf")).unwrap()).as_bytes(), face_index: 0 };
    // một dòng "không đọc được" (không xoá hết, để job nền không đo lại)
    let failed = fontatlas_core::anatomy2::TraitValue { id: "zero_style", code: None, num: None, quality: fontatlas_core::Quality::Measured, reason: Some("missing_glyph") };
    st.with_store(|s| Ok(s.put_face_traits(&key2, TRAITS_VERSION, &[failed])?)).unwrap();
    let unk = analysis::anatomy_facets(&st, &family(FaceQueryDto::default())).unwrap();
    assert_eq!(unk.iter().find(|f| f.trait_id == "zero_style").unwrap().unknown, 1, "{unk:?}");
}

/// Job nền ghi bằng kết nối khác trong lúc đếm: mỗi face phải là "chờ đo" HOẶC có giá trị, không bao giờ lọt thành `unknown`.
#[test]
fn anatomy_facets_reads_values_and_pending_from_one_snapshot() {
    use app_lib::dto::library::FaceQueryDto;
    use fontatlas_core::anatomy2::{SHIPPED, TraitValue};
    use std::sync::atomic::{AtomicBool, Ordering};
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    // job nền đứng chờ: chỉ luồng ghi của test đụng face_traits
    app_lib::services::anatomy::set_user_paused_for_test(&st, true);
    let dir = d.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    for n in ["roboto.ttf", "dancing_script_vf.ttf"] {
        std::fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(n), dir.join(n)).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(120)));
    let keys: Vec<FaceKey> = st.with_store(|s| Ok(s.traits_pending(TRAITS_VERSION, 10)?)).unwrap().into_iter().map(|p| p.key).collect();
    assert_eq!(keys.len(), 2);
    let rows: Vec<TraitValue> = SHIPPED
        .iter()
        .map(|(id, codes)| TraitValue { id, code: Some(codes[0]), num: None, quality: fontatlas_core::Quality::Measured, reason: None })
        .collect();
    let writer = fontatlas_store::Store::open_library_only(&st.dirs.data).unwrap();
    for k in &keys {
        writer.put_face_traits(k, TRAITS_VERSION, &rows).unwrap();
    }
    let stop = AtomicBool::new(false);
    std::thread::scope(|scope| {
        let (stop, keys, rows) = (&stop, &keys, &rows);
        scope.spawn(move || {
            while !stop.load(Ordering::Relaxed) {
                for k in keys {
                    writer.put_face_traits(k, TRAITS_VERSION, &[]).unwrap();
                    std::thread::sleep(Duration::from_micros(300));
                    writer.put_face_traits(k, TRAITS_VERSION, rows).unwrap();
                    std::thread::sleep(Duration::from_micros(300));
                }
            }
        });
        let torn = (0..1500).find_map(|i| {
            let facets = app_lib::services::analysis::anatomy_facets(&st, &FaceQueryDto::default()).unwrap();
            facets.iter().find(|f| f.unknown != 0 || f.values.iter().map(|v| v.count).sum::<u32>() + f.pending != 2).map(|f| (i, f.trait_id.clone(), f.unknown, f.pending))
        });
        stop.store(true, Ordering::Relaxed);
        assert_eq!(torn, None, "đọc lệch (lượt, đặc trưng, unknown, pending)");
    });
}
