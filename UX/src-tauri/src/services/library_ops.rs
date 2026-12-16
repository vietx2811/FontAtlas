//! Library M3: trạng thái, kiểm vị trí, đồng bộ thư mục theo dõi, thả file/thư mục vào Library, tự đồng bộ.
use std::path::{Path, PathBuf};
use std::sync::Arc;

use fontatlas_store::{FileImportOutcome, SourceKind, walk_fonts};

use crate::services::sources;
use crate::dto::library_home::{LibraryImportDto, LibraryLocationCheckDto, LibrarySkippedDto, LibraryStatusDto, LibrarySyncPreviewDto};
use crate::error::CmdError;
use crate::services::{library_copy, library_home};
use crate::state::AppState;

const LOOSE_NAME: &str = "Font lẻ";
/// Tên nguồn tự đồng bộ: khoá cài đặt theo id nguồn.
fn autosync_key(id: i64) -> String {
    format!("library_autosync:{id}")
}

pub fn cloud_warning(p: &Path) -> Option<String> {
    cloud_warning_with(p, std::env::var_os("HOME").map(PathBuf::from).as_deref())
}

/// Như `cloud_warning`, với thư mục nhà tường minh (kiểm được trong test). Nhận File Provider chuẩn (`…/Library/CloudStorage`,
/// `…/Mobile Documents`) và các thư mục đồng bộ kiểu cũ ngay dưới thư mục nhà: `~/Dropbox*`, `~/OneDrive*`, `~/Google Drive*`,
/// `~/iCloud Drive*` (kể cả `iCloud Drive (Archive)`).
pub fn cloud_warning_with(p: &Path, home: Option<&Path>) -> Option<String> {
    use fontatlas_store::CloudProvider::*;
    match fontatlas_store::cloud_provider_of(p) {
        Some(ICloud) => return Some("icloud".into()),
        Some(GoogleDrive) => return Some("google_drive".into()),
        Some(Dropbox) => return Some("dropbox".into()),
        Some(OneDrive) => return Some("onedrive".into()),
        Some(Box | Other) | None => {}
    }
    let first = p.strip_prefix(home?).ok()?.components().next()?.as_os_str().to_string_lossy().to_lowercase();
    let starts = |pre: &str| first.starts_with(pre);
    if starts("dropbox") {
        Some("dropbox".into())
    } else if starts("onedrive") {
        Some("onedrive".into())
    } else if starts("google drive") || starts("googledrive") || starts("google-drive") {
        Some("google_drive".into())
    } else if starts("icloud drive") || starts("icloud") {
        Some("icloud".into())
    } else {
        None
    }
}

fn free_bytes(state: &AppState, p: &Path) -> u64 {
    // thư mục chưa tồn tại: hỏi ổ của thư mục cha gần nhất đang có
    let mut at = p;
    while !at.exists() {
        match at.parent() {
            Some(x) => at = x,
            None => break,
        }
    }
    (state.deps.disk_free)(at).unwrap_or(0)
}

/// Ghi thử được vào `p` (hoặc vào thư mục cha gần nhất đang có nếu `p` chưa tồn tại) — không tạo thư mục nào.
fn writable_probe(p: &Path) -> bool {
    let mut at = p;
    while !at.exists() {
        match at.parent() {
            Some(x) => at = x,
            None => return false,
        }
    }
    let probe = at.join(format!(".fa-write-test-{}", std::process::id()));
    let ok = std::fs::write(&probe, b"x").is_ok();
    let _ = std::fs::remove_file(&probe);
    ok
}

pub fn status(state: &AppState) -> Result<LibraryStatusDto, CmdError> {
    let root = library_home::root(state);
    let source_id = state.with_store(|s| Ok(s.library_source()?.map(|x| x.id)))?.ok_or_else(|| CmdError::new("not_found", "chưa có Thư viện"))?;
    let (font_count, size_bytes) = state.with_store(|s| Ok(s.library_totals()?))?;
    Ok(LibraryStatusDto {
        source_id,
        writable: writable_probe(&root),
        cloud_warning: cloud_warning(&root),
        size_bytes,
        font_count,
        free_bytes: free_bytes(state, &root),
        path: root.to_string_lossy().into_owned(),
        queue: library_copy::queue_status(state)?,
        root_reset_from: state.with_user(|u| Ok(u.setting(library_home::SETTING_ROOT_RESET)?)).ok().flatten().filter(|s| !s.is_empty()),
    })
}

