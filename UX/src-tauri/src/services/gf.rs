//! Online Sources: Google Fonts. Danh mục + tải + kiểm sha256 là của crate `fontatlas-gfonts`; ở đây là phần dính app:
//! cài đặt, thư mục quản lý, nguồn `GoogleFonts` trong thư viện, việc nền trong khay, lập chỉ mục.
//! Đặc tả: docs/superpowers/specs/2026-12-02-online-sources-design.md.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock, RwLock};

use fontatlas_gfonts::cache::{CatalogCache, Refresh, RefreshError};
use fontatlas_gfonts::config::NetConfig;
use fontatlas_gfonts::http::HttpError;
use fontatlas_gfonts::index::{Index, Query, norm};
use fontatlas_gfonts::install::{self, InstallError, Installer, Provenance};
use fontatlas_gfonts::{Family, FileEntry};
use fontatlas_store::{FaceKey, SourceKind};

use crate::dto::gf::*;
use crate::dto::library::FaceKeyDto;
use crate::dto::tasks::{TaskKind, TaskOutcome, TaskState, TaskUnit};
use crate::error::CmdError;
use crate::services::tasks::{TaskGuard, TaskSpec};
use crate::state::AppState;

/// Cài đặt người dùng. Chỉ hai khoá này; địa chỉ tải KHÔNG phải cài đặt (xem `fontatlas_gfonts::config`).
pub const SETTING_ENABLED: &str = "online_sources_enabled";
pub const SETTING_MANAGED_DIR: &str = "gf_managed_dir";
const SOURCE_NAME: &str = "Google Fonts";
const MAX_PAGE: u32 = 500;

/// Lỗi của Online Sources; `code()` khớp `OnlineError::code` của 06.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum GfError {
    #[error("offline: {0}")]
    Offline(String),
    #[error("disabled")]
    Disabled,
    #[error("sha_mismatch: {0}")]
    ShaMismatch(String),
    #[error("not_in_catalog")]
    NotInCatalog,
    #[error("not_writable: {0}")]
    NotWritable(String),
    #[error("io_failed: {0}")]
    IoFailed(String),
    #[error("cancelled")]
    Cancelled,
}

impl GfError {
    pub fn code(&self) -> &'static str {
        match self {
            GfError::Offline(_) => "offline",
            GfError::Disabled => "disabled",
            GfError::ShaMismatch(_) => "sha_mismatch",
            GfError::NotInCatalog => "not_in_catalog",
            GfError::NotWritable(_) => "not_writable",
            GfError::IoFailed(_) | GfError::Cancelled => "io_failed",
        }
    }
}

impl From<GfError> for CmdError {
    fn from(e: GfError) -> Self {
        // chỉ mã: thông điệp có thể chứa tên file/đường dẫn
        CmdError::new(e.code(), e.code())
    }
}

impl From<InstallError> for GfError {
    fn from(e: InstallError) -> Self {
        match e {
            InstallError::Offline(m) => GfError::Offline(m),
            InstallError::ShaMismatch(m) => GfError::ShaMismatch(m),
            InstallError::NotFound(_) => GfError::NotInCatalog,
            InstallError::NotWritable(m) => GfError::NotWritable(m),
            InstallError::Cancelled => GfError::Cancelled,
            other => GfError::IoFailed(other.to_string()),
        }
    }
}

/// Gọi khi một lần tải xong (sau khi file đã ghi, đã kiểm sha256 và đã lập chỉ mục).
pub type OnDone = Box<dyn FnOnce(Result<Vec<FaceKey>, GfError>) + Send>;

struct Job {
    task_id: String,
    cancel: Arc<AtomicBool>,
    waiters: Vec<OnDone>,
}

#[derive(Default)]
pub struct GfState {
    index: RwLock<Option<Arc<Index>>>,
    jobs: Mutex<HashMap<String, Job>>,
    net: OnceLock<NetConfig>,
}

impl GfState {
    fn net(&self) -> &NetConfig {
        self.net.get_or_init(NetConfig::from_process)
    }
    /// Test: thay cấu hình mạng (trỏ vào máy chủ giả).
    #[doc(hidden)]
    pub fn use_net(&self, cfg: NetConfig) {
        let _ = self.net.set(cfg);
    }
}

// ---------- cài đặt, thư mục ----------

pub fn enabled(state: &AppState) -> bool {
    state.with_user(|u| Ok(u.setting(SETTING_ENABLED)?.as_deref() != Some("0"))).unwrap_or(true)
}

pub fn default_managed_dir(state: &AppState) -> PathBuf {
    state.dirs.data.join("google-fonts")
}

