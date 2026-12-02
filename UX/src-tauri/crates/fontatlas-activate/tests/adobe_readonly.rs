//! Adobe Fonts chỉ đọc: file trong thư mục Creative Cloud (`…/Adobe/CoreSync/plugins/livetype`) không bao giờ được Font Atlas đăng ký,
//! kể cả preflight; font cùng thư viện nằm chỗ khác vẫn bật bình thường.
mod common;
use common::*;

use fontatlas_activate::{ConflictPolicy, FileOutcome, Scope, MANAGED_BY_ADOBE};
use fontatlas_store::{SourceKind, Store};
use std::sync::Mutex;

const LIBRE: &str = "libre_baskerville.ttf";

fn adobe_env() -> Env {
    let dir = tempfile::tempdir().unwrap();
    let fonts = dir.path().join("Adobe/CoreSync/plugins/livetype/.r");
    std::fs::create_dir_all(&fonts).unwrap();
    std::fs::copy(fixture(LIBRE), fonts.join(LIBRE)).unwrap();
    let (mut store, _) = Store::open(&dir.path().join("db")).unwrap();
    let source = store.add_source(SourceKind::Directory, "adobe", Some(&fonts)).unwrap();
    store.rescan_source(source).unwrap();
    Env { dir, store: Mutex::new(store), fonts, source }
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
