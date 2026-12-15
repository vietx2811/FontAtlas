//! Online Sources: Google Fonts. Danh mục + tải + kiểm sha256 là của crate `fontatlas-gfonts`; ở đây là phần dính app:
//! cài đặt, thư mục quản lý, nguồn `GoogleFonts` trong thư viện, việc nền trong khay, lập chỉ mục.
//! Đặc tả: docs/superpowers/specs/2026-12-02-online-sources-design.md.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock, RwLock};

use fontatlas_gfonts::tags::{TagTable, TagsCache};
use fontatlas_gfonts::cache::{CatalogCache, Refresh, RefreshError};
use fontatlas_gfonts::config::NetConfig;
use fontatlas_gfonts::http::HttpError;
use fontatlas_gfonts::index::{Index, Query, norm};
use fontatlas_gfonts::install::{self, InstallError, Installer, Provenance};
use fontatlas_gfonts::{Family, FileEntry};
use fontatlas_store::{FaceKey, SourceKind};

use crate::services::gf_preview_queue::{Outcome, PreviewQueue, Priority};
use fontatlas_gfonts::preview as gfpreview;

use crate::dto::gf::*;
use crate::dto::library::FaceKeyDto;
use crate::dto::tasks::{TaskKind, TaskOutcome, TaskState, TaskUnit};
use crate::error::CmdError;
use crate::services::tasks::{TaskGuard, TaskSpec};
use crate::state::AppState;

/// Cài đặt người dùng. Chỉ hai khoá này; địa chỉ tải KHÔNG phải cài đặt (xem `fontatlas_gfonts::config`).
pub const SETTING_ENABLED: &str = "online_sources_enabled";
/// Khoá cũ của thư mục tải về (trước Thư viện): chỉ còn đọc để chuyển vào Thư viện.
pub const LEGACY_SETTING_MANAGED_DIR: &str = "gf_managed_dir";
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
    /// Họ đang được bật: tắt trước rồi mới gỡ bản tải.
    #[error("active")]
    Active,
    #[error("not_downloaded")]
    NotDownloaded,
    #[error("bad_token")]
    BadToken,
    /// Đang đổi thư mục hoặc việc khác đang giữ họ này: thử lại sau.
    #[error("busy")]
    Busy,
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
            GfError::Active => "active",
            GfError::NotDownloaded => "not_downloaded",
            GfError::BadToken => "bad_token",
            GfError::Busy => "busy",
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
pub type AfterRefresh = Box<dyn FnOnce(&Arc<AppState>) + Send>;

pub type OnDone = Box<dyn FnOnce(Result<Vec<FaceKey>, GfError>) + Send>;

struct Job {
    task_id: String,
    cancel: Arc<AtomicBool>,
    /// Bật khi xong: yêu cầu nào xin bật thì bật (OR giữa các yêu cầu cùng họ).
    activate: Arc<AtomicBool>,
    waiters: Vec<OnDone>,
}

/// Khoá việc đổi thư mục: trong lúc chuyển, mọi tải/gỡ/hoàn tác bị chặn.
const FOLDER_JOB: &str = "\u{0}folder";

fn folder_busy(state: &AppState) -> bool {
    state.gf.jobs.lock().unwrap_or_else(|e| e.into_inner()).contains_key(FOLDER_JOB)
}

/// Số họ tải đồng thời toàn app (mỗi họ lại tải tới 3 file một lúc).
pub const MAX_FAMILY_JOBS: usize = 6;

/// Cổng đếm có chờ huỷ được.
pub struct FamilyGate {
    n: Mutex<usize>,
    cv: std::sync::Condvar,
    max: usize,
}

pub struct FamilyPermit<'a>(&'a FamilyGate);

impl Drop for FamilyPermit<'_> {
    fn drop(&mut self) {
        *self.0.n.lock().unwrap_or_else(|e| e.into_inner()) -= 1;
        self.0.cv.notify_one();
    }
}

impl FamilyGate {
    pub fn new(max: usize) -> Self {
        Self { n: Mutex::new(0), cv: std::sync::Condvar::new(), max }
    }
    /// Chờ chỗ; `None` nếu bị huỷ trong lúc chờ.
    pub fn acquire(&self, cancel: &AtomicBool) -> Option<FamilyPermit<'_>> {
        let mut g = self.n.lock().unwrap_or_else(|e| e.into_inner());
        loop {
            if cancel.load(Ordering::SeqCst) {
                return None;
            }
            if *g < self.max {
                *g += 1;
                return Some(FamilyPermit(self));
            }
            g = self.cv.wait_timeout(g, std::time::Duration::from_millis(100)).unwrap_or_else(|e| e.into_inner()).0;
        }
    }
}

impl Default for FamilyGate {
    fn default() -> Self {
        Self::new(MAX_FAMILY_JOBS)
    }
}

struct UndoRec {
    family: String,
    dir: PathBuf,
    /// (đường dẫn gốc, đường dẫn trong Thùng rác)
    moved: Vec<(PathBuf, PathBuf)>,
}

/// Một font Adobe mà Creative Cloud đã bật (chỉ siêu dữ liệu).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AdobeFont {
    pub postscript_name: String,
    pub family: String,
    pub style: String,
}

/// `None` = lần này không liệt kê được: giữ danh sách cũ.
pub type AdobeProvider = Box<dyn Fn() -> Option<Vec<AdobeFont>> + Send + Sync>;

/// Kiểu đã thêm trong Creative Cloud nhưng chỉ dùng trong app Adobe (từ file siêu dữ liệu). `None` = không đọc được → coi như không có.
pub type AdobeAddedProvider = Box<dyn Fn() -> Option<Vec<fontatlas_activate::AdobeAppsOnlyStyle>> + Send + Sync>;

#[derive(Default)]
struct AdobeData {
    installed: Vec<AdobeFont>,
    apps_only: Vec<fontatlas_activate::AdobeAppsOnlyStyle>,
}

#[derive(Default)]
pub struct GfState {
    index: RwLock<Option<Arc<Index>>>,
    jobs: Mutex<HashMap<String, Job>>,
    net: OnceLock<NetConfig>,
    offline: AtomicBool,
    undo: Mutex<HashMap<String, UndoRec>>,
    undo_seq: std::sync::atomic::AtomicU64,
    gate: FamilyGate,
    /// File tag đã đọc; `None` = chưa đọc, `Some(None)` = không có file.
    tags: RwLock<Option<Option<Arc<TagTable>>>>,
    /// Một lượt khớp tag cho thư viện tại một thời điểm.
    pub(crate) tag_sync: Mutex<()>,
    /// Hàng tải file xem trước: ≤ 4 lượt song song, huỷ và ưu tiên được.
    previews: PreviewQueue,
    /// Việc "đo trước" danh mục (một lượt một lúc).
    pub(crate) measure: crate::services::gf_measure::Job,
    /// Một khoá cho cả hai danh sách: người đọc không bao giờ thấy nửa cũ nửa mới.
    adobe: RwLock<AdobeData>,
    adobe_provider: OnceLock<AdobeProvider>,
    adobe_added_provider: OnceLock<AdobeAddedProvider>,
    pub(crate) adobe_sync: crate::services::adobe_watch::AdobeSync,
    /// Đang làm mới danh mục nền (lúc khởi động / lần ensure đầu khi chưa có danh mục): chỉ một lần một lúc.
    refreshing: AtomicBool,
    /// Việc làm tiếp sau khi làm mới danh mục xong (vd. tải các họ plugin đã xin khi chưa có danh mục).
    after_refresh: Mutex<Vec<AfterRefresh>>,
    /// Thư mục thay Thùng rác (test).
    trash_dir: OnceLock<PathBuf>,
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
    /// Test: giả lập "đang đổi thư mục" để kiểm các lệnh bị chặn.
    #[doc(hidden)]
    pub fn test_hold_folder_lock(&self, on: bool) {
        let mut j = self.jobs.lock().unwrap_or_else(|e| e.into_inner());
        if on {
            j.insert(FOLDER_JOB.to_string(), Job { task_id: String::new(), cancel: Arc::new(AtomicBool::new(false)), activate: Arc::new(AtomicBool::new(false)), waiters: Vec::new() });
        } else {
            j.remove(FOLDER_JOB);
        }
    }
    /// Chiếm khoá "đang đổi thư mục" nếu không có việc tải nào chạy; `false` = đang bận. Gọi `release_folder` khi xong.
    pub(crate) fn claim_folder(&self, task_id: &str) -> bool {
        let mut j = self.jobs.lock().unwrap_or_else(|e| e.into_inner());
        if !j.is_empty() {
            return false;
        }
        j.insert(FOLDER_JOB.to_string(), Job { task_id: task_id.to_string(), cancel: Arc::new(AtomicBool::new(false)), activate: Arc::new(AtomicBool::new(false)), waiters: Vec::new() });
        true
    }
    pub(crate) fn release_folder(&self) {
        self.jobs.lock().unwrap_or_else(|e| e.into_inner()).remove(FOLDER_JOB);
    }
    /// Có việc tải/đổi thư mục Google đang chạy (sao chép vào Thư viện nhường chỗ).
    pub(crate) fn busy(&self) -> bool {
        !self.jobs.lock().unwrap_or_else(|e| e.into_inner()).is_empty()
    }
    /// Đang tải file xem trước cho người dùng.
    pub(crate) fn previewing(&self) -> bool {
        self.previews.active()
    }
    pub(crate) fn trash_override(&self) -> Option<PathBuf> {
        self.trash_dir.get().cloned()
    }
    /// Test: chuyển "Thùng rác" vào thư mục này (không đụng Thùng rác thật).
    #[doc(hidden)]
    pub fn use_trash_dir(&self, dir: PathBuf) {
        let _ = self.trash_dir.set(dir);
    }
    /// Nối bộ liệt kê Adobe Fonts (CoreText, của 06). Chỉ đặt một lần.
    pub fn set_adobe_provider(&self, p: AdobeProvider) {
        let _ = self.adobe_provider.set(p);
    }
    /// Nối bộ đọc danh sách "chỉ trong app Adobe". Không nối (test) thì không đọc file nào của Creative Cloud.
    pub fn set_adobe_added_provider(&self, p: AdobeAddedProvider) {
        let _ = self.adobe_added_provider.set(p);
    }
}

