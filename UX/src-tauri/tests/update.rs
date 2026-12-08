//! Tự cập nhật: máy trạng thái (backend giả), sao lưu trước khi thay app, kiểm vị trí cài và gói tải về.
//! Chỉ thư mục tạm; không ra mạng, không đụng app thật.
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use app_lib::dto::tasks::{TaskKind, TaskOutcome, TaskState};
use app_lib::error::CmdError;
use app_lib::services::tasks::TaskSpec;
use app_lib::services::activation::NoActivation;
use app_lib::services::update::{self, UpdateBackend, UpdateCandidate};
use app_lib::services::{backup, boot, settings};
use app_lib::state::{AppDirs, AppState};

fn state(root: &Path) -> Arc<AppState> {
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    st
}

#[derive(Default)]
struct Script {
    check_error: Option<&'static str>,
    available: Option<&'static str>,
    download_error: Option<&'static str>,
    install_error: Option<&'static str>,
}

#[derive(Default)]
struct Log {
    checks: AtomicUsize,
    installs: AtomicUsize,
    restarts: AtomicUsize,
    /// số gói sao lưu đã có tại thời điểm thay app
    backups_at_install: AtomicUsize,
}

struct Fake {
    script: Mutex<Script>,
    log: Arc<Log>,
    backups: PathBuf,
    during_download: Mutex<Option<Box<dyn FnMut() + Send>>>,
}

struct Candidate {
    fake: Arc<Fake>,
    version: String,
}

struct Backend(Arc<Fake>);

impl UpdateBackend for Backend {
    fn check(&self) -> Result<Option<Arc<dyn UpdateCandidate>>, CmdError> {
        self.0.log.checks.fetch_add(1, Ordering::SeqCst);
        let s = self.0.script.lock().unwrap();
        if let Some(code) = s.check_error {
            return Err(CmdError::new(code, "giả"));
        }
        Ok(s.available.map(|v| Arc::new(Candidate { fake: self.0.clone(), version: v.into() }) as Arc<dyn UpdateCandidate>))
    }
}

impl UpdateCandidate for Candidate {
    fn version(&self) -> String {
        self.version.clone()
    }
    fn notes(&self) -> Option<String> {
        Some("ghi chú".into())
    }
    fn date(&self) -> Option<String> {
        None
    }
    fn download(&self, progress: &mut dyn FnMut(u64, Option<u64>)) -> Result<Vec<u8>, CmdError> {
        progress(0, Some(10));
        progress(10, Some(10));
        if let Some(f) = self.fake.during_download.lock().unwrap().as_mut() {
            f();
        }
        match self.fake.script.lock().unwrap().download_error {
            Some(code) => Err(CmdError::new(code, "giả")),
            None => Ok(vec![1; 10]),
        }
    }
    fn install(&self, bytes: &[u8]) -> Result<(), CmdError> {
        assert_eq!(bytes.len(), 10);
        let n = std::fs::read_dir(&self.fake.backups).map(|r| r.count()).unwrap_or(0);
        self.fake.log.backups_at_install.store(n, Ordering::SeqCst);
        self.fake.log.installs.fetch_add(1, Ordering::SeqCst);
        match self.fake.script.lock().unwrap().install_error {
            Some(code) => Err(CmdError::new(code, "giả")),
            None => Ok(()),
        }
    }
}

type Phases = Arc<Mutex<Vec<String>>>;

fn wire(st: &Arc<AppState>, script: Script) -> (Arc<Fake>, Phases) {
    let log = Arc::new(Log::default());
    let fake = Arc::new(Fake { script: Mutex::new(script), log: log.clone(), backups: backup::dir(st), during_download: Mutex::new(None) });
    st.update.set_backend(Arc::new(Backend(fake.clone())));
    let phases: Phases = Default::default();
    let p = phases.clone();
    st.update.set_listener(Box::new(move |s| p.lock().unwrap().push(s.phase.clone())));
    st.update.set_restart(Box::new(move || {
        log.restarts.fetch_add(1, Ordering::SeqCst);
    }));
    (fake, phases)
}

fn available() -> Script {
    Script { available: Some("0.9.1"), ..Default::default() }
}

