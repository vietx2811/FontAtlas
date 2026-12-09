//! Tự cập nhật: kiểm → tải → sao lưu dữ liệu → thay app → mở lại.
//! Phần đụng mạng và bundle nằm sau `UpdateBackend` (bản thật: `update_tauri`; test: backend giả).
use std::sync::{Arc, Mutex, MutexGuard, RwLock};
use std::time::{Duration, Instant};

use crate::dto::tasks::{TaskKind, TaskState};
use crate::dto::update::UpdateStatusDto;
use crate::error::CmdError;
use crate::services::{backup, dup_resolve::now_ms};
use crate::state::AppState;

/// Cài đặt "kiểm bản mới mỗi lần mở app"; mặc định BẬT.
pub const SETTING_CHECK_ON_LAUNCH: &str = "update_check_on_launch";
/// Sự kiện gửi giao diện, payload `UpdateStatusDto`.
pub const EVENT: &str = "update-status";
/// Không phát tiến độ dày hơn mức này.
const PROGRESS_EVERY: Duration = Duration::from_millis(100);

pub trait UpdateBackend: Send + Sync {
    fn check(&self) -> Result<Option<Arc<dyn UpdateCandidate>>, CmdError>;
    /// Dọn bản cũ còn giữ sau lần cập nhật trước.
    fn cleanup(&self) {}
}

pub trait UpdateCandidate: Send + Sync {
    fn version(&self) -> String;
    fn notes(&self) -> Option<String>;
    fn date(&self) -> Option<String>;
    /// Tải và KIỂM gói; `progress(đã tải, tổng)` cộng dồn. Chỉ trả byte đã qua kiểm.
    fn download(&self, progress: &mut dyn FnMut(u64, Option<u64>)) -> Result<Vec<u8>, CmdError>;
    /// Thay app đang cài bằng gói đã tải.
    fn install(&self, bytes: &[u8]) -> Result<(), CmdError>;
}

#[derive(Default, Clone, Copy, PartialEq)]
enum Phase {
    #[default]
    Idle,
    Checking,
    UpToDate,
    Available,
    Downloading,
    Ready,
    Installing,
}

impl Phase {
    fn name(self) -> &'static str {
        match self {
            Phase::Idle => "idle",
            Phase::Checking => "checking",
            Phase::UpToDate => "upToDate",
            Phase::Available => "available",
            Phase::Downloading => "downloading",
            Phase::Ready => "ready",
            Phase::Installing => "installing",
        }
    }
    /// Đang có việc chạy: không mở việc thứ hai.
    fn running(self) -> bool {
        matches!(self, Phase::Checking | Phase::Downloading | Phase::Installing)
    }
}

#[derive(Default)]
struct Inner {
    phase: Phase,
    candidate: Option<Arc<dyn UpdateCandidate>>,
    bytes: Option<Arc<Vec<u8>>>,
    downloaded: u64,
    total: Option<u64>,
    checked_at: Option<i64>,
    automatic: bool,
    error: Option<CmdError>,
}

type Listener = Arc<dyn Fn(&UpdateStatusDto) + Send + Sync>;
type Restart = Arc<dyn Fn() + Send + Sync>;

/// Trạng thái tự cập nhật trong `AppState`. Không có backend = tắt (mặc định, kể cả trong test).
#[derive(Default)]
pub struct UpdateStore {
    inner: Mutex<Inner>,
    backend: RwLock<Option<Arc<dyn UpdateBackend>>>,
    listener: RwLock<Option<Listener>>,
    restart: RwLock<Option<Restart>>,
    version: RwLock<Option<String>>,
}