// ---------- cài đặt, thư mục ----------

pub fn enabled(state: &AppState) -> bool {
    state.with_user(|u| Ok(u.setting(SETTING_ENABLED)?.as_deref() != Some("0"))).unwrap_or(true)
}

/// Thư mục tải về của Google Fonts chính là gốc Thư viện (mỗi họ một thư mục con kèm `provenance.json`).
pub fn managed_dir(state: &AppState) -> PathBuf {
    crate::services::library_home::root(state)
}

/// Thư mục tải về cũ (trước Thư viện): khoá cài đặt cũ, hoặc `<data>/google-fonts`.
pub(crate) fn legacy_dir(state: &AppState) -> PathBuf {
    state
        .with_user(|u| Ok(u.setting(LEGACY_SETTING_MANAGED_DIR)?))
        .ok()
        .flatten()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| state.dirs.data.join("google-fonts"))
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

fn tags_cache(state: &AppState) -> TagsCache {
    let c = TagsCache::new(state.dirs.cache.join("gf"));
    match state.gf.net().ttl_secs {
        Some(t) => c.with_ttl(t),
        None => c,
    }
}

/// Bảng tag từ cache (không mạng). `None` nếu chưa tải được.
pub fn tag_table(state: &AppState) -> Option<Arc<TagTable>> {
    if let Some(t) = state.gf.tags.read().ok()?.clone() {
        return t;
    }
    let table = tags_cache(state).load().map(Arc::new);
    *state.gf.tags.write().ok()? = Some(table.clone());
    table
}

/// Dấu của file tag đang cache: đổi khi tải bản mới.
pub(crate) fn tags_stamp(state: &AppState) -> String {
    std::fs::metadata(state.dirs.cache.join("gf").join(fontatlas_gfonts::tags::FILE))
        .ok()
        .and_then(|m| Some(format!("{}:{}", m.len(), m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_nanos())))
        .unwrap_or_default()
}

/// Test: đọc lại file tag từ đĩa.
#[doc(hidden)]
pub fn forget_tags_for_test(state: &AppState) {
    *state.gf.tags.write().unwrap_or_else(|e| e.into_inner()) = None;
}

