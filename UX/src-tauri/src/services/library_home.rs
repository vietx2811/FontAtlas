//! Library M1: thư viện do Font Atlas quản lý (`SourceKind::Library`) — gốc, nguồn, khởi động, chuyển thư mục tải Google cũ vào.
//! Bản chép vào Thư viện (hàng đợi nền, kéo thả, đồng bộ) làm ở các mốc sau; mốc này chỉ đặt nền: gốc + nguồn + `in_library`.
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use fontatlas_store::{FaceKey, SourceKind, StoreError};

use crate::services::gf;
use crate::state::AppState;

/// Khoá cài đặt gốc Thư viện (đường dẫn tuyệt đối; trống = mặc định).
pub const SETTING_ROOT: &str = fontatlas_store::SETTING_LIBRARY_ROOT;
pub const SOURCE_NAME: &str = "Library";

/// Biến môi trường đặt gốc Thư viện khi cài mới (CHỈ bản debug, như `FONTATLAS_DATA_DIR`; bản release bỏ qua).
pub const ENV_LIBRARY_DIR: &str = "FONTATLAS_LIBRARY_DIR";

pub fn default_root(state: &AppState) -> PathBuf {
    if cfg!(debug_assertions)
        && let Some(p) = std::env::var_os(ENV_LIBRARY_DIR).map(PathBuf::from).filter(|p| p.is_absolute())
    {
        return p;
    }
    state.dirs.data.join("Library")
}

/// Gốc Thư viện hiện tại.
pub fn root(state: &AppState) -> PathBuf {
    state
        .with_user(|u| Ok(u.setting(SETTING_ROOT)?))
        .ok()
        .flatten()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| default_root(state))
}

/// Đường dẫn chuẩn hoá: bỏ `.` và dấu `/` cuối, phân giải symlink của phần đã có (phần chưa có giữ nguyên); `None` nếu có `..`.
pub fn canonical(p: &Path) -> Option<PathBuf> {
    use std::path::Component;
    let mut lexical = PathBuf::new();
    for c in p.components() {
        match c {
            Component::ParentDir => return None,
            Component::CurDir => {}
            other => lexical.push(other.as_os_str()),
        }
    }
    let mut existing = lexical.clone();
    let mut rest: Vec<std::ffi::OsString> = Vec::new();
    while !existing.exists() {
        rest.push(existing.file_name()?.to_os_string());
        existing = existing.parent()?.to_path_buf();
    }
    let mut out = std::fs::canonicalize(&existing).ok()?;
    for r in rest.iter().rev() {
        out.push(r);
    }
    Some(out)
}

/// Hai đường dẫn cùng một chỗ (so theo dạng chuẩn hoá; không phân giải được thì so nguyên văn).
pub fn same_place(a: &Path, b: &Path) -> bool {
    match (canonical(a), canonical(b)) {
        (Some(x), Some(y)) => x == y,
        _ => a == b,
    }
}

/// Tạo thư mục gốc và nguồn Thư viện nếu chưa có; trả id nguồn.
pub fn ensure(state: &AppState) -> Result<i64, StoreError> {
    // đã có nguồn Library (vd. sau khi khôi phục gói từ máy khác) thì chính nó là gốc: không tạo nguồn thứ hai
    if let Ok(Some(s)) = state.with_store(|st| Ok(st.library_source()?))
        && let Some(p) = s.path.clone()
    {
        let mut path = PathBuf::from(&p);
        if std::fs::create_dir_all(&path).is_err() && !path.is_dir() {
            // gốc của máy khác (hoặc ổ đã rút) không tạo được: về mặc định, nhớ vị trí cũ để báo người dùng
            let def = default_root(state);
            if std::fs::create_dir_all(&def).is_ok() {
                log::warn!("gốc Library không dùng được; về vị trí mặc định");
                let _ = state.with_user(|u| Ok(u.set_setting(SETTING_ROOT_RESET, &p)?));
                if state.with_store(|st| Ok(st.set_library_root(&def)?)).is_ok() {
                    path = def;
                }
            }
        }
        let want = path.to_string_lossy().into_owned();
        if root(state).to_string_lossy() != want {
            let _ = state.with_user(|u| Ok(u.set_setting(SETTING_ROOT, &want)?));
        }
        return Ok(s.id);
    }
    let root = root(state);
    let _ = std::fs::create_dir_all(&root);
    let src = state.with_user(|u| Ok(u.add_source(SourceKind::Library, SOURCE_NAME, Some(&root))?)).map_err(|e| StoreError::Invalid(e.code))?;
    Ok(src)
}

/// Khoá ghi vị trí Library cũ không dùng được (đã về mặc định): giao diện cảnh báo một lần.
pub const SETTING_ROOT_RESET: &str = "library_root_reset_from";