pub fn check_location(state: &AppState, path: &str) -> Result<LibraryLocationCheckDto, CmdError> {
    let p = PathBuf::from(path.trim());
    if !p.is_absolute() {
        return Err(CmdError::invalid_arg("không phải đường dẫn tuyệt đối"));
    }
    let canon = library_home::canonical(&p);
    let old = library_home::root(state);
    let old_canon = library_home::canonical(&old).unwrap_or(old);
    let problem = match &canon {
        None => Some("not_absolute".to_string()),
        Some(c) if library_home::same_place(c, &old_canon) => None,
        Some(c) => crate::services::library_move::location_problem(state, &old_canon, c).map(str::to_string),
    };
    let p = canon.unwrap_or(p);
    Ok(LibraryLocationCheckDto { writable: writable_probe(&p), free_bytes: free_bytes(state, &p), cloud_warning: cloud_warning(&p), problem })
}

fn watched_source(state: &AppState, id: i64) -> Result<fontatlas_store::Source, CmdError> {
    let s = state.with_user(|u| Ok(u.source(id)?))?;
    if s.kind == SourceKind::Library {
        return Err(CmdError::invalid_arg("Thư viện không đồng bộ vào chính nó"));
    }
    Ok(s)
}

pub fn sync_preview(state: &AppState, source_id: i64) -> Result<LibrarySyncPreviewDto, CmdError> {
    watched_source(state, source_id)?;
    let plan = state.with_store(|s| Ok(s.library_sync_plan(source_id)?))?;
    Ok(LibrarySyncPreviewDto { to_copy: plan.to_copy, already_there: plan.already, bytes: plan.bytes, free_bytes: free_bytes(state, &library_home::root(state)) })
}

/// Đồng bộ một nguồn vào Library (việc nền trong khay). Trả id việc ("" nếu không có gì để chép).
pub fn sync(state: &Arc<AppState>, source_id: i64) -> Result<String, CmdError> {
    // lời đồng ý chỉ dùng cho đúng lượt này, kể cả khi lượt này lỗi hay không có gì để chép
    let approved = state.cloud_jobs.take_sync_ok(source_id);
    let src = watched_source(state, source_id)?;
    // Font mới còn trên cloud chưa có hash nên chưa xếp chép được. Việc tải thuộc về bộ tự tải (có hỏi khi quá lớn) hoặc nút
    // "Tải về máy"; cờ này (lưu DB, còn sau khi mở lại app) để bộ nghe quét chép tiếp khi chúng về tới.
    let waiting = match src.path.as_deref().filter(|p| sources::root_available(p)) {
        Some(root) => !state.with_store(|s| Ok(s.cloud_unseen_files(Path::new(root), &fontatlas_store::os_placeholder)?))?.is_empty(),
        None => false,
    };
    let declined = crate::services::cloud_download::is_declined(state, source_id, &fontatlas_store::os_placeholder)?;
    state.with_user(|u| Ok(u.set_setting(&pending_key(source_id), if waiting && !declined { "1" } else { "0" })?))?;
    let plan = state.with_store(|s| Ok(s.library_sync_plan(source_id)?))?;
    let mut hashes = plan.hashes;
    // Font đã phân tích nhưng bị evict: chép = tải lại, cùng ngưỡng với lần tải đầu (tính cả bản tải về lẫn bản chép)
    let evicted = state.with_store(|s| Ok(s.library_cloud_only(&hashes)?))?;
    let bytes: u64 = evicted.iter().map(|e| e.1).sum();
    // bản tải ghi vào ổ của thư mục cloud, bản chép vào ổ Library: ổ nào chật hơn thì quyết định
    let mut free = free_bytes(state, &library_home::root(state));
    if let Some(root) = src.path.as_deref().filter(|p| sources::root_available(p)) {
        free = free.min(free_bytes(state, Path::new(root)));
    }
    let evicted_hashes: Vec<[u8; 32]> = evicted.iter().map(|e| e.0).collect();
    if declined || !state.cloud_jobs.allow_sync_download(source_id, approved, evicted.len() as u32, bytes, free) {
        hashes.retain(|h| !evicted_hashes.contains(h));
        state.library_copy.revoke_download(&evicted_hashes);
    } else {
        state.library_copy.approve_download(&evicted_hashes);
    }
    if hashes.is_empty() {
        return Ok(String::new());
    }
    let origin = format!("sync:{source_id}");
    library_copy::queue_origin(state, &hashes, &origin, &src.name, true)?;
    Ok(state.tasks.id_of(&format!("lib:{origin}")).unwrap_or_default())
}

fn pending_key(source_id: i64) -> String {
    format!("library_pending_sync:{source_id}")
}

