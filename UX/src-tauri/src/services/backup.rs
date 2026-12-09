//! "Sao lưu dữ liệu" (Data backup): gói khôi phục dữ liệu app tách khỏi Library. Lưu ở `<dữ liệu app>/Backups/<ms>/`, giữ
//! `KEEP` bản mới nhất; khôi phục dùng lại cơ chế gói (xếp lệnh, chạy ở lần mở sau, DB cũ được giữ lại).
//! Các gói cũ trong `<gốc Organized>/Snapshots` được CHÉP sang đây một lần (bản gốc không đụng).
use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::dto::backup::{BackupItemDto, BackupRestoreDto, BackupStatusDto};
use crate::dto::organized::PathRemapDto;
use crate::error::CmdError;
use crate::services::organized;
use crate::state::AppState;

pub const DIR_NAME: &str = "Backups";
/// Giữ bấy nhiêu bản mới nhất.
pub const KEEP: usize = organized::KEEP_SNAPSHOTS;

pub fn dir(state: &AppState) -> PathBuf {
    state.dirs.data.join(DIR_NAME)
}

fn dir_bytes(p: &Path) -> u64 {
    let mut n = 0;
    if let Ok(rd) = std::fs::read_dir(p) {
        for e in rd.flatten() {
            match e.metadata() {
                Ok(m) if m.is_dir() => n += dir_bytes(&e.path()),
                Ok(m) => n += m.len(),
                Err(_) => {}
            }
        }
    }
    n
}

/// Mọi gói hợp lệ (có manifest, tên là số), cũ → mới.
fn packs(dir: &Path) -> Vec<(i64, PathBuf)> {
    let mut v: Vec<(i64, PathBuf)> = std::fs::read_dir(dir)
        .map(|rd| {
            rd.flatten()
                .filter_map(|e| {
                    let id = e.file_name().to_string_lossy().parse::<i64>().ok()?;
                    e.path().join(fontatlas_store::MANIFEST_FILE).exists().then(|| (id, e.path()))
                })
                .collect()
        })
        .unwrap_or_default();
    v.sort();
    v
}

const KIND_FILE: &str = "kind";
/// Bản trước khi cài cập nhật: giao diện thấy như `auto`, nhưng được giữ/dọn riêng để cài lỗi lặp lại không đẩy mất bản khác.
const UPDATE_KIND: &str = "update";

fn stored_kind(path: &Path) -> &'static str {
    match std::fs::read_to_string(path.join(KIND_FILE)).ok().as_deref().map(str::trim) {
        Some("auto") => "auto",
        Some(UPDATE_KIND) => UPDATE_KIND,
        _ => "manual",
    }
}

fn kind_of(path: &Path) -> String {
    match stored_kind(path) {
        UPDATE_KIND => "auto".into(),
        k => k.into(),
    }
}

fn item(id: i64, path: &Path) -> Option<BackupItemDto> {
    let m = fontatlas_store::verify_pack(path).ok()?;
    Some(BackupItemDto { id: id.to_string(), created_at: m.created_at, size_bytes: dir_bytes(path), kind: kind_of(path) })
}

pub fn status(state: &AppState) -> Result<BackupStatusDto, CmdError> {
    let backups = packs(&dir(state)).into_iter().filter_map(|(id, p)| item(id, &p)).collect();
    Ok(BackupStatusDto { backups, busy: state.backup_busy.load(std::sync::atomic::Ordering::SeqCst) })
}

/// Tạo một bản sao lưu thủ công ngay và giữ `KEEP` bản mới nhất mỗi loại.
pub fn now(state: &AppState) -> Result<BackupItemDto, CmdError> {
    create(state, "manual")
}

/// Bản sao lưu ngay trước khi cài bản cập nhật (khôi phục được từ Cài đặt).
pub fn before_update(state: &AppState) -> Result<BackupItemDto, CmdError> {
    create(state, UPDATE_KIND)
}

/// Giữ `KEEP` gói mới nhất của `kind`; KHÔNG BAO GIỜ xoá gói đang chờ khôi phục (lệnh `pending-restore` trỏ vào nó).
fn prune(state: &AppState, dir: &Path, kind: &str) {
    let pending = organized::pack_restore_pending(state).map(|i| PathBuf::from(i.path));
    let same: Vec<(i64, PathBuf)> = packs(dir).into_iter().filter(|(_, p)| stored_kind(p) == kind).collect();
    if same.len() > KEEP {
        for (_, old) in &same[..same.len() - KEEP] {
            if pending.as_ref().is_some_and(|p| p == old) {
                continue;
            }
            let _ = std::fs::remove_dir_all(old); // chỉ gói do chính app tạo trong Backups/
        }
    }
}

