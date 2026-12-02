//! Adobe Fonts chỉ đọc: file trong thư mục Creative Cloud (`…/Adobe/CoreSync/plugins/livetype`) không bao giờ được Font Atlas đăng ký,
//! kể cả preflight; font cùng thư viện nằm chỗ khác vẫn bật bình thường.
mod common;
use common::*;

use fontatlas_activate::{ConflictPolicy, FileOutcome, Scope, MANAGED_BY_ADOBE};

const LIBRE: &str = "libre_baskerville.ttf";

/// Thư viện đã có sẵn một font nằm dưới livetype (vd. nhập bởi bản cũ, trước khi scanner chặn thư mục này).
fn adobe_env() -> Env {
    use fontatlas_store::{Analysis, IngestItem, ScannedFile};
    let env = env_with(&[]);
    let dir = env.dir.path().join("Adobe/CoreSync/plugins/livetype/r");
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join(LIBRE);
    std::fs::copy(fixture(LIBRE), &path).unwrap();
    let bytes = std::fs::read(&path).unwrap();
    let hash = *blake3::hash(&bytes).as_bytes();
    // phân tích bản fixture (analyze_path từ chối đường dẫn Adobe); thư viện cũ đã có sẵn dòng này
    let mut r = fontatlas_core::analyze_path(&fixture(LIBRE)).unwrap();
    r.hash_hex = blake3::hash(&bytes).to_hex().to_string();
    let item = IngestItem {
        source_id: env.source,
        file: ScannedFile { path: path.clone(), size: bytes.len() as u64, mtime_ns: 1, created_ns: None },
        hash,
        analysis: Analysis::Report(r),
    };
    env.store.lock().unwrap().ingest(vec![item], 1).unwrap();
    env
}

#[test]
fn adobe_managed_font_is_never_registered() {
    let env = adobe_env();
    let svc = service(&env);
    let k = key_of(&env, LIBRE);
    let rep = svc.activate_faces(&env.store, &[k], Some(Scope::Session), ConflictPolicy::Proceed, &mut no_progress()).unwrap();
    assert!(matches!(&rep.results[0].outcome, FileOutcome::Failed { code, .. } if code == MANAGED_BY_ADOBE), "{:?}", rep.results[0].outcome);
    assert!(env.store.lock().unwrap().activation_row(&k.hash).unwrap().is_none(), "không ghi dòng kích hoạt");
    let pre = svc.preflight(&env.store, &[k]).unwrap();
    assert!(matches!(&pre.results[0].outcome, FileOutcome::Failed { code, .. } if code == MANAGED_BY_ADOBE));
}

#[test]
fn auto_activation_also_refuses_adobe_files() {
    let env = adobe_env();
    let svc = service(&env);
    let k = key_of(&env, LIBRE);
    let rep = svc.activate_auto(&env.store, &[k], fontatlas_store::AutoApp::Illustrator).unwrap();
    assert!(matches!(&rep.results[0].outcome, FileOutcome::Failed { code, .. } if code == MANAGED_BY_ADOBE));
}

#[cfg(unix)]
#[test]
fn adobe_file_is_never_opened_or_hashed_even_when_unreadable() {
    use std::os::unix::fs::PermissionsExt;
    let env = adobe_env();
    let svc = service(&env);
    let k = key_of(&env, LIBRE);
    let p = env.dir.path().join("Adobe/CoreSync/plugins/livetype/r").join(LIBRE);
    std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o000)).unwrap();
    // Nếu code mở/đọc file thì `fs::read` lỗi → outcome MissingFile; chặn trước khi đọc thì luôn là managed_by_adobe.
    let rep = svc.activate_faces(&env.store, &[k], Some(Scope::Session), ConflictPolicy::Proceed, &mut no_progress()).unwrap();
    std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o644)).unwrap();
    assert!(matches!(&rep.results[0].outcome, FileOutcome::Failed { code, .. } if code == MANAGED_BY_ADOBE), "{:?}", rep.results[0].outcome);
}