#[test]
fn without_a_backend_updating_is_disabled() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let s = update::status(&st);
    assert_eq!(s.phase, "disabled");
    assert_eq!(s.current_version, env!("CARGO_PKG_VERSION"));
    assert_eq!(update::check(&st, false).unwrap_err().code, "update_disabled");
    assert_eq!(update::download(&st).unwrap_err().code, "update_disabled");
    assert_eq!(update::install(&st).unwrap_err().code, "update_disabled");
}

#[test]
fn check_reports_up_to_date_or_the_new_version() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let (fake, phases) = wire(&st, Script::default());
    assert_eq!(update::status(&st).phase, "idle");
    assert_eq!(update::check(&st, false).unwrap().phase, "upToDate");
    fake.script.lock().unwrap().available = Some("0.9.1");
    let s = update::check(&st, false).unwrap();
    assert_eq!((s.phase.as_str(), s.version.as_deref(), s.notes.as_deref()), ("available", Some("0.9.1"), Some("ghi chú")));
    assert!(s.checked_at.is_some() && !s.automatic && s.error.is_none());
    assert_eq!(*phases.lock().unwrap(), ["checking", "upToDate", "checking", "available"]);
}

#[test]
fn a_failed_check_is_kept_in_status_and_clears_on_the_next_one() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let (fake, _) = wire(&st, Script { check_error: Some("update_network"), ..Default::default() });
    assert_eq!(update::check(&st, true).unwrap_err().code, "update_network");
    let s = update::status(&st);
    assert_eq!((s.phase.as_str(), s.automatic), ("idle", true));
    assert_eq!(s.error.unwrap().code, "update_network");
    fake.script.lock().unwrap().check_error = None;
    assert!(update::check(&st, false).unwrap().error.is_none());
}

#[test]
fn download_then_install_backs_up_first_and_relaunches() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let (fake, phases) = wire(&st, available());
    assert_eq!(update::install(&st).unwrap_err().code, "update_none", "chưa tải thì chưa cài được");
    update::check(&st, false).unwrap();
    let s = update::download(&st).unwrap();
    assert_eq!((s.phase.as_str(), s.downloaded_bytes, s.total_bytes), ("ready", 10, Some(10)));
    assert!(backup::status(&st).unwrap().backups.is_empty(), "chưa sao lưu khi mới tải");
    update::install(&st).unwrap();
    assert_eq!(fake.log.installs.load(Ordering::SeqCst), 1);
    assert_eq!(fake.log.backups_at_install.load(Ordering::SeqCst), 1, "gói sao lưu phải có TRƯỚC khi thay app");
    assert_eq!(backup::status(&st).unwrap().backups[0].kind, "auto");
    assert_eq!(fake.log.restarts.load(Ordering::SeqCst), 1);
    let seen = phases.lock().unwrap();
    assert!(seen.contains(&"downloading".to_string()) && seen.last().unwrap() == "installing");
}

#[test]
fn failures_keep_a_retryable_phase_and_never_relaunch() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let (fake, _) = wire(&st, Script { download_error: Some("update_signature"), ..available() });
    update::check(&st, false).unwrap();
    assert_eq!(update::download(&st).unwrap_err().code, "update_signature");
    let s = update::status(&st);
    assert_eq!((s.phase.as_str(), s.error.unwrap().code.as_str()), ("available", "update_signature"));
    assert_eq!(update::install(&st).unwrap_err().code, "update_none", "gói sai chữ ký không được giữ lại để cài");

    fake.script.lock().unwrap().download_error = None;
    fake.script.lock().unwrap().install_error = Some("update_install");
    update::download(&st).unwrap();
    assert_eq!(update::install(&st).unwrap_err().code, "update_install");
    let s = update::status(&st);
    assert_eq!((s.phase.as_str(), s.error.unwrap().code.as_str()), ("ready", "update_install"));
    assert_eq!(fake.log.restarts.load(Ordering::SeqCst), 0);
}

#[test]
fn a_failed_backup_stops_the_install() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let (fake, _) = wire(&st, available());
    update::check(&st, false).unwrap();
    update::download(&st).unwrap();
    std::fs::write(backup::dir(&st), b"khong phai thu muc").unwrap();
    assert_eq!(update::install(&st).unwrap_err().code, "update_backup");
    assert_eq!(fake.log.installs.load(Ordering::SeqCst), 0);
    assert_eq!(fake.log.restarts.load(Ordering::SeqCst), 0);
    assert_eq!(update::status(&st).phase, "ready");
}