/// Tải/làm mới file tag cùng nhịp danh mục. Lỗi mạng hay dữ liệu: giữ bản cache, không báo lỗi, không chặn gì.
fn refresh_tags(state: &AppState, force: bool) {
    let net = state.gf.net().clone();
    let Some(url) = net.tags_url.as_deref() else { return };
    let c = tags_cache(state);
    let r = run_async(async {
        let client = fontatlas_gfonts::http::shared_client(net.local_only).map_err(http_err)?;
        c.refresh(&client, url, net.local_only, now_secs(), force).await.map_err(refresh_err)
    });
    if matches!(r, Ok(Ok(Refresh::Updated))) {
        *state.gf.tags.write().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

pub fn catalog_status(state: &AppState) -> GfCatalogStatusDto {
    let loaded = cache(state).load();
    let tagged_families = match (index(state), tag_table(state)) {
        (Some(ix), Some(t)) => ix.catalog.families.iter().filter(|f| !t.family(&f.family).is_empty()).count() as u32,
        _ => 0,
    };
    GfCatalogStatusDto {
        tagged_families,
        available: loaded.is_some(),
        repo_commit: loaded.as_ref().map(|(c, _)| c.repo_commit.clone()),
        fetched_at: loaded.as_ref().map(|(_, m)| m.fetched_at.saturating_mul(1000)).filter(|t| *t > 0),
        family_count: loaded.as_ref().map(|(c, _)| c.families.len() as u32).unwrap_or(0),
        offline: state.gf.offline.load(Ordering::SeqCst),
        enabled: enabled(state),
    }
}

/// Làm mới danh mục (tối đa một lần/ngày trừ khi `force`). Tắt nguồn trực tuyến → `disabled`, không gọi mạng.
/// Không kết nối được → vẫn `Ok` với `offline: true` (đang dùng bản cache); lỗi dữ liệu → Err.
pub fn catalog_refresh(state: &AppState, force: bool) -> Result<GfCatalogStatusDto, GfError> {
    if !enabled(state) {
        return Err(GfError::Disabled);
    }
    let net = state.gf.net().clone();
    let c = cache(state);
    let r = run_async(async {
        let client = fontatlas_gfonts::http::shared_client(net.local_only).map_err(http_err)?;
        c.refresh(&client, &net.catalog_url, net.local_only, now_secs(), force).await.map_err(refresh_err)
    })?;
    match r {
        Ok(r) => {
            state.gf.offline.store(false, Ordering::SeqCst);
            if r == Refresh::Updated {
                *state.gf.index.write().unwrap_or_else(|e| e.into_inner()) = None;
            }
        }
        Err(GfError::Offline(_)) => state.gf.offline.store(true, Ordering::SeqCst),
        Err(e) => return Err(e),
    }
    refresh_tags(state, force);
    Ok(catalog_status(state))
}

/// Nút "Làm mới danh mục": như `catalog_refresh`, xong thì đo tiếp phần mới (không làm gì nếu chưa đồng ý đo).
pub fn catalog_refresh_manual(state: &Arc<AppState>, force: bool) -> Result<GfCatalogStatusDto, GfError> {
    let status = catalog_refresh(state, force)?;
    crate::services::gf_measure::start(state);
    Ok(status)
}

/// Bộ tải dùng chung client của tiến trình: nguồn chính + dự phòng (jsDelivr) theo cấu hình.
fn fetcher_for(net: &NetConfig) -> Result<fontatlas_gfonts::fetch::Fetcher, GfError> {
    let client = fontatlas_gfonts::http::shared_client(net.local_only).map_err(http_err)?;
    Ok(fontatlas_gfonts::fetch::Fetcher::new(client, &net.raw_base, net.fallback_base.as_deref(), net.local_only))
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

type Installed = HashMap<String, (PathBuf, Provenance)>;

/// Họ đã tải (đọc `provenance.json` từng thư mục con của thư mục quản lý), khoá theo tên đã chuẩn hoá.
pub(crate) fn installed(state: &AppState) -> Installed {
    installed_in(&managed_dir(state))
}

pub(crate) fn installed_in(dir: &Path) -> Installed {
    let mut out = HashMap::new();
    if let Ok(rd) = std::fs::read_dir(dir) {
        for e in rd.flatten() {
            // thư mục ẩn (.staging-*, .old-*) là tạm của chính app, không phải họ đã tải
            if e.file_name().to_string_lossy().starts_with('.') {
                continue;
            }
            if let Some(p) = install::read_provenance(&e.path()) {
                out.insert(norm(&p.family), (e.path(), p));
            }
        }
    }
    out
}

/// Bản đã tải cũ hơn danh mục: file nào của họ đổi sha256 (hoặc mất) so với danh mục hiện tại.
pub(crate) fn outdated(fam: &Family, p: &Provenance) -> bool {
    fam.files.iter().chain(fam.license_file.iter()).any(|e| {
        let name = e.path.rsplit('/').next().unwrap_or_default();
        p.files.iter().find(|f| f.name == name).is_none_or(|f| !f.sha256.eq_ignore_ascii_case(&e.sha256))
    })
}

fn active_hashes(state: &AppState, keys: &[FaceKey]) -> bool {
    if keys.is_empty() {
        return false;
    }
    state
        .with_store(|s| {
            let mut st = s.conn().prepare("SELECT 1 FROM u.activation_state WHERE hash = ?1 AND state = 'active'").map_err(fontatlas_store::StoreError::from)?;
            let mut any = false;
            for k in keys {
                any |= st.exists([&k.hash[..]]).map_err(fontatlas_store::StoreError::from)?;
            }
            Ok(any)
        })
        .unwrap_or(false)
}

/// Face có PostScript name này ở một nguồn KHÔNG phải thư mục tải về của Google (chỉ mục không lưu chuỗi phiên bản).
pub fn local_face_by_ps(state: &AppState, ps: &str) -> Option<FaceKey> {
    let managed: Vec<i64> = state.with_user(|u| Ok(u.sources()?.into_iter().filter(|s| s.kind == SourceKind::GoogleFonts).map(|s| s.id).collect())).unwrap_or_default();
    local_face_in(state, ps, &managed)
}

/// File này do Google tải về (tên có trong `provenance.json` của thư mục chứa nó).
fn is_google_file(p: &Path) -> bool {
    let (Some(dir), Some(name)) = (p.parent(), p.file_name().and_then(|n| n.to_str())) else { return false };
    install::read_provenance(dir).is_some_and(|pv| owned_names(&pv).iter().any(|n| n == name))
}

fn local_face_in(state: &AppState, ps: &str, managed: &[i64]) -> Option<FaceKey> {
    state
        .with_store(|st| {
            let mut q = st
                .conn()
                .prepare(
                    "SELECT fi.hash, f.face_index, l.source_id, l.path FROM faces f JOIN files fi ON fi.file_id = f.file_id JOIN file_locations l ON l.file_id = fi.file_id
                      WHERE lower(f.postscript_name) = lower(?1) AND l.missing = 0",
                )
                .map_err(fontatlas_store::StoreError::from)?;
            let rows = q
                .query_map([ps], |r| Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, u32>(1)?, r.get::<_, i64>(2)?, r.get::<_, String>(3)?)))
                .map_err(fontatlas_store::StoreError::from)?;
            for row in rows.flatten() {
                // bản do chính Google tải về (nguồn cũ, hoặc thư mục họ có provenance trong Thư viện) không phải "bản có sẵn trên máy"
                if managed.contains(&row.2) || is_google_file(Path::new(&row.3)) {
                    continue;
                }
                if let Ok(hash) = <[u8; 32]>::try_from(row.0) {
                    return Ok(Some(FaceKey { hash, face_index: row.1 }));
                }
            }
            Ok(None)
        })
        .ok()
        .flatten()
}

/// Face của họ đã có ở nguồn KHÁC GoogleFonts, khớp PostScript name từng style.
pub(crate) fn local_faces_for(state: &AppState, fam: &Family) -> Vec<GfLocalFaceDto> {
    let managed: Vec<i64> = state.with_user(|u| Ok(u.sources()?.into_iter().filter(|s| s.kind == SourceKind::GoogleFonts).map(|s| s.id).collect())).unwrap_or_default();
    fam.styles
        .iter()
        .filter(|s| !s.post_script_name.is_empty())
        .filter_map(|s| local_face_in(state, &s.post_script_name, &managed).map(|k| GfLocalFaceDto { postscript_name: s.post_script_name.clone(), face: FaceKeyDto::from(&k) }))
        .collect()
}

pub(crate) fn category_name(raw: &str) -> String {
    raw.to_lowercase().replace('_', "-")
}

pub(crate) fn license_name(raw: &str) -> String {
    match raw {
        "APACHE2" => "Apache".into(),
        other => other.to_string(),
    }
}

fn family_dto(state: &AppState, fam: &Family, inst: &Installed, with_local: bool) -> GfFamilyDto {
    let (st, update_available) = match inst.get(&norm(&fam.family)) {
        None => (GfStateDto::NotDownloaded, false),
        Some((dir, p)) => {
            let st = if active_hashes(state, &old_faces(state, dir)) { GfStateDto::Active } else { GfStateDto::Downloaded };
            (st, outdated(fam, p))
        }
    };
    let local_faces = if with_local { local_faces_for(state, fam) } else { Vec::new() };
    let local_copy = with_local && !fam.styles.is_empty() && fam.styles.iter().all(|s| local_faces.iter().any(|l| l.postscript_name == s.post_script_name));
    GfFamilyDto {
        family: fam.family.clone(),
        category: category_name(&fam.category),
        designers: fam.designers.clone(),
        license: license_name(&fam.license),
        axes: fam.axes.iter().map(|a| a.tag.clone()).collect(),
        subsets: fam.subsets.clone(),
        style_count: fam.styles.len() as u32,
        state: st,
        update_available,
        local_copy,
        local_faces,
    }
}

pub fn catalog_search(state: &AppState, q: &GfSearchDto) -> Result<GfSearchPageDto, GfError> {
    let ix = index(state).ok_or(GfError::NotInCatalog)?;
    let wanted: Vec<String> = q.category.iter().map(|c| c.to_lowercase().replace('_', "-")).collect();
    let query = Query {
        text: q.query.clone(),
        category: None,
        license: q.license.as_ref().map(|l| if l.eq_ignore_ascii_case("apache") { "APACHE2".to_string() } else { l.clone() }),
        subsets: q.subsets.clone(),
        vietnamese: q.vietnamese,
        axes: q.axes.clone(),
    };
    let mut hits: Vec<usize> = ix.search(&query).into_iter().filter(|&i| wanted.is_empty() || wanted.contains(&category_name(&ix.catalog.families[i].category))).collect();
    if q.sort.as_deref() == Some("dateAdded") {
        // mới nhất trước; không có ngày xuống cuối; hoà thì theo tên (hits đã theo tên, sort ổn định)
        hits.sort_by(|&a, &b| ix.catalog.families[b].date_added.cmp(&ix.catalog.families[a].date_added));
    }
    if !q.tags.is_empty() {
        let table = tag_table(state);
        hits.retain(|&i| table.as_ref().is_some_and(|t| t.family_matches(&ix.catalog.families[i].family, &q.tags)));
    }
    let inst = installed(state);
    let limit = q.limit.unwrap_or(100).clamp(1, MAX_PAGE) as usize;
    let (items, total): (Vec<GfFamilyDto>, usize) = if q.state.is_empty() && !q.updates_only {
        (hits.iter().skip(q.offset as usize).take(limit).map(|&i| family_dto(state, &ix.catalog.families[i], &inst, true)).collect(), hits.len())
    } else {
        // lọc theo trạng thái cần trạng thái từng họ (không tính local cho cả danh mục)
        let all: Vec<usize> = hits.iter().copied().filter(|&i| {
            let d = family_dto(state, &ix.catalog.families[i], &inst, false);
            (q.state.is_empty() || q.state.contains(&d.state)) && (!q.updates_only || d.update_available)
        }).collect();
        let total = all.len();
        (all.iter().skip(q.offset as usize).take(limit).map(|&i| family_dto(state, &ix.catalog.families[i], &inst, true)).collect(), total)
    };
    Ok(GfSearchPageDto { total: total as u32, items })
}

pub fn family_detail(state: &AppState, name: &str) -> Result<GfDetailDto, GfError> {
    let ix = index(state).ok_or(GfError::NotInCatalog)?;
    let fam = ix.family(name).ok_or(GfError::NotInCatalog)?;
    let inst = installed(state);
    let ver = |file: &str| fam.files.iter().find(|f| f.path == file).and_then(|f| f.version.clone());
    let provenance = inst.get(&norm(&fam.family)).and_then(|(_, p)| {
        let f = p.files.first()?;
        Some(GfProvenanceDto { repo_commit: p.repo_commit.clone(), url: f.url.clone(), sha256: f.sha256.clone(), date: p.downloaded_at.saturating_mul(1000) })
    });
    // cùng cách tách tên và tạo khoá như bộ lọc (một chuỗi có thể chứa nhiều người)
    let designers: Vec<_> = fam
        .designers
        .iter()
        .flat_map(|d| fontatlas_core::makers::designers(d))
        .map(|name| crate::dto::library::MakerRefDto { key: fontatlas_store::vi_fold(&name), name })
        .collect();
    Ok(GfDetailDto {
        family: fam.family.clone(),
        designers: Some(designers).filter(|v| !v.is_empty()),
        styles: fam
            .styles
            .iter()
            .map(|s| GfStyleDto { name: s.full_name.clone(), weight: s.weight, italic: s.style == "italic", post_script_name: s.post_script_name.clone(), version: ver(&s.file) })
            .collect(),
        provenance,
        download_bytes: fam.files.iter().chain(fam.license_file.iter()).map(|f: &FileEntry| f.size).sum(),
        catalog_commit: ix.catalog.repo_commit.clone(),
    })
}

/// Tra họ trong danh mục cache cho một font thiếu (không mạng): PostScript name trước, rồi tên họ. Tắt nguồn → `disabled`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LookupFamily {
    pub family: String,
    /// (PostScript name, chuỗi phiên bản của file nếu biết)
    pub faces: Vec<(String, String)>,
}

pub fn lookup(state: &AppState, ps: Option<&str>, family: Option<&str>) -> Result<Option<LookupFamily>, GfError> {
    if !enabled(state) {
        return Err(GfError::Disabled);
    }
    let Some(ix) = index(state) else { return Ok(None) };
    Ok(ix.lookup_missing(ps, family).map(|f| LookupFamily {
        family: f.family.clone(),
        faces: f
            .styles
            .iter()
            .map(|s| (s.post_script_name.clone(), f.files.iter().find(|x| x.path == s.file).and_then(|x| x.version.clone()).unwrap_or_default()))
            .collect(),
    }))
}

// ---------- tải / cập nhật ----------

/// Nguồn `GoogleFonts` của thư mục quản lý hiện tại (tạo khi chưa có).
fn source_id(state: &AppState, dir: &Path) -> Result<i64, GfError> {
    state
        .with_user(|u| Ok(u.add_source(SourceKind::Library, crate::services::library_home::SOURCE_NAME, Some(dir))?))
        .map_err(|e| GfError::IoFailed(e.code))
}