/// Người dùng đã bấm chép nhưng còn font đang chờ tải từ cloud.
fn sync_pending(state: &AppState, source_id: i64) -> bool {
    state.with_user(|u| Ok(u.setting(&pending_key(source_id))?)).ok().flatten().as_deref() == Some("1")
}

pub fn auto_sync_on(state: &AppState, source_id: i64) -> bool {
    state.with_user(|u| Ok(u.setting(&autosync_key(source_id))?)).ok().flatten().as_deref() == Some("1")
}

pub fn set_auto_sync(state: &Arc<AppState>, source_id: i64, on: bool) -> Result<(), CmdError> {
    watched_source(state, source_id)?;
    state.with_user(|u| Ok(u.set_setting(&autosync_key(source_id), if on { "1" } else { "0" })?))?;
    if on {
        let _ = sync(state, source_id); // bật là chép luôn những gì đang thiếu
    }
    Ok(())
}

/// Đăng ký bộ nghe quét: thư mục bật tự đồng bộ có font mới sau lần quét → chép phần thiếu vào Library.
pub fn install_auto_sync(state: &Arc<AppState>) {
    let weak = Arc::downgrade(state);
    state.hubs.scan.subscribe(Box::new(move |e| {
        if let crate::dto::events::ScanEvent::Finished { source_id, changed: true, .. } = e
            && let Some(st) = weak.upgrade()
            && (auto_sync_on(&st, source_id) || sync_pending(&st, source_id))
        {
            let id = source_id;
            // ra khỏi luồng phát sự kiện: kế hoạch đồng bộ đọc DB
            let _ = std::thread::Builder::new().name("library-autosync".into()).spawn(move || {
                let _ = sync(&st, id);
            });
        }
    }));
}

/// Thả file font rời: lập chỉ mục từ bản gốc (hiện ngay trong lưới, "đang chép"), xếp chép vào Library; bản gốc không đụng.
pub fn import_files(state: &Arc<AppState>, paths: &[String]) -> Result<LibraryImportDto, CmdError> {
    import_files_with(state, paths, &crate::services::cloud_download::fetch_selected)
}

/// Bước tải font còn trên cloud trước khi nhập.
pub type FetchSelected<'a> = dyn Fn(&Arc<AppState>, &[PathBuf], &Arc<std::sync::atomic::AtomicBool>) -> Vec<PathBuf> + 'a;

pub fn import_files_with(state: &Arc<AppState>, paths: &[String], fetch: &FetchSelected<'_>) -> Result<LibraryImportDto, CmdError> {
    let paths: Vec<PathBuf> = paths.iter().map(PathBuf::from).filter(|p| p.is_absolute()).collect();
    // huỷ việc tải trong khay = huỷ cả lượt nhập này
    let cancel = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let paths = fetch(state, &paths, &cancel);
    if cancel.load(std::sync::atomic::Ordering::SeqCst) {
        return Ok(LibraryImportDto::default());
    }
    let (items, already, skipped) = index_for_copy(state, &paths)?;
    let hashes: Vec<[u8; 32]> = items.iter().map(|(h, _)| *h).collect();
    let forget: Vec<([u8; 32], PathBuf)> = items.into_iter().filter_map(|(h, p)| p.map(|p| (h, p))).collect();
    let label = paths.first().and_then(|p| p.file_name()).map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let skipped: Vec<LibrarySkippedDto> =
        skipped.into_iter().map(|(p, reason)| LibrarySkippedDto { name: p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), reason: reason.into() }).collect();
    let mut out = LibraryImportDto { already_in_library: already, skipped: (!skipped.is_empty()).then_some(skipped), ..Default::default() };
    if !hashes.is_empty() {
        let r = library_copy::queue_origin_with(state, &hashes, "import", &label, true, &forget)?;
        out.queued = r.queued;
        out.already_in_library += r.already;
        if r.queued > 0 {
            out.task_id = state.tasks.id_of("lib:import").unwrap_or_default();
        }
    }
    Ok(out)
}

/// Lập chỉ mục các file (nguồn `loose` nếu chưa nằm trong nguồn nào), trả (hash cần chép, số file đã có trong Library).
/// File mới đăng ký tạm sẽ được bỏ khỏi `loose` khi bản chép xong.
/// (hash, đường dẫn đăng ký tạm cần bỏ sau khi chép).
type Indexed = Vec<([u8; 32], Option<PathBuf>)>;

