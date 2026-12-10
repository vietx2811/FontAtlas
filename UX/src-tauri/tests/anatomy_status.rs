//! Tiến độ job giải phẫu (pha, khay Tác vụ) và đặc trưng đã ship của một face (`get_face_traits`).
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use app_lib::dto::anatomy::*;
use app_lib::dto::library::*;
use app_lib::dto::tasks::TaskState;
use app_lib::index_bundle::wait_rebuilt;
use app_lib::services::activation::NoActivation;
use app_lib::services::{anatomy, boot, langs, sources};
use app_lib::state::{AppDirs, AppState};
use fontatlas_core::Quality;
use fontatlas_core::anatomy2::{NOT_APPLICABLE, SHIPPED, TRAITS_VERSION, TraitValue, is_beta};
use fontatlas_store::StoredTrait;

fn fixture(name: &str) -> std::path::PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name)
}

fn state(root: &Path) -> Arc<AppState> {
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = root.join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    for f in ["roboto.ttf", "open_sans.ttf", "playfair_display.ttf"] {
        std::fs::copy(fixture(f), dir.join(f)).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));
    st
}

fn until(what: &str, mut f: impl FnMut() -> bool) {
    let t = Instant::now();
    while !f() {
        assert!(t.elapsed() < Duration::from_secs(60), "quá hạn: {what}");
        std::thread::sleep(Duration::from_millis(50));
    }
}

fn row(id: &str, code: Option<&str>, quality: &str, reason: Option<&str>) -> StoredTrait {
    StoredTrait { id: id.into(), code: code.map(str::to_string), num: None, quality: quality.into(), reason: reason.map(str::to_string) }
}

#[test]
fn shipped_traits_keep_table_order_flag_beta_and_drop_foreign_codes() {
    assert_eq!(anatomy::shipped_traits(&[]).state, FaceTraitsStateDto::Pending);
    // một giá trị beta thật trong bảng
    let (beta_id, beta_code) = SHIPPED.iter().flat_map(|(id, codes)| codes.iter().map(move |c| (*id, *c))).find(|(id, c)| is_beta(id, c) && !matches!(*id, "a_storey" | "g_storey" | "zero_style")).expect("phải có ít nhất một giá trị beta");
    let stored = vec![
        row("zero_style", Some("zzz_unknown"), "measured", None), // mã ngoài bảng
        row(beta_id, Some(beta_code), "estimated", None),
        row("a_storey", Some(NOT_APPLICABLE), "measured", None),
        row("g_storey", None, "failed", Some("ambiguous")),
        row("not_shipped_trait", Some("x"), "measured", None),
    ];
    let t = anatomy::shipped_traits(&stored);
    assert_eq!(t.state, FaceTraitsStateDto::Ready);
    let ids: Vec<&str> = t.traits.iter().map(|x| x.id.as_str()).collect();
    let order: Vec<&str> = SHIPPED.iter().map(|(id, _)| *id).filter(|id| ids.contains(id)).collect();
    assert_eq!(ids, order, "thứ tự theo bảng SHIPPED, đặc trưng ngoài bảng bị bỏ");
    let get = |id: &str| t.traits.iter().find(|x| x.id == id).unwrap();
    assert_eq!(get("zero_style").code, None, "mã lạ không lọt ra ngoài");
    assert!(get(beta_id).is_beta && get(beta_id).quality == "estimated");
    assert_eq!(get("a_storey").code.as_deref(), Some(NOT_APPLICABLE));
    assert!(!get("a_storey").is_beta);
    assert_eq!((get("g_storey").code.clone(), get("g_storey").reason.as_deref(), get("g_storey").quality.as_str()), (None, Some("ambiguous"), "failed"));
    // face chỉ có dòng đánh dấu đã thử
    let u = anatomy::shipped_traits(&[row("unreadable", None, "failed", Some(NOT_APPLICABLE))]);
    assert_eq!((u.state, u.traits.len()), (FaceTraitsStateDto::Unreadable, 0));
}

#[test]
fn face_traits_reads_pending_ready_unreadable_and_rejects_a_bad_hash() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    st.activity.set_focused(true);
    st.activity.set_idle_for_test(Some(0.0)); // job nền đứng chờ: test tự ghi face_traits
    let keys: Vec<fontatlas_store::FaceKey> = st.with_store(|s| Ok(s.traits_pending(TRAITS_VERSION, 100)?)).unwrap().into_iter().map(|p| p.key).collect();
    assert!(keys.len() >= 3);
    let dto = |k: &fontatlas_store::FaceKey| FaceKeyDto { hash_hex: blake3::Hash::from(k.hash).to_hex().to_string(), face_index: k.face_index };

    assert_eq!(anatomy::face_traits(&st, &dto(&keys[0])).unwrap().state, FaceTraitsStateDto::Pending);

    let w = fontatlas_store::Store::open_library_only(&st.dirs.data).unwrap();
    let vals = [TraitValue { id: "a_storey", code: Some("double"), num: Some(0.5), quality: Quality::Measured, reason: None }];
    w.put_face_traits(&keys[0], TRAITS_VERSION, &vals).unwrap();
    let r = anatomy::face_traits(&st, &dto(&keys[0])).unwrap();
    assert_eq!(r.state, FaceTraitsStateDto::Ready);
    assert_eq!((r.traits[0].id.as_str(), r.traits[0].code.as_deref(), r.traits[0].num, r.traits[0].quality.as_str()), ("a_storey", Some("double"), Some(0.5), "measured"));

    w.put_face_traits(&keys[1], TRAITS_VERSION, &[TraitValue { id: "unreadable", code: None, num: None, quality: Quality::Estimated, reason: Some(NOT_APPLICABLE) }]).unwrap();
    assert_eq!(anatomy::face_traits(&st, &dto(&keys[1])).unwrap().state, FaceTraitsStateDto::Unreadable);

    let bad = anatomy::face_traits(&st, &FaceKeyDto { hash_hex: "zz".into(), face_index: 0 }).unwrap_err();
    assert_eq!(bad.code, "invalid_arg");
}

#[test]
fn background_job_shows_langs_then_pauses_in_use_on_the_tray_then_finishes_clean() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    // người dùng đang dùng app: lượt đo đặc trưng phải nhường và HIỆN ra
    st.activity.set_focused(true);
    st.activity.set_idle_for_test(Some(0.0));
    langs::ensure_started(&st);
    until("nhường vì đang dùng", || anatomy::status(&st).unwrap().phase == AnatomyPhaseDto::PausedInUse);
    let s = anatomy::status(&st).unwrap();
    assert!(s.pending > 0 && s.total >= s.pending, "{s:?}");
    let tasks = st.tasks.list().tasks;
    let t = tasks.iter().find(|t| t.title_key == "task.anatomy.traits").expect("việc trên khay");
    assert_eq!(t.state, TaskState::Paused);
    assert_eq!(t.total, Some(s.total));
    assert_eq!(serde_json::to_value(&t.title_args).unwrap()["why"], "inUse");
    assert!(!t.cancellable);

    // nhàn rỗi: tiếp tục, đo xong, khay trống, trạng thái Idle
    st.activity.set_idle_for_test(Some(1000.0));
    until("xong", || anatomy::status(&st).unwrap().phase == AnatomyPhaseDto::Idle && st.tasks.list().tasks.is_empty());
    let s = anatomy::status(&st).unwrap();
    assert_eq!(s.pending, 0);
    assert!(s.total >= 3);
}