fn bump(state: &Arc<AppState>) {
    let _ = crate::services::preview::bump_generation(state);
    crate::index_bundle::request_rebuild(state, crate::index_bundle::RebuildWhy::ScanIdle);
}

fn is_font_name(n: &str) -> bool {
    let l = n.to_lowercase();
    l.ends_with(".ttf") || l.ends_with(".otf") || l.ends_with(".ttc") || l.ends_with(".otc")
}

/// File font của một họ đã tải theo `provenance.json` (không theo danh mục: danh mục có thể đã đổi tên file).
pub(crate) fn prov_font_paths(dir: &Path, p: &Provenance) -> Vec<PathBuf> {
    p.files.iter().filter(|f| is_font_name(&f.name)).map(|f| dir.join(&f.name)).collect()
}

/// Lập chỉ mục các file font đã tải (theo provenance) và trả face.
fn index_dir(state: &Arc<AppState>, dir: &Path, p: &Provenance) -> Result<Vec<FaceKey>, GfError> {
    let id = source_id(state, dir.parent().unwrap_or(dir))?;
    let paths = prov_font_paths(dir, p);
    state.with_store(|s| Ok(s.import_files(id, &paths)?)).map_err(|e| GfError::IoFailed(e.code))?;
    bump(state);
    let keys = old_faces(state, dir);
    if keys.is_empty() {
        return Err(GfError::IoFailed("not_indexed".into()));
    }
    Ok(keys)
}

#[derive(Clone, Copy, Default)]
pub struct EnsureOpts {
    /// Bật font ngay sau khi tải (đường kích hoạt hiện có).
    pub activate: bool,
    /// Tải tự động do file thiết kế cần (khay ghi chú "auto").
    pub auto: bool,
    /// Cập nhật lên bản mới của danh mục (đổi chỗ sau khi kiểm xong, bản cũ vào Thùng rác).
    pub update: bool,
}

/// Tải họ `family` (nếu chưa có) rồi lập chỉ mục; gọi `on_done` ở luồng việc khi xong. Trả id việc trong khay.
/// Đang tải chính họ này thì `on_done` được nối vào lần tải đó (cùng id việc).
pub fn ensure_family(state: &Arc<AppState>, family: &str, opts: EnsureOpts, on_done: Option<OnDone>) -> Result<String, GfError> {
    if !enabled(state) {
        return Err(GfError::Disabled);
    }
    let ix = index(state).ok_or(GfError::NotInCatalog)?;
    let fam = ix.family(family).ok_or(GfError::NotInCatalog)?.clone();
    let commit = ix.catalog.repo_commit.clone();
    let key = norm(&fam.family);
    let cancel = Arc::new(AtomicBool::new(false));
    let activate = Arc::new(AtomicBool::new(opts.activate));
    let task_id = {
        let mut jobs = state.gf.jobs.lock().unwrap_or_else(|e| e.into_inner());
        if jobs.contains_key(FOLDER_JOB) {
            return Err(GfError::Busy);
        }
        if let Some(j) = jobs.get_mut(&key) {
            j.waiters.extend(on_done);
            // ai xin bật thì bật: yêu cầu sau có thể xin thêm "bật khi xong"
            if opts.activate {
                j.activate.store(true, Ordering::SeqCst);
            }
            return Ok(j.task_id.clone());
        }
        let c = cancel.clone();
        let total: u64 = fam.files.iter().chain(fam.license_file.iter()).map(|f| f.size).sum();
        let mut spec = TaskSpec::new(TaskKind::OnlineDownload, "task.gfDownload")
            .arg("family", fam.family.clone())
            .group(&format!("gf:{}", fam.family))
            .unit(TaskUnit::Bytes)
            .total(Some(total))
            .cancellable(Arc::new(move || c.store(true, Ordering::SeqCst)));
        if opts.auto {
            spec = spec.arg("auto", 1i64);
        }
        let id = state.tasks.begin(Some(&format!("gf:{key}")), spec, TaskState::Queued);
        jobs.insert(key.clone(), Job { task_id: id.clone(), cancel: cancel.clone(), activate: activate.clone(), waiters: on_done.into_iter().collect() });
        id
    };
    let st = Arc::clone(state);
    let tid = task_id.clone();
    let spawned = std::thread::Builder::new().name("gf-download".into()).spawn(move || {
        // panic trong việc tải không được để lại mục "đang chạy" mãi mãi: coi là lỗi, gỡ mục, báo người chờ
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| run_download(&st, &fam, &commit, &tid, &cancel, &activate, opts)))
            .unwrap_or_else(|_| Err(GfError::IoFailed("panic".into())));
        let waiters = st.gf.jobs.lock().unwrap_or_else(|e| e.into_inner()).remove(&key).map(|j| j.waiters).unwrap_or_default();
        for w in waiters {
            w(result.clone());
        }
    });
    if spawned.is_err() {
        let waiters = state.gf.jobs.lock().unwrap_or_else(|e| e.into_inner()).remove(&norm(family)).map(|j| j.waiters).unwrap_or_default();
        state.tasks.finish(&task_id, TaskOutcome::Failed, Some(ERR_KEY));
        for w in waiters {
            w(Err(GfError::IoFailed("thread".into())));
        }
        return Err(GfError::IoFailed("thread".into()));
    }
    Ok(task_id)
}

/// Khoá lỗi của việc tải trong khay (chuỗi do 05 cung cấp).
const ERR_KEY: &str = "on.err.download";

fn run_download(state: &Arc<AppState>, fam: &Family, commit: &str, task_id: &str, cancel: &AtomicBool, activate: &AtomicBool, opts: EnsureOpts) -> Result<Vec<FaceKey>, GfError> {
    let task = TaskGuard::new(&state.tasks, task_id.to_string(), ERR_KEY);
    // xếp hàng: tối đa MAX_FAMILY_JOBS họ cùng chạy; huỷ lúc chờ thì dừng ngay
    let r = match state.gf.gate.acquire(cancel) {
        Some(_permit) => {
            state.tasks.running(task_id);
            download_and_index(state, fam, commit, &task, cancel, activate, opts)
        }
        None => Err(GfError::Cancelled),
    };
    task.end(match &r {
        Ok(_) => TaskOutcome::Done,
        Err(GfError::Cancelled) => TaskOutcome::Cancelled,
        Err(_) => TaskOutcome::Failed,
    });
    r
}

fn dtos(keys: &[FaceKey]) -> Vec<FaceKeyDto> {
    keys.iter().map(FaceKeyDto::from).collect()
}

fn activate_keys(state: &Arc<AppState>, keys: &[FaceKey]) {
    // lỗi/xung đột kích hoạt không làm hỏng việc tải: font đã nằm trong thư viện, người dùng bật lại được
    if let Err(e) = crate::services::activation::activate(state, &dtos(keys), None, false, &mut |_| {}) {
        log::warn!("kích hoạt font vừa tải lỗi: {}", e.code);
    }
}

fn download_and_index(state: &Arc<AppState>, fam: &Family, commit: &str, task: &TaskGuard, cancel: &AtomicBool, activate: &AtomicBool, opts: EnsureOpts) -> Result<Vec<FaceKey>, GfError> {
    let managed = managed_dir(state);
    // họ đã tải: theo provenance (thư mục họ có thể dùng chung với bản chép của người dùng, hoặc là `<Họ> (Google Fonts)`)
    let existing = installed(state).get(&norm(&fam.family)).cloned();
    if let Some((target, p)) = &existing {
        // đã tải đủ file: KHÔNG tự cập nhật (cập nhật chỉ khi người dùng bấm "Update"); chỉ bảo đảm đã vào chỉ mục, rồi bật nếu xin
        if !opts.update && p.files.iter().all(|f| target.join(&f.name).is_file()) {
            let keys = index_dir(state, target, p)?;
            if activate.load(Ordering::SeqCst) {
                activate_keys(state, &keys);
            }
            crate::services::family_cards::inherit_marks(state, &fam.family, &keys);
            return Ok(keys);
        }
    } else if opts.update {
        return Err(GfError::NotDownloaded);
    }
    let net = state.gf.net().clone();
    let installer = Installer { fetcher: fetcher_for(&net)? };
    let tid = task.id.clone();
    let staged = run_async(installer.download(fam, commit, &managed, now_secs(), &|d, t| state.tasks.progress(&tid, d, Some(t)), cancel))??;
    let (keys, was_active) = match existing {
        Some((target, _)) => replace_installed(state, &managed, &target, staged)?,
        None => {
            let prov = staged.provenance.clone();
            let target = install::commit(staged, &managed)?;
            (index_dir(state, &target, &prov)?, false)
        }
    };
    if activate.load(Ordering::SeqCst) || was_active {
        activate_keys(state, &keys);
    }
    crate::services::family_cards::inherit_marks(state, &fam.family, &keys);
    Ok(keys)
}