/// Bản chép trong Thư viện của file `hash` (chưa missing), nếu có.
pub fn library_location(state: &AppState, hash: &[u8; 32]) -> Option<PathBuf> {
    state.with_store(|s| Ok(s.library_location(hash)?)).ok().flatten()
}

/// Ghi nhận bản chép đã kiểm hash (không quét lại, không băm).
pub fn register_library_copy(state: &AppState, hash: &[u8; 32], path: &Path) -> Result<(), StoreError> {
    state.with_store(|s| Ok(s.register_library_copy(hash, path)?)).map_err(|e| StoreError::Invalid(e.code))
}

/// `head.fontRevision` của file (đọc lười từ đĩa rồi nhớ lại trong `files.font_revision`).
pub fn font_revision(state: &AppState, key: &FaceKey) -> Option<f64> {
    if let Ok(Some(r)) = state.with_store(|s| Ok(s.font_revision(&key.hash)?)) {
        return Some(r);
    }
    let t = state.with_store(|s| Ok(s.file_target(&key.hash)?)).ok().flatten()?;
    let loc = t.locations.iter().find(|l| !l.missing)?;
    let r = f64::from(fontatlas_core::extras::head_info(&loc.path, key.face_index)?.revision?);
    let _ = state.with_store(|s| Ok(s.set_font_revision(&key.hash, r)?));
    Some(r)
}

/// Lúc mở app: tạo gốc + nguồn, đưa thư mục tải Google cũ vào Thư viện (một lần, tự bỏ qua khi không còn gì để chuyển).
pub fn on_boot(state: &Arc<AppState>) {
    // lần chuyển Library trước bị ngắt giữa chừng: hoàn tất/đảo lại TRƯỚC khi tạo gốc hay đọc cấu hình
    crate::services::library_move::recover(state);
    if let Err(e) = ensure(state) {
        log::warn!("tạo Thư viện lỗi: {e}");
        return;
    }
    sweep_partials(&root(state));
    migrate_google_dir(state);
    migrate_loose(state);
}

/// Tên file tạm do bộ chép của chính app tạo: `.<tên>.<pid>-<số>.partial`. Trả pid nếu đúng mẫu.
fn partial_pid(name: &str) -> Option<u32> {
    let stem = name.strip_prefix('.')?.strip_suffix(".partial")?;
    let (_, tail) = stem.rsplit_once('.')?;
    let (pid, n) = tail.split_once('-')?;
    n.parse::<u64>().ok()?;
    pid.parse().ok()
}

#[cfg(unix)]
fn pid_alive(pid: u32) -> bool {
    // SAFETY: kill(pid, 0) chỉ kiểm sự tồn tại, không gửi tín hiệu.
    let r = unsafe { libc::kill(pid as libc::pid_t, 0) };
    r == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
}
#[cfg(not(unix))]
fn pid_alive(_pid: u32) -> bool {
    false
}

/// File tạm quá cũ (app đang chạy mà chép treo) cũng được dọn sau chừng này.
const PARTIAL_MAX_AGE: Duration = Duration::from_secs(3600);

/// Lúc mở app: dọn file `.partial` mồ côi do app bị tắt đột ngột giữa lúc chép (chỉ đúng mẫu tên tạm của bộ chép; pid đã chết, hoặc quá
/// một giờ). Chỉ nhìn gốc Library và thư mục họ ngay dưới nó. Trả số file đã dọn.
pub fn sweep_partials(root: &Path) -> usize {
    let mut n = 0;
    let mut dirs = vec![root.to_path_buf()];
    if let Ok(rd) = std::fs::read_dir(root) {
        dirs.extend(rd.flatten().map(|e| e.path()).filter(|p| p.is_dir()));
    }
    for d in dirs {
        let Ok(rd) = std::fs::read_dir(&d) else { continue };
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            let Some(pid) = partial_pid(&name) else { continue };
            let old = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|a| a > PARTIAL_MAX_AGE);
            if (pid != std::process::id() && !pid_alive(pid) || old) && e.path().is_file() && std::fs::remove_file(e.path()).is_ok() {
                n += 1;
            }
        }
    }
    n
}

/// Cờ đã chép font lẻ (Loose) vào Library một lần.
const LOOSE_MIGRATED: &str = "library_loose_migrated";

