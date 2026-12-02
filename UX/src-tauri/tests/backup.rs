//! "Sao lưu dữ liệu": tạo/giữ KEEP bản, khôi phục xếp lệnh, chép gói Snapshots cũ sang Backups (chỉ thư mục tạm).
use std::sync::Arc;
use std::time::Duration;

use app_lib::services::activation::NoActivation;
use app_lib::services::{backup, boot, organized};
use app_lib::state::{AppDirs, AppState};

fn state(root: &std::path::Path) -> Arc<AppState> {
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    st
}

#[test]
fn backup_now_writes_under_data_backups_and_keeps_only_the_newest_few() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    assert!(backup::status(&st).unwrap().backups.is_empty());
    let mut last = None;
    for _ in 0..(backup::KEEP + 2) {
        last = Some(backup::now(&st).unwrap());
        std::thread::sleep(Duration::from_millis(5)); // id = ms: không trùng
    }
    let s = backup::status(&st).unwrap();
    assert!(d.path().join("data/Backups").is_dir() && !s.busy);
    assert_eq!(s.backups.len(), backup::KEEP);
    assert_eq!(s.backups.last().unwrap().id, last.unwrap().id, "giữ các bản mới nhất");
    assert!(s.backups.iter().all(|b| b.size_bytes > 0 && b.created_at > 0 && b.kind == "manual"));
}

#[test]
fn restore_stages_a_pending_restore_and_rejects_bad_ids() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let b = backup::now(&st).unwrap();
    assert_eq!(backup::restore(&st, "../x", &[]).unwrap_err().code, "invalid_arg");
    assert_eq!(backup::restore(&st, "123", &[]).unwrap_err().code, "not_found");
    let r = backup::restore(&st, &b.id, &[]).unwrap();
    assert!(r.restart_required);
    let safety = r.safety_id.expect("bản tự tạo ngay trước khi khôi phục");
    let list = backup::status(&st).unwrap().backups;
    assert_eq!(list.iter().find(|x| x.id == safety).unwrap().kind, "auto");
    assert_eq!(list.iter().find(|x| x.id == b.id).unwrap().kind, "manual");
    assert!(organized::pack_restore_pending(&st).unwrap().path.ends_with(&b.id));
}

#[test]
fn old_organized_snapshots_are_copied_once_and_the_originals_stay() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let root = d.path().join("OrgRoot");
    let snap = root.join("Snapshots/1700000000000");
    st.with_store(|s| {
        s.export_pack(&snap)?;
        Ok(())
    })
    .unwrap();
    st.with_user(|u| Ok(u.set_setting(organized::SETTING_ROOT, &root.to_string_lossy())?)).unwrap();
    assert_eq!(backup::migrate_legacy_snapshots(&st), 1);
    assert!(snap.join(fontatlas_store::MANIFEST_FILE).exists(), "bản gốc không đụng");
    let s = backup::status(&st).unwrap();
    assert_eq!(s.backups.iter().map(|b| b.id.as_str()).collect::<Vec<_>>(), vec!["1700000000000"]);
    assert_eq!(backup::migrate_legacy_snapshots(&st), 0, "lần sau không chép lại");
}