/// Cập nhật/sửa một họ đã có: tắt bản cũ (nếu đang bật), đổi chỗ, lập chỉ mục bản mới. Lỗi giữa chừng → bật lại bản cũ, dọn bản tạm.
fn replace_installed(state: &Arc<AppState>, managed: &Path, target: &Path, staged: install::Staged) -> Result<(Vec<FaceKey>, bool), GfError> {
    let old_keys = old_faces(state, target);
    let old_paths: Vec<PathBuf> = install::read_provenance(target).map(|p| prov_font_paths(target, &p)).unwrap_or_default();
    let was_active = active_hashes(state, &old_keys);
    if was_active && let Err(e) = crate::services::activation::deactivate_quiet(state, &dtos(&old_keys), false) {
        let _ = std::fs::remove_dir_all(&staged.dir);
        return Err(GfError::IoFailed(e.code));
    }
    let staged_dir = staged.dir.clone();
    let prov = staged.provenance.clone();
    let r = (|| -> Result<Vec<FaceKey>, GfError> {
        swap_in(state, managed, target, staged)?;
        let id = source_id(state, managed)?;
        // file cùng đường dẫn nay có nội dung mới: bỏ bản ghi cũ để lập chỉ mục lại theo hash mới
        let stale: Vec<PathBuf> = old_paths.iter().chain(prov_font_paths(target, &prov).iter()).cloned().collect();
        state.with_store(|s| Ok(s.forget_locations(&stale)?)).map_err(|e| GfError::IoFailed(e.code))?;
        state.with_store(|s| Ok(s.refresh_file_source(id)?)).map_err(|e| GfError::IoFailed(e.code))?;
        bump(state);
        let keys = index_dir(state, target, &prov)?;
        Ok(keys)
    })();
    match r {
        Ok(keys) => Ok((keys, was_active)),
        Err(e) => {
            let _ = std::fs::remove_dir_all(&staged_dir);
            if was_active {
                activate_keys(state, &old_keys);
            }
            Err(e)
        }
    }
}

/// Face của bản đã tải, theo `provenance.json` (thư mục có thể chứa cả file của người dùng: chỉ file Google ghi trong provenance tính).
pub(crate) fn old_faces(state: &AppState, dir: &Path) -> Vec<FaceKey> {
    let Some(p) = install::read_provenance(dir) else { return Vec::new() };
    let files: Vec<String> = prov_font_paths(dir, &p).into_iter().map(|p| p.to_string_lossy().into_owned()).collect();
    let mut keys: Vec<FaceKey> = Vec::new();
    for (_, k) in state.with_store(|s| Ok(s.faces_at(&files, &[])?)).unwrap_or_default() {
        if !keys.contains(&k) {
            keys.push(k);
        }
    }
    keys
}

/// Tên mọi file Google đã ghi cho họ (font + giấy phép + provenance), để chỉ đụng đúng những file này.
fn owned_names(p: &Provenance) -> Vec<String> {
    let mut v: Vec<String> = p.files.iter().map(|f| f.name.clone()).collect();
    v.push(install::PROVENANCE.to_string());
    v
}

/// Đổi bản cũ bằng bản mới THEO TỪNG FILE (thư mục họ có thể chứa file của người dùng: không bao giờ đụng chúng). Bản cũ vào Thùng rác
/// từng file (không xoá vĩnh viễn); lỗi giữa chừng → trả file cũ về chỗ, bỏ file mới đã đặt.
fn swap_in(state: &AppState, managed: &Path, target: &Path, staged: install::Staged) -> Result<(), GfError> {
    let old_names = install::read_provenance(target).map(|p| owned_names(&p)).unwrap_or_default();
    let new_names: Vec<String> = owned_names(&staged.provenance);
    let n = state.gf.undo_seq.fetch_add(1, Ordering::SeqCst);
    let bak = managed.join(format!(".old-{}-{n}", std::process::id()));
    let fail = |e: String, staged_dir: &Path| {
        let _ = std::fs::remove_dir_all(staged_dir);
        GfError::IoFailed(e)
    };
    if let Err(e) = std::fs::create_dir_all(&bak) {
        return Err(fail(e.to_string(), &staged.dir));
    }
    // 1) file cũ của Google → bak (rename từng file)
    let mut moved_old: Vec<String> = Vec::new();
    for name in &old_names {
        let from = target.join(name);
        if from.is_file() {
            if let Err(e) = std::fs::rename(&from, bak.join(name)) {
                for m in &moved_old {
                    let _ = std::fs::rename(bak.join(m), target.join(m));
                }
                let _ = std::fs::remove_dir(&bak);
                return Err(fail(e.to_string(), &staged.dir));
            }
            moved_old.push(name.clone());
        }
    }
    // 2) file mới → target (không đè file nào đang có: file người dùng trùng tên → huỷ cả lần đổi)
    let mut placed: Vec<String> = Vec::new();
    for name in &new_names {
        let to = target.join(name);
        let ok = !to.exists() && std::fs::rename(staged.dir.join(name), &to).is_ok();
        if !ok {
            for m in &placed {
                let _ = std::fs::remove_file(target.join(m));
            }
            for m in &moved_old {
                let _ = std::fs::rename(bak.join(m), target.join(m));
            }
            let _ = std::fs::remove_dir(&bak);
            return Err(fail(format!("swap_collision: {name}"), &staged.dir));
        }
        placed.push(name.clone());
    }
    let _ = std::fs::remove_dir_all(&staged.dir);
    trash_dir_files(state, &bak);
    Ok(())
}

/// Một file vào "Thùng rác" của app (thật hoặc giả theo `crate::trash::sim_dir`).
fn trash_one(state: &AppState, path: &Path) -> Result<PathBuf, String> {
    crate::trash::trash_for(state, path)
}

/// Chỉ các file có tên trong `names` (nếu có) vào Thùng rác; file khác trong thư mục (của người dùng) không đụng.
fn trash_listed_files(state: &AppState, dir: &Path, names: &[String]) -> Vec<(PathBuf, PathBuf)> {
    let mut moved = Vec::new();
    for n in names {
        let p = dir.join(n);
        if p.is_file()
            && let Ok(t) = trash_one(state, &p)
        {
            moved.push((p, t));
        }
    }
    moved
}

/// Từng file vào Thùng rác rồi bỏ thư mục rỗng. Hệ điều hành chưa hỗ trợ Thùng rác: giữ nguyên thư mục ẩn (không xoá).
fn trash_dir_files(state: &AppState, dir: &Path) -> Vec<(PathBuf, PathBuf)> {
    let mut moved = Vec::new();
    if let Ok(rd) = std::fs::read_dir(dir) {
        for e in rd.flatten() {
            if e.path().is_file()
                && let Ok(t) = trash_one(state, &e.path())
            {
                moved.push((e.path(), t));
            }
        }
    }
    let _ = std::fs::remove_dir(dir);
    moved
}

/// Như `ensure_family` cho việc tải TỰ ĐỘNG (broker / design-file check): việc trong khay có `titleArgs.auto = 1`.
pub fn ensure_family_auto(state: &Arc<AppState>, family: &str, on_done: Option<OnDone>) -> Result<String, GfError> {
    ensure_family(state, family, EnsureOpts { auto: true, ..Default::default() }, on_done)
}