pub fn managed_dir(state: &AppState) -> PathBuf {
    state
        .with_user(|u| Ok(u.setting(SETTING_MANAGED_DIR)?))
        .ok()
        .flatten()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| default_managed_dir(state))
}

fn cache(state: &AppState) -> CatalogCache {
    let c = CatalogCache::new(state.dirs.cache.join("gf"));
    match state.gf.net().ttl_secs {
        Some(t) => c.with_ttl(t),
        None => c,
    }
}

fn now_secs() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Chạy một future async trên luồng riêng có runtime riêng (an toàn khi gọi từ `spawn_blocking`).
fn run_async<T: Send>(fut: impl std::future::Future<Output = T> + Send) -> Result<T, GfError> {
    std::thread::scope(|s| {
        s.spawn(|| {
            tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map(|rt| rt.block_on(fut))
                .map_err(|e| GfError::IoFailed(e.to_string()))
        })
        .join()
        .unwrap_or_else(|_| Err(GfError::IoFailed("luồng mạng gặp lỗi".into())))
    })
}

// ---------- danh mục ----------

/// Danh mục từ cache (không mạng). `None` nếu chưa có.
pub fn index(state: &AppState) -> Option<Arc<Index>> {
    if let Some(i) = state.gf.index.read().ok()?.clone() {
        return Some(i);
    }
    let (cat, _) = cache(state).load()?;
    let ix = Arc::new(Index::new(cat));
    *state.gf.index.write().ok()? = Some(ix.clone());
    Some(ix)
}

pub fn catalog_status(state: &AppState) -> GfCatalogStatusDto {
    let loaded = cache(state).load();
    GfCatalogStatusDto {
        available: loaded.is_some(),
        repo_commit: loaded.as_ref().map(|(c, _)| c.repo_commit.clone()),
        fetched_at: loaded.as_ref().map(|(_, m)| m.fetched_at).filter(|t| *t > 0),
        family_count: loaded.as_ref().map(|(c, _)| c.families.len() as u32).unwrap_or(0),
        enabled: enabled(state),
    }
}

/// Làm mới danh mục (tối đa một lần/ngày trừ khi `force`). Tắt nguồn trực tuyến → `disabled`, không gọi mạng.
pub fn catalog_refresh(state: &AppState, force: bool) -> Result<GfCatalogStatusDto, GfError> {
    if !enabled(state) {
        return Err(GfError::Disabled);
    }
    let net = state.gf.net().clone();
    let c = cache(state);
    let r = run_async(async {
        let client = fontatlas_gfonts::http::client(net.local_only).map_err(http_err)?;
        c.refresh(&client, &net.catalog_url, net.local_only, now_secs(), force).await.map_err(refresh_err)
    })??;
    if r == Refresh::Updated {
        *state.gf.index.write().unwrap_or_else(|e| e.into_inner()) = None;
    }
    Ok(catalog_status(state))
}

fn http_err(e: HttpError) -> GfError {
    match e {
        HttpError::Offline(m) => GfError::Offline(m),
        HttpError::NotFound => GfError::NotInCatalog,
        other => GfError::IoFailed(other.to_string()),
    }
}

fn refresh_err(e: RefreshError) -> GfError {
    match e {
        RefreshError::Http(h) => http_err(h),
        RefreshError::Invalid => GfError::IoFailed("catalog_invalid".into()),
        RefreshError::Io(m) => GfError::IoFailed(m),
    }
}

// ---------- trạng thái từng họ ----------

/// Họ đã tải (đọc `provenance.json` từng thư mục con của thư mục quản lý), khoá theo tên đã chuẩn hoá.
fn installed(state: &AppState) -> HashMap<String, (PathBuf, Provenance)> {
    let mut out = HashMap::new();
    if let Ok(rd) = std::fs::read_dir(managed_dir(state)) {
        for e in rd.flatten() {
            if let Some(p) = install::read_provenance(&e.path()) {
                out.insert(norm(&p.family), (e.path(), p));
            }
        }
    }
    out
}

/// Bản đã tải cũ hơn danh mục: file nào của họ đổi sha256 (hoặc mất) so với danh mục hiện tại.
fn outdated(fam: &Family, p: &Provenance) -> bool {
    let all = fam.files.iter().chain(fam.license_file.iter());
    all.into_iter().any(|e| {
        let name = e.path.rsplit('/').next().unwrap_or_default();
        p.files.iter().find(|f| f.name == name).is_none_or(|f| !f.sha256.eq_ignore_ascii_case(&e.sha256))
    })
}