/// Một lần: font lẻ (thả từng file ngoài mọi nguồn) được chép vào Library ở nền; bản gốc không đụng. Đánh dấu ngay sau khi đã xếp hàng
/// (hàng đợi bền nên chép dở vẫn tiếp tục ở lần mở sau). Font lẻ thêm sau đó đi theo quy tắc thả file.
fn migrate_loose(state: &Arc<AppState>) {
    if state.with_user(|u| Ok(u.setting(LOOSE_MIGRATED)?)).ok().flatten().is_some() {
        return;
    }
    let loose: Vec<i64> = state.with_user(|u| Ok(u.sources()?.into_iter().filter(|s| s.kind == SourceKind::Loose).map(|s| s.id).collect())).unwrap_or_default();
    for id in loose {
        let Ok(plan) = state.with_store(|s| Ok(s.library_sync_plan(id)?)) else { return };
        if !plan.hashes.is_empty() {
            let _ = crate::services::library_copy::queue_origin(state, &plan.hashes, "migrate", "Font lẻ", true);
        }
    }
    let _ = state.with_user(|u| Ok(u.set_setting(LOOSE_MIGRATED, "1")?));
}

/// Thư mục tải Google trước Thư viện:
/// - người dùng đã chọn thư mục riêng (khoá cũ) và chưa có gốc Thư viện → thư mục đó trở thành Thư viện (không chép gì);
/// - còn họ đã tải ở thư mục mặc định cũ → chuyển các họ vào Thư viện (việc nền trong khay, có kiểm hash khi khác ổ).
///
/// Idempotent: không còn gì ở thư mục cũ thì không làm gì.
fn migrate_google_dir(state: &Arc<AppState>) {
    let legacy = gf::legacy_dir(state);
    let root = root(state);
    let has_root_setting = state.with_user(|u| Ok(u.setting(SETTING_ROOT)?)).ok().flatten().is_some_and(|s| !s.trim().is_empty());
    let custom = state.with_user(|u| Ok(u.setting(gf::LEGACY_SETTING_MANAGED_DIR)?)).ok().flatten().is_some_and(|s| !s.trim().is_empty());
    if !has_root_setting && custom && legacy != root && legacy.is_dir() {
        adopt_as_root(state, &legacy);
        return;
    }
    if legacy == root || gf::installed_in(&legacy).is_empty() {
        return;
    }
    if let Err(e) = gf::folder_change(state, &legacy, &root.to_string_lossy(), true) {
        log::warn!("chuyển thư mục tải Google vào Thư viện lỗi: {}", e.code());
    }
}

/// Thư mục tải riêng của người dùng thành gốc Thư viện: bỏ nguồn Google cũ, tạo nguồn Thư viện, lập chỉ mục lại theo provenance.
fn adopt_as_root(state: &Arc<AppState>, dir: &Path) {
    let old: Vec<i64> = state
        .with_user(|u| Ok(u.sources()?.into_iter().filter(|s| s.kind == SourceKind::GoogleFonts && s.path.as_deref().map(Path::new) == Some(dir)).map(|s| s.id).collect()))
        .unwrap_or_default();
    // nguồn Thư viện mặc định đã tạo nhầm (rỗng) ở lần chạy này phải bỏ trước, nếu không nó chắn và là nguồn Thư viện thứ hai
    let stray: Vec<i64> = state
        .with_user(|u| Ok(u.sources()?.into_iter().filter(|s| s.kind == SourceKind::Library && s.path.as_deref().map(Path::new) != Some(dir)).map(|s| s.id).collect()))
        .unwrap_or_default();
    for id in old.into_iter().chain(stray) {
        if let Err(e) = crate::services::sources::remove_source_unchecked(state, id) {
            log::warn!("bỏ nguồn cũ lỗi: {}", e.code);
            return;
        }
    }
    if state.with_user(|u| Ok(u.set_setting(SETTING_ROOT, &dir.to_string_lossy())?)).is_err() {
        return;
    }
    let Ok(id) = ensure(state) else { return };
    // thư mục riêng có thể chứa thứ khác ngoài các họ Google: dùng làm Library nhưng không đụng, không đổi tên gì trong đó
    let foreign: Vec<String> = std::fs::read_dir(dir)
        .map(|rd| rd.flatten().filter(|e| !e.file_name().to_string_lossy().starts_with('.') && !e.path().join(install_prov()).is_file()).map(|e| e.file_name().to_string_lossy().into_owned()).collect())
        .unwrap_or_default();
    if !foreign.is_empty() {
        log::info!("Thư viện lấy thư mục có sẵn: {} mục không phải họ Google được giữ nguyên (không di chuyển, không đổi tên)", foreign.len());
    }
    for (d, p) in gf::installed_in(dir).values() {
        let paths = gf::prov_font_paths(d, p);
        let _ = state.with_store(|s| Ok(s.import_files(id, &paths)?));
    }
}

fn install_prov() -> &'static str {
    fontatlas_gfonts::install::PROVENANCE
}