fn create(state: &AppState, kind: &str) -> Result<BackupItemDto, CmdError> {
    struct Busy<'a>(&'a std::sync::atomic::AtomicBool);
    impl Drop for Busy<'_> {
        fn drop(&mut self) {
            self.0.store(false, std::sync::atomic::Ordering::SeqCst);
        }
    }
    if state.backup_busy.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return Err(CmdError::busy("đang tạo bản sao lưu khác"));
    }
    let _busy = Busy(&state.backup_busy);
    let d = dir(state);
    std::fs::create_dir_all(&d).map_err(|e| CmdError::app_io("backup_now", &e))?;
    let id = crate::services::dup_resolve::now_ms();
    let out = d.join(id.to_string());
    state.with_store(|s| {
        s.export_pack(&out, &state.update.current_version())?;
        Ok(())
    })?;
    let _ = std::fs::write(out.join(KIND_FILE), kind);
    prune(state, &d, kind);
    item(id, &out).ok_or_else(|| CmdError::new("invalid_pack", "bản sao lưu vừa tạo không đọc lại được"))
}

/// Khôi phục bản sao lưu `id`: tự tạo một bản `auto` ngay trước, rồi xếp lệnh khôi phục chạy ở lần mở app sau (DB hiện tại được giữ lại).
/// `remap` (tuỳ chọn) đổi tiền tố đường dẫn nguồn.
pub fn restore(state: &AppState, id: &str, remap: &[PathRemapDto]) -> Result<BackupRestoreDto, CmdError> {
    if id.parse::<i64>().is_err() {
        return Err(CmdError::invalid_arg("id bản sao lưu không hợp lệ"));
    }
    let p = dir(state).join(id);
    if !p.join(fontatlas_store::MANIFEST_FILE).exists() {
        return Err(CmdError::new("not_found", "không có bản sao lưu này"));
    }
    // xếp lệnh khôi phục TRƯỚC: gói được chọn thành "đang chờ" nên bản an toàn tạo sau không thể dọn mất nó
    organized::pack_restore_stage(state, &p.to_string_lossy(), remap)?;
    let safety = match create(state, "auto") {
        Ok(s) => s,
        Err(e) => {
            organized::pack_restore_cancel(state);
            return Err(e);
        }
    };
    Ok(BackupRestoreDto { restart_required: true, safety_id: Some(safety.id) })
}

fn copy_dir(src: &Path, dst: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dst)?;
    for e in std::fs::read_dir(src)?.flatten() {
        let (from, to) = (e.path(), dst.join(e.file_name()));
        if from.is_dir() {
            copy_dir(&from, &to)?;
        } else {
            std::fs::copy(&from, &to)?;
        }
    }
    Ok(())
}

/// Chép các gói `Snapshots/` cũ của Organized Library sang `Backups/` (một lần, bỏ qua gói đã có). Bản gốc không đụng.
/// Trả số gói đã chép.
pub fn migrate_legacy_snapshots(state: &AppState) -> usize {
    let Some(root) = state.with_user(|u| Ok(u.setting(organized::SETTING_ROOT)?)).ok().flatten().filter(|s| !s.is_empty()) else { return 0 };
    let legacy = Path::new(&root).join(organized::SNAPSHOT_DIR);
    let d = dir(state);
    let mut copied = 0;
    for (id, p) in packs(&legacy) {
        let to = d.join(id.to_string());
        if to.exists() {
            continue;
        }
        // chép vào tên tạm rồi đổi tên: gói dở không bao giờ trông như gói hợp lệ
        let tmp = d.join(format!(".{id}.copying"));
        let _ = std::fs::remove_dir_all(&tmp);
        if copy_dir(&p, &tmp).is_ok() && std::fs::rename(&tmp, &to).is_ok() {
            copied += 1;
        } else {
            let _ = std::fs::remove_dir_all(&tmp);
        }
    }
    copied
}

/// Lúc mở app: chuyển gói cũ ở nền (có thể lớn), không chặn khởi động.
pub fn on_boot(state: &Arc<AppState>) {
    let st = Arc::clone(state);
    let _ = std::thread::Builder::new().name("backup-migrate".into()).spawn(move || {
        let n = migrate_legacy_snapshots(&st);
        if n > 0 {
            log::info!("đã chép {n} gói sao lưu cũ sang Backups");
        }
    });
}