pub fn gf_download(state: &Arc<AppState>, family: &str, activate: bool, auto: bool) -> Result<String, GfError> {
    ensure_family(state, family, EnsureOpts { activate, auto, update: false }, None)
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

pub fn updates_list(state: &AppState) -> Result<Vec<GfUpdateDto>, GfError> {
    let ix = index(state).ok_or(GfError::NotInCatalog)?;
    let inst = installed(state);
    let mut out: Vec<GfUpdateDto> = ix
        .catalog
        .families
        .iter()
        .filter_map(|f| inst.get(&norm(&f.family)).filter(|(_, p)| outdated(f, p)).map(|(_, p)| GfUpdateDto { family: f.family.clone(), from_commit: p.repo_commit.clone(), to_commit: ix.catalog.repo_commit.clone() }))
        .collect();
    out.sort_by(|a, b| a.family.cmp(&b.family));
    Ok(out)
}

pub fn update_family(state: &Arc<AppState>, family: &str) -> Result<String, GfError> {
    let ix = index(state).ok_or(GfError::NotInCatalog)?;
    let fam = ix.family(family).ok_or(GfError::NotInCatalog)?;
    let inst = installed(state);
    match inst.get(&norm(&fam.family)) {
        None => Err(GfError::NotDownloaded),
        Some((_, p)) if !outdated(fam, p) => Err(GfError::NotDownloaded),
        Some(_) => ensure_family(state, family, EnsureOpts { update: true, ..Default::default() }, None),
    }
}

// ---------- tắt, gỡ bản tải, hoàn tác ----------

pub fn deactivate_family(state: &AppState, family: &str) -> Result<(), GfError> {
    let ix = index(state).ok_or(GfError::NotInCatalog)?;
    let fam = ix.family(family).ok_or(GfError::NotInCatalog)?;
    let inst = installed(state);
    let (dir, _) = inst.get(&norm(&fam.family)).ok_or(GfError::NotDownloaded)?;
    let keys = old_faces(state, dir);
    if keys.is_empty() {
        return Ok(());
    }
    crate::services::activation::deactivate_quiet(state, &dtos(&keys), false).map(|_| ()).map_err(|e| GfError::IoFailed(e.code))
}

/// Chuyển file của họ vào Thùng rác (cần đã tắt). Trả số file và token hoàn tác.
pub fn remove_download(state: &Arc<AppState>, family: &str) -> Result<GfRemoveDto, GfError> {
    if folder_busy(state) {
        return Err(GfError::Busy);
    }
    let inst = installed(state);
    let (dir, p) = inst.get(&norm(family)).ok_or(GfError::NotDownloaded)?.clone();
    if state.gf.jobs.lock().unwrap_or_else(|e| e.into_inner()).contains_key(&norm(family)) {
        return Err(GfError::Busy);
    }
    if active_hashes(state, &old_faces(state, &dir)) {
        return Err(GfError::Active);
    }
    let moved = trash_listed_files(state, &dir, &owned_names(&p));
    if moved.is_empty() {
        return Err(GfError::IoFailed("trash_failed".into()));
    }
    let _ = std::fs::remove_dir(&dir); // chỉ gỡ được khi rỗng: file của người dùng ở lại cùng thư mục thì thư mục ở lại
    sync_managed_sources(state);
    bump(state);
    let n = state.gf.undo_seq.fetch_add(1, Ordering::SeqCst);
    let token = blake3::hash(format!("{}-{n}-{}", std::process::id(), now_secs()).as_bytes()).to_hex().to_string();
    let count = moved.len() as u32;
    state.gf.undo.lock().unwrap_or_else(|e| e.into_inner()).insert(token.clone(), UndoRec { family: p.family, dir, moved });
    Ok(GfRemoveDto { trashed: count, undo_token: token })
}

pub fn undo_remove(state: &Arc<AppState>, token: &str) -> Result<(), GfError> {
    if folder_busy(state) {
        return Err(GfError::Busy);
    }
    let rec = state.gf.undo.lock().unwrap_or_else(|e| e.into_inner()).remove(token).ok_or(GfError::BadToken)?;
    std::fs::create_dir_all(&rec.dir).map_err(|e| GfError::NotWritable(e.to_string()))?;
    let mut failed = false;
    for (orig, trashed) in &rec.moved {
        if orig.exists() || std::fs::rename(trashed, orig).is_err() {
            failed = true;
        }
    }
    sync_managed_sources(state);
    bump(state);
    if failed {
        return Err(GfError::IoFailed(format!("restore_incomplete: {}", rec.family)));
    }
    Ok(())
}

/// Đồng bộ cờ missing của mọi nguồn GoogleFonts với đĩa (stat, không đọc nội dung).
pub fn sync_managed_sources(state: &AppState) {
    let ids: Vec<i64> = state.with_user(|u| Ok(u.sources()?.into_iter().filter(|s| matches!(s.kind, SourceKind::GoogleFonts | SourceKind::Library)).map(|s| s.id).collect())).unwrap_or_default();
    for id in ids {
        if let Err(e) = state.with_store(|s| Ok(s.refresh_file_source(id)?)) {
            log::warn!("đồng bộ thư mục tải về lỗi: {}", e.message);
        }
    }
}

// ---------- xem trước ----------

fn preview_dir(state: &AppState) -> PathBuf {
    state.dirs.cache.join("gf-preview")
}

/// Tải (nếu chưa có) các file vào `dir`, kiểm sha256; dùng cho "đo trước".
pub(crate) fn fetch_into(state: &AppState, commit: &str, items: Vec<FileEntry>, dir: &std::path::Path, cancel: &AtomicBool) -> Result<Vec<Result<PathBuf, fontatlas_gfonts::fetch::FetchError>>, GfError> {
    let net = state.gf.net().clone();
    run_async(async { Ok::<_, GfError>(gfpreview::fetch_many_cancellable(&fetcher_for(&net)?, commit, items, dir, cancel).await) })?
}

/// Bảo đảm file xem trước đã có (kho "đo trước" hoặc cache), tải qua hàng nếu chưa. Không giữ khoá nào trong lúc tải
/// ngoài chỗ của hàng.
fn fetch_preview(state: &AppState, commit: &str, entry: &FileEntry, ticket: Option<&str>, prio: Priority) -> Outcome {
    // file đã "đo trước" có sẵn trong kho riêng: hiện ngay, không tải lại
    if gfpreview::cached_path(&crate::services::gf_measure::dir(state), entry).is_file() {
        return Outcome::Done;
    }
    let dir = preview_dir(state);
    let have = gfpreview::cached_path(&dir, entry);
    if have.is_file() {
        gfpreview::touch(&have);
        return Outcome::Done;
    }
    let net = state.gf.net().clone();
    state.gf.previews.run(&entry.sha256.to_lowercase(), ticket, prio, |cancel| {
        let r = fetcher_for(&net).and_then(|f| run_async(async { gfpreview::fetch_one_abortable(&f, commit, entry, &dir, cancel).await }));
        match r {
            Ok(Ok(_)) => {
                gfpreview::prune(&dir, gfpreview::MAX_CACHE_BYTES);
                Outcome::Done
            }
            Ok(Err(fontatlas_gfonts::fetch::FetchError::Cancelled)) => Outcome::Cancelled,
            _ => Outcome::Failed,
        }
    })
}

/// Bỏ các yêu cầu xem trước mang vé này (thẻ đã ra khỏi màn); trả số yêu cầu đã huỷ.
pub fn preview_cancel(state: &AppState, tickets: &[String]) -> u32 {
    state.gf.previews.cancel(tickets)
}

/// Tải file Regular của các họ vào cache xem trước (tối đa 4 một lúc). Họ không có trong danh mục → `url` rỗng.
pub fn preview_fetch(state: &AppState, families: &[String]) -> Result<Vec<GfPreviewDto>, GfError> {
    if !enabled(state) {
        return Err(GfError::Disabled);
    }
    let ix = index(state).ok_or(GfError::NotInCatalog)?;
    let commit = ix.catalog.repo_commit.clone();
    let commit = commit.as_str();
    let picks: Vec<(String, Option<FileEntry>)> = families.iter().take(64).map(|n| (n.clone(), ix.family(n).and_then(gfpreview::pick_regular).cloned())).collect();
    Ok(std::thread::scope(|scope| {
        let running: Vec<_> = picks
            .iter()
            .map(|(family, e)| {
                let got = e.as_ref().map(|e| scope.spawn(move || (fetch_preview(state, commit, e, None, Priority::Visible) == Outcome::Done).then(|| format!("{}_0.font", e.sha256.to_lowercase()))));
                (family.clone(), got)
            })
            .collect();
        running
            .into_iter()
            .map(|(family, got)| GfPreviewDto { family, url: got.and_then(|t| t.join().ok().flatten()).unwrap_or_default() })
            .collect()
    }))
}

/// `fontatlas-font://…/<sha256>_0.font` của file xem trước (không phải font trong thư viện). `None` = không phải file xem trước.
pub fn serve_preview_font(state: &AppState, uri: &str, origin: Option<&str>) -> Option<fontatlas_preview::PreviewHttp> {
    let (hash, _) = fontatlas_preview::parse_font_uri(uri).ok()?;
    let path = preview_dir(state).join(format!("{hash}.ttf"));
    let bytes = match std::fs::read(&path) {
        Ok(b) => {
            gfpreview::touch(&path);
            b
        }
        Err(_) => std::fs::read(crate::services::gf_measure::dir(state).join(format!("{hash}.ttf"))).ok()?,
    };
    Some(fontatlas_preview::PreviewHttp {
        status: 200,
        content_type: "font/ttf",
        cache_control: "private, max-age=86400",
        allow_origin: crate::services::preview::cors().allow(origin),
        vary: "Origin",
        extra: Vec::new(),
        body: bytes,
    })
}

pub fn preview_cache_clear(state: &AppState) {
    state.gf.previews.cancel_all();
    gfpreview::clear(&preview_dir(state));
}

/// Họ này đang có việc tải (để yêu cầu lặp của plugin biết "đang tải" thay vì "thiếu").
pub fn is_fetching(state: &AppState, family: &str) -> bool {
    state.gf.jobs.lock().unwrap_or_else(|e| e.into_inner()).contains_key(&norm(family))
}

/// Làm mới danh mục ở nền (tôn trọng hạn 24 giờ; một lần một lúc). `true` nếu đã khởi động một lượt.
pub fn refresh_in_background(state: &Arc<AppState>) -> bool {
    if !enabled(state) || state.gf.refreshing.swap(true, Ordering::SeqCst) {
        return false;
    }
    let st = Arc::clone(state);
    let spawned = std::thread::Builder::new().name("gf-catalog".into()).spawn(move || {
        let _ = catalog_refresh(&st, false);
        st.gf.refreshing.store(false, Ordering::SeqCst);
        // đã đồng ý "đo trước": làm tiếp / đo phần mới của danh mục (không làm gì nếu chưa đồng ý)
        crate::services::gf_measure::start(&st);
        // việc xếp hàng chờ danh mục chạy tiếp (kể cả khi làm mới lỗi: việc đó tự xử lý "vẫn chưa có danh mục")
        let conts: Vec<AfterRefresh> = std::mem::take(&mut *st.gf.after_refresh.lock().unwrap_or_else(|e| e.into_inner()));
        for c in conts {
            c(&st);
        }
        // nhãn tính cách của họ Google Fonts đã cài theo danh mục mới
        if crate::services::gf_tags::sync(&st).is_ok() {
            crate::services::personality::spawn(&st);
        }
    });
    if spawned.is_err() {
        state.gf.refreshing.store(false, Ordering::SeqCst);
        return false;
    }
    true
}

/// Làm mới danh mục nền rồi chạy `then` (cả khi một lượt làm mới khác đang chạy: `then` xếp hàng chờ lượt đó). `false` nếu nguồn
/// trực tuyến đang tắt (khi đó `then` không chạy).
pub fn refresh_then(state: &Arc<AppState>, then: AfterRefresh) -> bool {
    if !enabled(state) {
        return false;
    }
    state.gf.after_refresh.lock().unwrap_or_else(|e| e.into_inner()).push(then);
    // lượt làm mới đang chạy sẽ chạy `then` khi xong; chưa có thì khởi động
    refresh_in_background(state);
    true
}

/// Dọn thư mục tạm bỏ lại lần chạy trước và đồng bộ cờ missing của thư mục tải về (gọi lúc khởi động, không mạng).
pub fn on_boot(state: &AppState) {
    install::sweep_staging(&managed_dir(state));
    if let Ok(rd) = std::fs::read_dir(managed_dir(state)) {
        for e in rd.flatten() {
            if e.file_name().to_string_lossy().starts_with(".old-") && e.path().is_dir() {
                // lần cập nhật dở: bản cũ chưa kịp vào Thùng rác → thử lại
                trash_dir_files(state, &e.path());
            }
        }
    }
    sync_managed_sources(state);
}

/// Liệt kê Adobe Fonts nền (CoreText, không mạng) mỗi lần mở app: gọi sau khi app đã lên.
pub fn adobe_refresh_in_background(state: &Arc<AppState>) {
    let st = Arc::clone(state);
    let _ = std::thread::Builder::new().name("gf-adobe".into()).spawn(move || adobe_refresh(&st));
}

// ---------- Adobe Fonts (chỉ đọc) ----------

/// Thay danh sách Adobe Fonts bằng kết quả liệt kê mới (nguồn sự thật: Creative Cloud bật/gỡ bất cứ lúc nào).
pub fn adobe_set(state: &AppState, fonts: Vec<AdobeFont>) {
    state.gf.adobe.write().unwrap_or_else(|e| e.into_inner()).installed = fonts;
}

/// Liệt kê lại qua bộ liệt kê đã nối (không có thì giữ nguyên). Không đọc/băm/chép file font nào.
/// Đồng bộ và tuần tự (một lượt một lúc); danh sách đổi thì phát `ActivationEvent::AdobeChanged`.
pub fn adobe_refresh(state: &AppState) {
    state.gf.adobe_sync.run(|| {
        // bộ liệt kê tiêm (test) nếu có, không thì CoreText qua engine kích hoạt; lỗi liệt kê: giữ danh sách đã cài cũ
        let fonts = match state.gf.adobe_provider.get() {
            Some(p) => p(),
            None => state.activation.adobe_fonts(),
        };
        // file thiếu / lạ → rỗng (fail-closed: chỉ còn font đã cài), không giữ danh sách cũ
        let apps_only = state.gf.adobe_added_provider.get().and_then(|p| p()).unwrap_or_default();
        let mut cur = state.gf.adobe.write().unwrap_or_else(|e| e.into_inner());
        let mut changed = false;
        if let Some(fonts) = fonts.filter(|f| *f != cur.installed) {
            cur.installed = fonts;
            changed = true;
        }
        if cur.apps_only != apps_only {
            cur.apps_only = apps_only;
            changed = true;
        }
        changed
    })
    .then(|| state.hubs.activation.emit(crate::dto::events::ActivationEvent::AdobeChanged));
}

/// Danh sách hiện có + còn đang đọc hay không (chưa xong lượt đầu, hoặc đang có lượt chạy).
pub fn adobe_state(state: &AppState) -> crate::dto::gf::AdobeStateDto {
    let scanning = state.gf.adobe_sync.scanning();
    crate::dto::gf::AdobeStateDto { families: adobe_list(state), scanning }
}

pub fn adobe_list(state: &AppState) -> Vec<AdobeFamilyDto> {
    // khoá chuẩn hoá → (tên hiển thị, kiểu đã cài, kiểu chỉ trong app Adobe); tên của bản đã cài được ưu tiên
    let mut map: std::collections::BTreeMap<String, (String, Vec<AdobeStyleDto>, Vec<String>)> = std::collections::BTreeMap::new();
    use fontatlas_activate::adobe_key;
    let data = state.gf.adobe.read().unwrap_or_else(|e| e.into_inner());
    for f in &data.installed {
        let e = map.entry(adobe_key(&f.family)).or_insert_with(|| (f.family.clone(), Vec::new(), Vec::new()));
        e.1.push(AdobeStyleDto { post_script_name: f.postscript_name.clone(), style: f.style.clone() });
    }
    for f in &data.apps_only {
        let e = map.entry(adobe_key(&f.family)).or_insert_with(|| (f.family.clone(), Vec::new(), Vec::new()));
        let key = adobe_key(&f.style);
        // kiểu đã cài (hoặc đã đếm) không đếm lần nữa
        if !e.1.iter().any(|s| adobe_key(&s.style) == key) && !e.2.iter().any(|s| adobe_key(s) == key) {
            e.2.push(f.style.clone());
        }
    }
    let mut out: Vec<AdobeFamilyDto> = map.into_values().map(|(family, mut styles, apps_only_styles)| {
        styles.sort_by(|a, b| a.post_script_name.cmp(&b.post_script_name));
        // họ có ít nhất một kiểu đã cài vào máy thì tính là đã cài
        let availability = if styles.is_empty() { AdobeAvailabilityDto::AdobeAppsOnly } else { AdobeAvailabilityDto::Installed };
        AdobeFamilyDto { family, availability, styles, apps_only_styles }
    }).collect();
    out.sort_by(|a, b| a.family.cmp(&b.family));
    out
}

// ---------- thư mục quản lý ----------

pub fn managed_folder(state: &AppState) -> GfFolderDto {
    let dir = managed_dir(state);
    GfFolderDto { writable: dir_writable(&dir), size_bytes: dir_size(&dir), path: dir.to_string_lossy().into_owned() }
}

pub(crate) fn dir_size(p: &Path) -> u64 {
    let mut n = 0;
    if let Ok(rd) = std::fs::read_dir(p) {
        for e in rd.flatten() {
            match e.metadata() {
                Ok(m) if m.is_dir() => n += dir_size(&e.path()),
                Ok(m) => n += m.len(),
                Err(_) => {}
            }
        }
    }
    n
}

/// Ghi thử một file tạm (tạo thư mục nếu chưa có). Không đụng gì khác.
pub(crate) fn dir_writable(p: &Path) -> bool {
    if std::fs::create_dir_all(p).is_err() {
        return false;
    }
    let probe = p.join(format!(".fa-write-test-{}", std::process::id()));
    let ok = std::fs::write(&probe, b"x").is_ok();
    let _ = std::fs::remove_file(&probe);
    ok
}

// ---------- đổi thư mục quản lý ----------

pub(crate) fn same_volume(a: &Path, b: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        matches!((std::fs::metadata(a), std::fs::metadata(b)), (Ok(x), Ok(y)) if x.dev() == y.dev())
    }
    #[cfg(not(unix))]
    {
        let _ = (a, b);
        false
    }
}