fn files_of(fam: &Family, dir: &Path) -> Vec<String> {
    fam.files.iter().filter_map(|f| f.path.rsplit('/').next().map(|n| dir.join(n).to_string_lossy().into_owned())).collect()
}

fn active_hashes(state: &AppState, keys: &[FaceKey]) -> bool {
    if keys.is_empty() {
        return false;
    }
    state
        .with_store(|s| {
            let mut st = s.conn().prepare("SELECT 1 FROM activation_state_v2 WHERE hash = ?1 AND state = 'active'").map_err(fontatlas_store::StoreError::from)?;
            let mut any = false;
            for k in keys {
                any |= st.exists([&k.hash[..]]).map_err(fontatlas_store::StoreError::from)?;
            }
            Ok(any)
        })
        .unwrap_or(false)
}

/// Face của các họ đã có ở nguồn KHÁC GoogleFonts, khớp PostScript name (chỉ mục không lưu chuỗi phiên bản).
fn local_faces_for(state: &AppState, fam: &Family) -> Vec<GfLocalFaceDto> {
    let managed: Vec<i64> = state.with_user(|u| Ok(u.sources()?.into_iter().filter(|s| s.kind == SourceKind::GoogleFonts).map(|s| s.id).collect())).unwrap_or_default();
    let mut out = Vec::new();
    for s in &fam.styles {
        if s.post_script_name.is_empty() {
            continue;
        }
        let found: Option<FaceKey> = state
            .with_store(|st| {
                let mut q = st
                    .conn()
                    .prepare(
                        "SELECT fi.hash, f.face_index, l.source_id FROM faces f JOIN files fi ON fi.file_id = f.file_id JOIN file_locations l ON l.file_id = fi.file_id
                          WHERE lower(f.postscript_name) = lower(?1) AND l.missing = 0",
                    )
                    .map_err(fontatlas_store::StoreError::from)?;
                let rows = q
                    .query_map([&s.post_script_name], |r| Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, u32>(1)?, r.get::<_, i64>(2)?)))
                    .map_err(fontatlas_store::StoreError::from)?;
                for row in rows.flatten() {
                    if managed.contains(&row.2) {
                        continue;
                    }
                    if let Ok(hash) = <[u8; 32]>::try_from(row.0) {
                        return Ok(Some(FaceKey { hash, face_index: row.1 }));
                    }
                }
                Ok(None)
            })
            .ok()
            .flatten();
        if let Some(k) = found {
            out.push(GfLocalFaceDto { postscript_name: s.post_script_name.clone(), face: FaceKeyDto::from(&k) });
        }
    }
    out
}

fn family_dto(state: &AppState, fam: &Family, inst: &HashMap<String, (PathBuf, Provenance)>, with_local: bool) -> GfFamilyDto {
    let st = match inst.get(&norm(&fam.family)) {
        None => GfStateDto::NotDownloaded,
        Some((dir, p)) => {
            if outdated(fam, p) {
                GfStateDto::UpdateAvailable
            } else {
                let keys = state.with_store(|s| Ok(s.faces_at(&files_of(fam, dir), &[])?)).map(|v| v.into_iter().map(|(_, k)| k).collect::<Vec<_>>()).unwrap_or_default();
                if active_hashes(state, &keys) { GfStateDto::Active } else { GfStateDto::Downloaded }
            }
        }
    };
    let local_faces = if with_local { local_faces_for(state, fam) } else { Vec::new() };
    let local_copy = with_local && !fam.styles.is_empty() && fam.styles.iter().all(|s| local_faces.iter().any(|l| l.postscript_name == s.post_script_name));
    GfFamilyDto {
        family: fam.family.clone(),
        category: fam.category.clone(),
        designers: fam.designers.clone(),
        license: fam.license.clone(),
        axes: fam.axes.iter().map(|a| GfAxisDto { tag: a.tag.clone(), min: a.min, max: a.max }).collect(),
        subsets: fam.subsets.clone(),
        vietnamese: fam.vietnamese,
        style_count: fam.styles.len() as u32,
        state: st,
        local_copy,
        local_faces,
    }
}

