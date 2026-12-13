//! Sau khi tăng `TRAITS_VERSION`: facet/bộ lọc/panel vẫn đọc số đo version trước cho mặt chưa đo lại (không trống), và đo lại
//! thì thay hàng cũ (số hàng không tăng theo mỗi lần bump).
use std::path::Path;
use std::time::{Duration, Instant};

use app_lib::dto::anatomy::FaceTraitsStateDto;
use app_lib::dto::library::*;
use app_lib::index_bundle::wait_rebuilt;
use app_lib::services::activation::NoActivation;
use app_lib::services::{analysis, anatomy, boot, langs, library, sources};
use app_lib::state::{AppDirs, AppState};
use fontatlas_core::anatomy2::{TRAITS_VERSION, TRAITS_VERSION_PREVIOUS};
use fontatlas_store::StoreError;

fn until(what: &str, mut f: impl FnMut() -> bool) {
    let t = Instant::now();
    while !f() {
        assert!(t.elapsed() < Duration::from_secs(60), "quá hạn: {what}");
        std::thread::sleep(Duration::from_millis(50));
    }
}

#[test]
fn old_traits_stay_visible_until_remeasured_and_are_replaced_not_piled_up() {
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = d.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    for f in ["roboto.ttf", "open_sans.ttf"] {
        std::fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(f), dir.join(f)).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));
    let measured = || st.with_store(|s| Ok(s.traits_progress(TRAITS_VERSION)?)).unwrap().0 == 0 && !st.langs.is_running();
    langs::ensure_started(&st);
    until("đo lần đầu", measured);

    let count = |version: Option<&str>| -> i64 {
        st.with_store(|s| {
            Ok(match version {
                Some(v) => s.conn().query_row("SELECT count(*) FROM face_traits WHERE traits_version = ?1", [v], |r| r.get(0)).map_err(StoreError::from)?,
                None => s.conn().query_row("SELECT count(*) FROM face_traits", [], |r| r.get(0)).map_err(StoreError::from)?,
            })
        })
        .unwrap()
    };
    let rows = count(None);
    assert!(rows > 0);
    let roboto = library::query_faces(&st, &FaceQueryDto { text: Some("Roboto".into()), ..Default::default() }).unwrap().items.remove(0);
    let key = FaceKeyDto { hash_hex: roboto.hash_hex.clone(), face_index: roboto.face_index };
    let code = anatomy::face_traits(&st, &key).unwrap().traits.iter().find(|t| t.id == "a_storey").unwrap().code.clone().unwrap();

    // như vừa cập nhật app: mọi số đo đang ở version trước, chưa mặt nào đo lại
    st.with_store(|s| {
        s.conn().execute("UPDATE face_traits SET traits_version = ?1", [TRAITS_VERSION_PREVIOUS]).map_err(StoreError::from)?;
        Ok(())
    })
    .unwrap();

    assert!(anatomy::status(&st).unwrap().pending > 0, "tiến độ vẫn báo còn mặt phải đo lại");
    let detail = anatomy::face_traits(&st, &key).unwrap();
    assert_eq!(detail.state, FaceTraitsStateDto::Ready);
    assert_eq!(detail.traits.iter().find(|t| t.id == "a_storey").unwrap().code.as_deref(), Some(code.as_str()));
    let q = FaceQueryDto { anatomy: vec![AnatomyFilterDto { trait_id: "a_storey".into(), codes: vec![code.clone()] }], ..Default::default() };
    assert!(library::query_faces(&st, &q).unwrap().items.iter().any(|r| r.hash_hex == key.hash_hex), "bộ lọc giải phẫu vẫn ra kết quả");
    let family = FaceQueryDto { anatomy_group: AnatomyGroupDto::Family, ..q.clone() };
    assert!(library::query_faces(&st, &family).unwrap().total > 0);
    let facets = analysis::anatomy_facets(&st, &FaceQueryDto::default()).unwrap();
    let a = facets.iter().find(|f| f.trait_id == "a_storey").unwrap();
    assert!(a.values.iter().any(|v| v.code == code && v.count > 0), "facet giữ số đếm: {a:?}");
    assert_eq!(a.pending, 0, "mặt đã có số đo (cũ) không tính là đang đo");

    // version cũ hơn nữa KHÔNG được đọc
    st.with_store(|s| {
        s.conn().execute("UPDATE face_traits SET traits_version = 'anatomy2-1'", []).map_err(StoreError::from)?;
        Ok(())
    })
    .unwrap();
    assert_eq!(anatomy::face_traits(&st, &key).unwrap().state, FaceTraitsStateDto::Pending);

    // đo lại: hàng cũ (kể cả rất cũ) bị thay, không chồng
    langs::ensure_started(&st);
    until("đo lại", measured);
    assert_eq!(count(Some(TRAITS_VERSION)), count(None), "không còn hàng version cũ");
    assert_eq!(count(None), rows, "số hàng không tăng sau bump");
}