/// File bị bỏ qua kèm mã lý do.
type Skipped = Vec<(PathBuf, &'static str)>;

fn index_for_copy(state: &Arc<AppState>, paths: &[PathBuf]) -> Result<(Indexed, u32, Skipped), CmdError> {
    if paths.is_empty() {
        return Ok((vec![], 0, vec![]));
    }
    let loose = state.with_user(|u| Ok(u.add_source(SourceKind::Loose, LOOSE_NAME, None)?))?;
    let outcomes = state.with_store(|s| Ok(s.import_files(loose, paths)?))?;
    crate::services::recover::remember_loose(state);
    let mut items: Indexed = Vec::new();
    let mut already = 0u32;
    let mut skipped: Vec<(PathBuf, &'static str)> = Vec::new();
    for (p, o) in outcomes {
        match o {
            FileImportOutcome::Imported | FileImportOutcome::AlreadyKnown => {}
            FileImportOutcome::Missing => {
                // chỉ còn stub `.icloud` (tải không thành): chưa tải được, không phải "mất"
                let reason = if crate::services::cloud_download::is_cloud_only(&p) { "cloud_not_downloaded" } else if p.exists() { "not_font" } else { "missing" };
                skipped.push((p.clone(), reason));
                continue;
            }
            FileImportOutcome::Unreadable => {
                skipped.push((p, "unreadable"));
                continue;
            }
            FileImportOutcome::NotDownloaded => {
                skipped.push((p, "cloud_not_downloaded"));
                continue;
            }
            FileImportOutcome::AdobeManaged => {
                skipped.push((p, "adobe_managed"));
                continue;
            }
        }
        let Some(h) = state.with_store(|s| Ok(s.hash_at_path(&p)?))? else { continue };
        // đúng đuôi nhưng không nạp được (hỏng, rỗng, không phải font): không chép, bỏ đăng ký tạm vừa tạo
        if !state.with_store(|s| Ok(s.file_has_faces(&h)?))? {
            if o == FileImportOutcome::Imported {
                let _ = state.with_store(|s| Ok(s.forget_loose_location(&p)?));
            }
            skipped.push((p, "invalid_font"));
            continue;
        }
        if state.with_store(|s| Ok(s.library_location(&h)?))?.is_some() {
            already += 1;
            if o == FileImportOutcome::Imported {
                // trùng nội dung với bản đã có trong Library: không cần đăng ký tạm
                let _ = state.with_store(|s| Ok(s.forget_loose_location(&p)?));
            }
            continue;
        }
        if !items.iter().any(|(x, _)| *x == h) {
            items.push((h, (o == FileImportOutcome::Imported).then(|| p.clone())));
        }
    }
    let _ = crate::services::preview::bump_generation(state);
    crate::index_bundle::request_rebuild(state, crate::index_bundle::RebuildWhy::ScanIdle);
    Ok((items, already, skipped))
}

/// Thả thư mục "Chép vào Library" (không tạo nguồn theo dõi). Trả id việc ("" nếu không có font).
pub fn copy_folder(state: &Arc<AppState>, path: &str) -> Result<String, CmdError> {
    let dir = PathBuf::from(path.trim());
    if !dir.is_dir() {
        return Err(CmdError::invalid_arg("không phải thư mục"));
    }
    let files: Vec<PathBuf> = walk_fonts(&dir).into_iter().map(|f| f.path).collect();
    if files.is_empty() {
        return Ok(String::new());
    }
    let label = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.to_string());
    let origin = "copy";
    state.library_copy.produce(origin, true);
    let task_id = library_copy::begin_origin(state, origin, &label, files.len() as u64);
    let st = Arc::clone(state);
    let lab = label.clone();
    let spawned = std::thread::Builder::new().name("library-copy-folder".into()).spawn(move || {
        // RAII: dù lỗi/panic giữa chừng, bên nạp luôn được tính là đã xong để dòng khay kết thúc
        struct Producing<'a>(&'a Arc<AppState>, &'static str);
        impl Drop for Producing<'_> {
            fn drop(&mut self) {
                self.0.library_copy.produce(self.1, false);
                library_copy::poke(self.0);
            }
        }
        let _guard = Producing(&st, origin);
        for chunk in files.chunks(64) {
            if let Ok((items, _, _)) = index_for_copy(&st, chunk)
                && !items.is_empty()
            {
                let hashes: Vec<[u8; 32]> = items.iter().map(|(h, _)| *h).collect();
                let forget: Vec<([u8; 32], PathBuf)> = items.into_iter().filter_map(|(h, p)| p.map(|p| (h, p))).collect();
                let _ = library_copy::queue_origin_with(&st, &hashes, origin, &lab, true, &forget);
            }
        }
    });
    if spawned.is_err() {
        state.library_copy.produce(origin, false);
        return Err(CmdError::new("io_failed", "thread"));
    }
    Ok(task_id)
}