pub fn catalog_search(state: &AppState, q: &GfQueryDto) -> Result<GfPageDto, GfError> {
    let ix = index(state).ok_or(GfError::NotInCatalog)?;
    let query = Query {
        text: q.text.clone(),
        category: q.category.clone(),
        license: q.license.clone(),
        subsets: q.subsets.clone(),
        vietnamese: q.vietnamese,
        axes: q.axes.clone(),
    };
    let hits = ix.search(&query);
    let inst = installed(state);
    let limit = q.limit.unwrap_or(100).clamp(1, MAX_PAGE) as usize;
    // lọc theo trạng thái cần biết trạng thái từng họ; không lọc thì chỉ tính cho trang được trả
    let items: Vec<GfFamilyDto>;
    let total: usize;
    if let Some(want) = q.state {
        let all: Vec<GfFamilyDto> = hits.iter().map(|&i| family_dto(state, &ix.catalog.families[i], &inst, false)).filter(|d| d.state == want).collect();
        total = all.len();
        items = all.into_iter().skip(q.offset as usize).take(limit).collect();
    } else {
        total = hits.len();
        items = hits.iter().skip(q.offset as usize).take(limit).map(|&i| family_dto(state, &ix.catalog.families[i], &inst, true)).collect();
    }
    Ok(GfPageDto { total: total as u32, items })
}

pub fn family_detail(state: &AppState, name: &str) -> Result<GfFamilyDetailDto, GfError> {
    let ix = index(state).ok_or(GfError::NotInCatalog)?;
    let fam = ix.family(name).ok_or(GfError::NotInCatalog)?;
    let inst = installed(state);
    let ver = |file: &str| fam.files.iter().find(|f| f.path == file).and_then(|f| f.version.clone());
    Ok(GfFamilyDetailDto {
        family: family_dto(state, fam, &inst, true),
        styles: fam
            .styles
            .iter()
            .map(|s| GfStyleDto { style: s.style.clone(), weight: s.weight, post_script_name: s.post_script_name.clone(), full_name: s.full_name.clone(), version: ver(&s.file) })
            .collect(),
        download_bytes: fam.files.iter().chain(fam.license_file.iter()).map(|f: &FileEntry| f.size).sum(),
        downloaded_commit: inst.get(&norm(&fam.family)).map(|(_, p)| p.repo_commit.clone()),
        catalog_commit: ix.catalog.repo_commit.clone(),
    })
}

// ---------- tải ----------

/// Nguồn `GoogleFonts` của thư mục quản lý hiện tại (tạo khi chưa có).
fn source_id(state: &AppState, dir: &Path) -> Result<i64, GfError> {
    state
        .with_user(|u| Ok(u.add_source(SourceKind::GoogleFonts, SOURCE_NAME, Some(dir))?))
        .map_err(|e| GfError::IoFailed(e.code))
}

/// Lập chỉ mục các file font của họ (không có giấy phép/provenance) và trả face.
fn index_family(state: &Arc<AppState>, fam: &Family, dir: &Path) -> Result<Vec<FaceKey>, GfError> {
    let id = source_id(state, dir)?;
    let exact = files_of(fam, dir);
    let paths: Vec<PathBuf> = exact.iter().map(PathBuf::from).collect();
    state.with_store(|s| Ok(s.import_files(id, &paths)?)).map_err(|e| GfError::IoFailed(e.code))?;
    let _ = crate::services::preview::bump_generation(state);
    crate::index_bundle::request_rebuild(state, crate::index_bundle::RebuildWhy::ScanIdle);
    let found = state.with_store(|s| Ok(s.faces_at(&exact, &[])?)).map_err(|e| GfError::IoFailed(e.code))?;
    let mut keys: Vec<FaceKey> = Vec::new();
    for (_, k) in found {
        if !keys.contains(&k) {
            keys.push(k);
        }
    }
    if keys.is_empty() {
        return Err(GfError::IoFailed("not_indexed".into()));
    }
    Ok(keys)
}

/// Tải họ `family` (nếu chưa có) rồi lập chỉ mục; gọi `on_done` ở luồng việc khi xong. Trả id việc trong khay.
/// Đang tải chính họ này thì `on_done` được nối vào lần tải đó (cùng id việc).
pub fn ensure_family(state: &Arc<AppState>, family: &str, on_done: Option<OnDone>) -> Result<String, GfError> {
    ensure_family_opts(state, family, on_done, false)
}

/// Như `ensure_family` cho việc tải TỰ ĐỘNG (từ broker/design-file check): việc trong khay có `titleArgs.auto = 1`.
pub fn ensure_family_auto(state: &Arc<AppState>, family: &str, on_done: Option<OnDone>) -> Result<String, GfError> {
    ensure_family_opts(state, family, on_done, true)
}