#[test]
fn checking_while_a_download_runs_does_not_restart_the_flow() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let (fake, _) = wire(&st, available());
    update::check(&st, false).unwrap();
    let inner = st.clone();
    *fake.during_download.lock().unwrap() = Some(Box::new(move || {
        assert_eq!(update::check(&inner, false).unwrap().phase, "downloading");
        assert_eq!(update::download(&inner).unwrap_err().code, "busy");
    }));
    assert_eq!(update::download(&st).unwrap().phase, "ready");
    assert_eq!(fake.log.checks.load(Ordering::SeqCst), 1);
    // kiểm lại khi đã tải xong cùng phiên bản: giữ gói đã tải
    assert_eq!(update::check(&st, false).unwrap().phase, "ready");
}

#[test]
fn launch_check_follows_the_setting_which_is_on_by_default() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let (fake, _) = wire(&st, available());
    assert!(settings::get_settings(&st).unwrap().update_check_on_launch);
    st.with_user(|u| Ok(u.set_setting(update::SETTING_CHECK_ON_LAUNCH, "0")?)).unwrap();
    assert!(!settings::get_settings(&st).unwrap().update_check_on_launch);
    update::on_boot(&st);
    std::thread::sleep(Duration::from_millis(200));
    assert_eq!(fake.log.checks.load(Ordering::SeqCst), 0);

    st.with_user(|u| Ok(u.set_setting(update::SETTING_CHECK_ON_LAUNCH, "1")?)).unwrap();
    update::on_boot(&st);
    for _ in 0..200 {
        if update::status(&st).phase == "available" {
            break;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    let s = update::status(&st);
    assert_eq!((s.phase.as_str(), s.automatic), ("available", true));
}

/// Mở lại app giữa lúc đang chuyển tệp sẽ cắt ngang việc đó.
#[test]
fn install_waits_while_files_are_being_moved() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let (fake, _) = wire(&st, available());
    update::check(&st, false).unwrap();
    update::download(&st).unwrap();
    for (kind, title) in [
        (TaskKind::LibraryMove, "task.libMove"),
        (TaskKind::ResolveDuplicates, "task.resolveDuplicates"),
        (TaskKind::Export, "task.organize"),
        (TaskKind::Other, "task.import"),
        (TaskKind::OnlineDownload, "task.gfMove"),
    ] {
        let id = st.tasks.begin(None, TaskSpec::new(kind, title), TaskState::Running);
        assert_eq!(update::install(&st).unwrap_err().code, "update_busy", "{title}");
        st.tasks.finish(&id, TaskOutcome::Done, None);
    }
    assert_eq!(fake.log.installs.load(Ordering::SeqCst), 0);
    assert!(backup::status(&st).unwrap().backups.is_empty());
    assert_eq!(update::status(&st).phase, "ready");
    // việc đọc (quét) không cản
    st.tasks.begin(None, TaskSpec::new(TaskKind::Scan, "task.scan"), TaskState::Running);
    update::install(&st).unwrap();
}

#[test]
fn repeated_failed_installs_do_not_push_out_other_backups() {
    let d = tempfile::tempdir().unwrap();
    let st = state(d.path());
    let manual = backup::now(&st).unwrap();
    let safety = backup::restore(&st, &manual.id, &[]).unwrap().safety_id.unwrap();
    app_lib::services::organized::pack_restore_cancel(&st);
    wire(&st, Script { install_error: Some("update_install"), ..available() });
    update::check(&st, false).unwrap();
    update::download(&st).unwrap();
    for _ in 0..(backup::KEEP + 3) {
        std::thread::sleep(Duration::from_millis(5)); // id gói = ms
        assert_eq!(update::install(&st).unwrap_err().code, "update_install");
    }
    let list = backup::status(&st).unwrap().backups;
    assert!(list.iter().any(|b| b.id == safety), "bản an toàn trước khôi phục còn nguyên");
    assert!(list.iter().all(|b| b.kind == "manual" || b.kind == "auto"), "giao diện chỉ biết hai loại");
    assert_eq!(list.len(), backup::KEEP + 2, "manual + safety + KEEP bản trước cập nhật");
}