/// Đổi thư mục tải về. `move_existing`: chuyển các họ đã tải sang thư mục mới (cùng ổ: rename; khác ổ: chép + kiểm sha256 theo
/// provenance, rồi bản gốc vào Thùng rác), rồi đăng ký lại THEO PROVENANCE TRÊN ĐĨA. Không chuyển: các bản đã tải ở lại chỗ cũ và
/// rời khỏi thư viện (file không bị đụng). Font đang bật được tắt trước và bật lại sau (lỗi giữa chừng cũng bật lại).
/// Trong lúc chuyển mọi tải/gỡ/hoàn tác bị chặn (`busy`). Trả id việc trong khay.
pub fn managed_folder_change(state: &Arc<AppState>, new_path: &str, move_existing: bool) -> Result<String, GfError> {
    if move_existing {
        // bí danh cũ của "Chuyển Library…": chuyển CẢ Library (không chỉ các họ Google)
        return crate::services::library_move::start(state, new_path).map_err(|e| match e.code.as_str() {
            "busy" => GfError::Busy,
            "not_writable" => GfError::NotWritable(e.message),
            other => GfError::IoFailed(other.to_string()),
        });
    }
    folder_change(state, &managed_dir(state), new_path, move_existing)
}

/// Lõi của `managed_folder_change`, có `old` rõ ràng: cũng dùng để chuyển thư mục tải về CŨ vào Thư viện khi nâng cấp.
pub(crate) fn folder_change(state: &Arc<AppState>, old: &Path, new_path: &str, move_existing: bool) -> Result<String, GfError> {
    let new = PathBuf::from(new_path.trim());
    let old = old.to_path_buf();
    if !new.is_absolute() {
        return Err(GfError::NotWritable("not_absolute".into()));
    }
    if new == old {
        return Ok(String::new());
    }
    if new.starts_with(&old) || old.starts_with(&new) {
        return Err(GfError::NotWritable("nested".into()));
    }
    if !dir_writable(&new) {
        return Err(GfError::NotWritable("not_writable".into()));
    }
    let total: u64 = installed_in(&old).values().map(|(_, p)| p.files.iter().map(|f| f.size).sum::<u64>()).sum();
    let spec = TaskSpec::new(TaskKind::OnlineDownload, "task.gfMove").group("gf:folder").unit(TaskUnit::Bytes).total(Some(total));
    // kiểm "không việc nào đang chạy" và chiếm khoá trong CÙNG một lần khoá, để không có việc lọt vào giữa
    let id = {
        let mut jobs = state.gf.jobs.lock().unwrap_or_else(|e| e.into_inner());
        if !jobs.is_empty() {
            return Err(GfError::Busy);
        }
        let id = state.tasks.begin(Some("gf:folder"), spec, TaskState::Running);
        jobs.insert(FOLDER_JOB.to_string(), Job { task_id: id.clone(), cancel: Arc::new(AtomicBool::new(false)), activate: Arc::new(AtomicBool::new(false)), waiters: Vec::new() });
        id
    };
    let st = Arc::clone(state);
    let tid = id.clone();
    let spawned = std::thread::Builder::new().name("gf-move".into()).spawn(move || {
        let task = TaskGuard::new(&st.tasks, tid, ERR_KEY_MOVE);
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| do_folder_change(&st, &old, &new, move_existing, &task))).unwrap_or_else(|_| Err(GfError::IoFailed("panic".into())));
        task.end(if r.is_ok() { TaskOutcome::Done } else { TaskOutcome::Failed });
        st.gf.jobs.lock().unwrap_or_else(|e| e.into_inner()).remove(FOLDER_JOB);
        if let Err(e) = r {
            log::warn!("đổi thư mục tải về lỗi: {}", e.code());
        }
    });
    if spawned.is_err() {
        state.gf.jobs.lock().unwrap_or_else(|e| e.into_inner()).remove(FOLDER_JOB);
        state.tasks.finish(&id, TaskOutcome::Failed, Some(ERR_KEY_MOVE));
        return Err(GfError::IoFailed("thread".into()));
    }
    Ok(id)
}

