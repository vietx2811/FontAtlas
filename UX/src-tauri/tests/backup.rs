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
        s.export_pack(&snap, "0.0.0")?;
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

#[test]
fn m7_restoring_the_oldest_auto_backup_never_prunes_the_pack_being_restored() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let first = backup::now(&st).unwrap();
    // đầy KEEP bản tự động
    for _ in 0..backup::KEEP {
        std::thread::sleep(Duration::from_millis(5));
        backup::restore(&st, &first.id, &[]).unwrap();
    }
    let auto: Vec<_> = backup::status(&st).unwrap().backups.into_iter().filter(|b| b.kind == "auto").collect();
    assert_eq!(auto.len(), backup::KEEP);
    let oldest = auto[0].id.clone();
    std::thread::sleep(Duration::from_millis(5));
    // khôi phục bản tự động CŨ NHẤT: bản an toàn mới tạo sẽ đẩy bản này ra ngoài KEEP — nhưng nó đang chờ khôi phục nên phải còn
    let r = backup::restore(&st, &oldest, &[]).unwrap();
    assert!(r.restart_required);
    let list = backup::status(&st).unwrap().backups;
    assert!(list.iter().any(|b| b.id == oldest), "gói đang chờ khôi phục còn nguyên");
    assert!(organized::pack_restore_pending(&st).unwrap().path.ends_with(&oldest));
    assert!(std::path::Path::new(&organized::pack_restore_pending(&st).unwrap().path).join(fontatlas_store::MANIFEST_FILE).exists());
}

/// Manifest ghi phiên bản APP (theo cấu hình Tauri của bundle), không phải phiên bản crate kho.
#[test]
fn backup_manifest_records_the_app_version() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let version = |id: &str| {
        let m = std::fs::read(backup::dir(&st).join(id).join("manifest.json")).unwrap();
        serde_json::from_slice::<serde_json::Value>(&m).unwrap()["app_version"].as_str().unwrap().to_string()
    };
    assert_eq!(version(&backup::now(&st).unwrap().id), env!("CARGO_PKG_VERSION"));
    st.update.set_current_version("9.9.9".into());
    std::thread::sleep(Duration::from_millis(5)); // id gói = ms
    assert_eq!(version(&backup::now(&st).unwrap().id), "9.9.9");
    std::thread::sleep(Duration::from_millis(5));
    assert_eq!(version(&backup::before_update(&st).unwrap().id), "9.9.9");
}

/// Gói tạo trước bản sửa ghi "0.1.0": vẫn đọc và khôi phục được.
#[test]
fn packs_written_with_the_old_version_string_still_restore() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let b = backup::now(&st).unwrap();
    let path = backup::dir(&st).join(&b.id).join("manifest.json");
    let mut m: serde_json::Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    m["app_version"] = "0.1.0".into();
    std::fs::write(&path, serde_json::to_vec(&m).unwrap()).unwrap();
    assert!(backup::status(&st).unwrap().backups.iter().any(|x| x.id == b.id));
    assert!(backup::restore(&st, &b.id, &[]).unwrap().restart_required);
}