impl UpdateStore {
    pub fn set_backend(&self, b: Arc<dyn UpdateBackend>) {
        *self.backend.write().unwrap_or_else(|e| e.into_inner()) = Some(b);
    }
    pub fn set_listener(&self, f: Box<dyn Fn(&UpdateStatusDto) + Send + Sync>) {
        *self.listener.write().unwrap_or_else(|e| e.into_inner()) = Some(Arc::from(f));
    }
    pub fn set_restart(&self, f: Box<dyn Fn() + Send + Sync>) {
        *self.restart.write().unwrap_or_else(|e| e.into_inner()) = Some(Arc::from(f));
    }
    /// Phiên bản theo cấu hình Tauri của bundle đang chạy.
    /// Phiên bản app đang chạy (tauri đặt lúc khởi động; mặc định là phiên bản crate app).
    pub fn current_version(&self) -> String {
        self.version.read().unwrap_or_else(|e| e.into_inner()).clone().unwrap_or_else(|| env!("CARGO_PKG_VERSION").into())
    }

    pub fn set_current_version(&self, v: String) {
        *self.version.write().unwrap_or_else(|e| e.into_inner()) = Some(v);
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn backend(&self) -> Option<Arc<dyn UpdateBackend>> {
        self.backend.read().unwrap_or_else(|e| e.into_inner()).clone()
    }

    fn snapshot(&self) -> UpdateStatusDto {
        let enabled = self.backend().is_some();
        let current_version = self.current_version();
        let i = self.lock();
        let c = i.candidate.as_ref();
        UpdateStatusDto {
            phase: if enabled { i.phase.name() } else { "disabled" }.into(),
            current_version,
            version: c.map(|c| c.version()),
            notes: c.and_then(|c| c.notes()),
            date: c.and_then(|c| c.date()),
            downloaded_bytes: i.downloaded,
            total_bytes: i.total,
            checked_at: i.checked_at,
            automatic: i.automatic,
            error: i.error.clone(),
        }
    }

    fn emit(&self) -> UpdateStatusDto {
        let s = self.snapshot();
        let f = self.listener.read().unwrap_or_else(|e| e.into_inner()).clone();
        if let Some(f) = f {
            f(&s);
        }
        s
    }
}

fn disabled() -> CmdError {
    CmdError::new("update_disabled", "bản này không tự cập nhật được")
}

fn nothing_to_do(message: &str) -> CmdError {
    CmdError::new("update_none", message)
}

pub fn status(state: &AppState) -> UpdateStatusDto {
    state.update.snapshot()
}

/// Kiểm feed. Đang có việc chạy thì trả trạng thái hiện tại, không làm gì thêm.
pub fn check(state: &AppState, automatic: bool) -> Result<UpdateStatusDto, CmdError> {
    let u = &state.update;
    let backend = u.backend().ok_or_else(disabled)?;
    let before = {
        let mut i = u.lock();
        if i.phase.running() {
            drop(i);
            return Ok(u.snapshot());
        }
        let before = i.phase;
        i.phase = Phase::Checking;
        i.automatic = automatic;
        i.error = None;
        before
    };
    u.emit();
    let found = backend.check();
    {
        let mut i = u.lock();
        match found {
            Err(e) => {
                i.phase = before;
                i.error = Some(e.clone());
                drop(i);
                u.emit();
                return Err(e);
            }
            Ok(None) => {
                i.phase = Phase::UpToDate;
                i.candidate = None;
                i.bytes = None;
                (i.downloaded, i.total) = (0, None);
            }
            Ok(Some(c)) => {
                // đã tải đúng phiên bản này rồi thì giữ gói (và ứng viên đi cùng gói đó)
                let same = i.bytes.is_some() && i.candidate.as_ref().is_some_and(|old| old.version() == c.version());
                if same {
                    i.phase = Phase::Ready;
                } else {
                    i.phase = Phase::Available;
                    i.candidate = Some(c);
                    i.bytes = None;
                    (i.downloaded, i.total) = (0, None);
                }
            }
        }
        i.checked_at = Some(now_ms());
    }
    Ok(u.emit())
}

/// Tải bản mới đã tìm thấy; gói giữ trong bộ nhớ cho tới khi cài.
pub fn download(state: &AppState) -> Result<UpdateStatusDto, CmdError> {
    let u = &state.update;
    u.backend().ok_or_else(disabled)?;
    let candidate = {
        let mut i = u.lock();
        if i.phase.running() {
            return Err(CmdError::busy("đang kiểm, tải hoặc cài bản cập nhật"));
        }
        if i.phase == Phase::Ready {
            drop(i);
            return Ok(u.snapshot());
        }
        let c = i.candidate.clone().ok_or_else(|| nothing_to_do("chưa tìm thấy bản mới để tải"))?;
        i.phase = Phase::Downloading;
        i.error = None;
        (i.downloaded, i.total) = (0, None);
        c
    };
    u.emit();
    let mut last = Instant::now();
    let result = candidate.download(&mut |done, total| {
        {
            let mut i = u.lock();
            (i.downloaded, i.total) = (done, total);
        }
        if last.elapsed() >= PROGRESS_EVERY || total == Some(done) {
            last = Instant::now();
            u.emit();
        }
    });
    {
        let mut i = u.lock();
        match result {
            Ok(bytes) => {
                i.downloaded = bytes.len() as u64;
                i.bytes = Some(Arc::new(bytes));
                i.phase = Phase::Ready;
            }
            Err(e) => {
                i.phase = Phase::Available;
                i.error = Some(e.clone());
                (i.downloaded, i.total) = (0, None);
                drop(i);
                u.emit();
                return Err(e);
            }
        }
    }
    Ok(u.emit())
}

/// Việc nền đang dời/ghi tệp của người dùng: mở lại app lúc này sẽ cắt ngang. Quét, tải, sao chép vào Thư viện tự làm tiếp được.
fn moving_files(state: &AppState) -> bool {
    state.tasks.list().tasks.iter().any(|t| {
        t.state != TaskState::Queued
            && (matches!(t.kind, TaskKind::LibraryMove | TaskKind::ResolveDuplicates | TaskKind::Export | TaskKind::Other)
                || t.title_key == "task.gfMove")
    })
}

/// Sao lưu dữ liệu, thay app, mở lại. Sao lưu lỗi thì KHÔNG thay app.
pub fn install(state: &AppState) -> Result<(), CmdError> {
    let u = &state.update;
    u.backend().ok_or_else(disabled)?;
    let (candidate, bytes) = {
        let mut i = u.lock();
        if i.phase.running() {
            return Err(CmdError::busy("đang kiểm, tải hoặc cài bản cập nhật"));
        }
        let (Phase::Ready, Some(c), Some(b)) = (i.phase, i.candidate.clone(), i.bytes.clone()) else {
            return Err(nothing_to_do("chưa tải xong bản mới"));
        };
        if moving_files(state) {
            let e = CmdError::new("update_busy", "đang chuyển tệp, chờ xong rồi cài");
            i.error = Some(e.clone());
            drop(i);
            u.emit();
            return Err(e);
        }
        i.phase = Phase::Installing;
        i.error = None;
        (c, b)
    };
    u.emit();
    let result = backup::before_update(state)
        .map_err(|e| CmdError::new("update_backup", e.message))
        .and_then(|_| candidate.install(&bytes));
    if let Err(e) = result {
        {
            let mut i = u.lock();
            i.phase = Phase::Ready;
            i.error = Some(e.clone());
        }
        u.emit();
        return Err(e);
    }
    let restart = u.restart.read().unwrap_or_else(|e| e.into_inner()).clone();
    if let Some(f) = restart {
        f();
    }
    Ok(())
}

/// Lúc mở app: kiểm nền nếu bật cài đặt. Lỗi chỉ ghi vào trạng thái.
pub fn on_boot(state: &Arc<AppState>) {
    let Some(backend) = state.update.backend() else { return };
    let wanted = check_on_launch(state);
    let st = state.clone();
    let _ = std::thread::Builder::new().name("fontatlas-update".into()).spawn(move || {
        backend.cleanup(); // tới được đây nghĩa là bản đang chạy mở được
        if wanted && let Err(e) = check(&st, true) {
            log::warn!("kiểm bản cập nhật lỗi: {}", e.code);
        }
    });
}

pub fn check_on_launch(state: &AppState) -> bool {
    state.with_user(|u| Ok(u.setting(SETTING_CHECK_ON_LAUNCH)?)).ok().flatten().is_none_or(|v| v != "0" && v != "false")
}