/// Khoá lỗi của việc đổi thư mục trong khay.
const ERR_KEY_MOVE: &str = "on.err.moveDir";

fn do_folder_change(state: &Arc<AppState>, old: &Path, new: &Path, move_existing: bool, task: &TaskGuard) -> Result<(), GfError> {
    let inst = installed_in(old);
    // tắt các họ đang bật (nhớ để bật lại, kể cả khi lỗi giữa chừng)
    let mut reactivate: Vec<Vec<FaceKey>> = Vec::new();
    let reactivate_all = |r: &[Vec<FaceKey>]| {
        for keys in r {
            activate_keys(state, keys);
        }
    };
    if move_existing {
        for (dir, _) in inst.values() {
            let keys = old_faces(state, dir);
            if active_hashes(state, &keys) {
                if let Err(e) = crate::services::activation::deactivate_quiet(state, &dtos(&keys), false) {
                    reactivate_all(&reactivate);
                    return Err(GfError::IoFailed(e.code));
                }
                reactivate.push(keys);
            }
        }
    }
    // pha A: đưa các họ sang chỗ mới (chưa đụng bản gốc nếu phải chép)
    let mut done: Vec<(PathBuf, PathBuf, bool)> = Vec::new(); // (cũ, mới, đã chép)
    let mut moved_bytes = 0u64;
    let phase_a = (|| -> Result<(), GfError> {
        if !move_existing {
            return Ok(());
        }
        for (dir, p) in inst.values() {
            let mut dst = new.join(dir.file_name().unwrap_or_default());
            if dst.exists() {
                // thư mục họ đã có ở nơi mới (vd. bản chép của người dùng): đặt riêng, không gộp, không đè
                dst = new.join(format!("{} (Google Fonts)", dir.file_name().unwrap_or_default().to_string_lossy()));
                if dst.exists() {
                    return Err(GfError::IoFailed("exists".into()));
                }
            }
            if same_volume(dir, new) {
                std::fs::rename(dir, &dst).map_err(|e| GfError::IoFailed(e.to_string()))?;
                done.push((dir.clone(), dst, false));
            } else {
                install::copy_verified(dir, &dst, p)?;
                done.push((dir.clone(), dst, true));
            }
            moved_bytes += p.files.iter().map(|f| f.size).sum::<u64>();
            task.progress(moved_bytes, None);
        }
        Ok(())
    })();
    if let Err(e) = phase_a {
        for (from, to, copied) in done.iter().rev() {
            if *copied {
                let _ = std::fs::remove_dir_all(to); // chỉ là bản chép dở của ta; bản gốc còn nguyên
            } else {
                let _ = std::fs::rename(to, from);
            }
        }
        reactivate_all(&reactivate);
        return Err(e);
    }
    // pha B: đổi cài đặt, đăng ký lại theo provenance trên đĩa, bỏ nguồn cũ, bản gốc đã chép → Thùng rác
    let old_id = state.with_user(|u| Ok(u.sources()?.into_iter().find(|s| matches!(s.kind, SourceKind::GoogleFonts | SourceKind::Library) && s.path.as_deref().map(Path::new) == Some(old)).map(|s| s.id))).ok().flatten();
    state.with_user(|u| Ok(u.set_setting(crate::services::library_home::SETTING_ROOT, &new.to_string_lossy())?)).map_err(|e| GfError::IoFailed(e.code))?;
    let new_id = source_id(state, new)?;
    for (dir, p) in installed_in(new).values() {
        let paths = prov_font_paths(dir, p);
        let _ = state.with_store(|s| Ok(s.import_files(new_id, &paths)?));
    }
    if let Some(id) = old_id {
        crate::services::sources::remove_source_unchecked(state, id).map_err(|e| GfError::IoFailed(e.code))?;
    }
    for (from, _, copied) in &done {
        if *copied {
            trash_dir_files(state, from);
        }
    }
    bump(state);
    // bật lại: hash không đổi nên khoá cũ vẫn đúng, nay trỏ về đường mới
    reactivate_all(&reactivate);
    Ok(())
}

/// Tải (vào cache xem trước, không cài) file font của MỘT style và trả `<sha256>_0.font`. Họ Variable: nhiều style dùng chung một file.
/// `GfError::Cancelled` = vé đã bị huỷ.
pub(crate) fn preview_file(state: &AppState, fam: &Family, file_path: &str, ticket: Option<&str>, prio: Priority) -> Result<String, GfError> {
    if !enabled(state) {
        return Err(GfError::Disabled);
    }
    let ix = index(state).ok_or(GfError::NotInCatalog)?;
    let entry = fam.files.iter().find(|f| f.path == file_path).ok_or(GfError::NotInCatalog)?;
    match fetch_preview(state, &ix.catalog.repo_commit, entry, ticket, prio) {
        Outcome::Done => Ok(format!("{}_0.font", entry.sha256.to_lowercase())),
        Outcome::Cancelled => Err(GfError::Cancelled),
        Outcome::Failed => Err(GfError::Offline("preview".into())),
    }
}

/// Chỉ cho test/bench: đặt danh mục trong bộ nhớ (không qua mạng/cache).
#[doc(hidden)]
pub fn set_catalog_for_test(state: &AppState, cat: fontatlas_gfonts::catalog::Catalog) {
    *state.gf.index.write().unwrap_or_else(|e| e.into_inner()) = Some(Arc::new(Index::new(cat)));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_gate_never_lets_more_than_max_through_and_cancel_unblocks_waiters() {
        let gate = Arc::new(FamilyGate::new(2));
        let (now, peak) = (Arc::new(AtomicBool::new(false)), Arc::new(std::sync::atomic::AtomicUsize::new(0)));
        let running = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let hs: Vec<_> = (0..8)
            .map(|_| {
                let (g, r, p, c) = (gate.clone(), running.clone(), peak.clone(), now.clone());
                std::thread::spawn(move || {
                    let _permit = g.acquire(&c).unwrap();
                    let n = r.fetch_add(1, Ordering::SeqCst) + 1;
                    p.fetch_max(n, Ordering::SeqCst);
                    std::thread::sleep(std::time::Duration::from_millis(30));
                    r.fetch_sub(1, Ordering::SeqCst);
                })
            })
            .collect();
        for h in hs {
            h.join().unwrap();
        }
        assert_eq!(peak.load(Ordering::SeqCst), 2);
        let held: Vec<_> = (0..2).map(|_| gate.acquire(&AtomicBool::new(false)).unwrap()).collect();
        let cancel = Arc::new(AtomicBool::new(false));
        let (g2, c2) = (gate.clone(), cancel.clone());
        let waiter = std::thread::spawn(move || g2.acquire(&c2).is_none());
        std::thread::sleep(std::time::Duration::from_millis(50));
        cancel.store(true, Ordering::SeqCst);
        assert!(waiter.join().unwrap(), "huỷ khi đang chờ chỗ → None");
        drop(held);
    }
}