fn ensure_family_opts(state: &Arc<AppState>, family: &str, on_done: Option<OnDone>, auto: bool) -> Result<String, GfError> {
    if !enabled(state) {
        return Err(GfError::Disabled);
    }
    let ix = index(state).ok_or(GfError::NotInCatalog)?;
    let fam = ix.family(family).ok_or(GfError::NotInCatalog)?.clone();
    let commit = ix.catalog.repo_commit.clone();
    let key = norm(&fam.family);
    let cancel = Arc::new(AtomicBool::new(false));
    let task_id = {
        let mut jobs = state.gf.jobs.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(j) = jobs.get_mut(&key) {
            j.waiters.extend(on_done);
            return Ok(j.task_id.clone());
        }
        let c = cancel.clone();
        let total: u64 = fam.files.iter().chain(fam.license_file.iter()).map(|f| f.size).sum();
        let mut spec = TaskSpec::new(TaskKind::OnlineDownload, "task.gfDownload").arg("family", fam.family.clone());
        if auto {
            spec = spec.arg("auto", 1i64);
        }
        let spec = spec
            .unit(TaskUnit::Bytes)
            .total(Some(total))
            .cancellable(Arc::new(move || c.store(true, Ordering::SeqCst)));
        let id = state.tasks.begin(Some(&format!("gf:{key}")), spec, TaskState::Running);
        jobs.insert(key.clone(), Job { task_id: id.clone(), cancel: cancel.clone(), waiters: on_done.into_iter().collect() });
        id
    };
    let st = Arc::clone(state);
    let tid = task_id.clone();
    let spawned = std::thread::Builder::new().name("gf-download".into()).spawn(move || {
        let result = run_download(&st, &fam, &commit, &tid, &cancel);
        let waiters = st.gf.jobs.lock().unwrap_or_else(|e| e.into_inner()).remove(&key).map(|j| j.waiters).unwrap_or_default();
        for w in waiters {
            w(result.clone());
        }
    });
    if spawned.is_err() {
        let waiters = state.gf.jobs.lock().unwrap_or_else(|e| e.into_inner()).remove(&norm(family)).map(|j| j.waiters).unwrap_or_default();
        state.tasks.finish(&task_id, TaskOutcome::Failed, Some("task.error.gfDownload"));
        for w in waiters {
            w(Err(GfError::IoFailed("thread".into())));
        }
        return Err(GfError::IoFailed("thread".into()));
    }
    Ok(task_id)
}

fn run_download(state: &Arc<AppState>, fam: &Family, commit: &str, task_id: &str, cancel: &AtomicBool) -> Result<Vec<FaceKey>, GfError> {
    let task = TaskGuard::new(&state.tasks, task_id.to_string(), "task.error.gfDownload");
    let r = download_and_index(state, fam, commit, &task, cancel);
    task.end(match &r {
        Ok(_) => TaskOutcome::Done,
        Err(GfError::Cancelled) => TaskOutcome::Cancelled,
        Err(_) => TaskOutcome::Failed,
    });
    r
}

fn download_and_index(state: &Arc<AppState>, fam: &Family, commit: &str, task: &TaskGuard, cancel: &AtomicBool) -> Result<Vec<FaceKey>, GfError> {
    let managed = managed_dir(state);
    let target = managed.join(install::dir_name(&fam.family)?);
    // đã có đủ file khớp danh mục: không tải lại, chỉ bảo đảm đã vào chỉ mục
    if let Some(p) = install::read_provenance(&target)
        && !outdated(fam, &p)
        && files_of(fam, &target).iter().all(|f| Path::new(f).is_file())
    {
        return index_family(state, fam, &target);
    }
    let net = state.gf.net().clone();
    let installer = Installer { client: fontatlas_gfonts::http::client(net.local_only).map_err(http_err)?, raw_base: net.raw_base.clone(), local_only: net.local_only };
    let tid = task.id.clone();
    let staged = run_async(installer.download(fam, commit, &managed, now_secs(), &|d, t| state.tasks.progress(&tid, d, Some(t)), cancel))??;
    let dir = install::commit(staged, &managed)?;
    index_family(state, fam, &dir)
}

/// Hủy việc tải đang chạy của họ (nếu có).
pub fn cancel_family(state: &AppState, family: &str) -> bool {
    match state.gf.jobs.lock().unwrap_or_else(|e| e.into_inner()).get(&norm(family)) {
        Some(j) => {
            j.cancel.store(true, Ordering::SeqCst);
            true
        }
        None => false,
    }
}

/// Dọn thư mục tạm bỏ lại lần chạy trước (gọi một lần lúc khởi động, trước mọi lần tải).
pub fn sweep(state: &AppState) {
    install::sweep_staging(&managed_dir(state));
}

pub fn gf_download(state: &Arc<AppState>, family: &str) -> Result<GfDownloadDto, CmdError> {
    Ok(GfDownloadDto { task_id: ensure_family(state, family, None)? })
}

// lệnh khay hủy dùng `TaskHub::cancel` (đã nối vào cờ hủy ở `ensure_family`)
