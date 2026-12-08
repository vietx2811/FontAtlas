//! Số tầng a/g không được hiện cho font không có chữ thường thật (đọc từ số đo đã lưu, không cần phân tích lại).
use std::path::Path;
use std::sync::Arc;

use app_lib::dto::analysis::LangDto;
use app_lib::dto::library::FaceKeyDto;
use app_lib::services::activation::NoActivation;
use app_lib::services::{analysis, boot};
use app_lib::state::{AppDirs, AppState};
use fontatlas_store::SourceKind;

fn storeys(st: &Arc<AppState>, root: &Path, name: &str) -> Vec<(String, Option<String>, Option<f64>)> {
    let path = root.join(name);
    std::fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name), &path).unwrap();
    let id = st.with_user(|u| Ok(u.add_source(SourceKind::Loose, "Font lẻ", None)?)).unwrap();
    st.with_store(|s| Ok(s.import_files(id, std::slice::from_ref(&path))?)).unwrap();
    let key = st.with_store(|s| Ok(s.faces_at(&[path.to_string_lossy().into_owned()], &[])?)).unwrap()[0].1;
    app_lib::index_bundle::rebuild_index(st).unwrap();
    let d = analysis::get_face_light(st, &FaceKeyDto::from(&key), LangDto::En, None).unwrap();
    d.axes.into_iter().filter(|a| a.key.ends_with("_storeys")).map(|a| (a.quality, a.reason, a.raw_value)).collect()
}

#[test]
fn caps_only_and_script_faces_report_not_applicable_while_text_faces_keep_their_reading() {
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let roboto = storeys(&st, d.path(), "roboto.ttf");
    assert_eq!(roboto.iter().map(|x| x.2).collect::<Vec<_>>(), [Some(2.0), Some(1.0)], "{roboto:?}");
    for name in ["bebas_neue.ttf", "dancing_script_vf.ttf"] {
        let got = storeys(&st, d.path(), name);
        assert_eq!(got.len(), 2);
        for (quality, reason, raw) in got {
            assert_eq!((quality.as_str(), reason.as_deref(), raw), ("failed", Some("not_applicable"), None), "{name}");
        }
    }
}
