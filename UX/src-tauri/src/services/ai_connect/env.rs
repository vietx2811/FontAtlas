//! Môi trường của "Kết nối AI": mọi đường dẫn và việc gọi CLI đi qua đây, lõi không tự đọc HOME.
use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::error::CmdError;

/// Biến chọn HOME giả cho bản chạy riêng (bản debug, hoặc có `FONTATLAS_DATA_DIR`).
pub const FAKE_HOME_VAR: &str = "FONTATLAS_AI_HOME";
const CLI_TIMEOUT: Duration = Duration::from_secs(30);

/// Một lần gọi CLI: đường dẫn tuyệt đối, đối số tách rời, không qua shell.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CliCall {
    pub program: PathBuf,
    pub args: Vec<String>,
    pub home: PathBuf,
    pub codex_home: PathBuf,
    pub path: OsString,
}

impl CliCall {
    /// Lệnh sẽ chạy. `HOME`/`CODEX_HOME` bị ghi đè và `CLAUDE_CONFIG_DIR` bị bỏ để CLI không đụng cấu hình nào khác;
    /// stdout/stderr bỏ đi (có thể chứa token).
    pub fn command(&self) -> Command {
        let mut c = Command::new(&self.program);
        c.args(&self.args)
            .env("HOME", &self.home)
            .env("CODEX_HOME", &self.codex_home)
            .env("PATH", &self.path)
            .env_remove("CLAUDE_CONFIG_DIR")
            .current_dir(&self.home)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        c
    }
}

/// `true` = thoát mã 0. Kết quả thật luôn được xác nhận bằng cách đọc lại file.
pub type CliRunner = Arc<dyn Fn(&CliCall) -> bool + Send + Sync>;

pub fn run_with_timeout(call: &CliCall, timeout: Duration) -> bool {
    let Ok(mut child) = call.command().spawn() else { return false };
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return status.success(),
            Ok(None) if start.elapsed() < timeout => std::thread::sleep(Duration::from_millis(50)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return false;
            }
        }
    }
}

#[derive(Clone)]
pub struct Env {
    pub home: PathBuf,
    pub codex_home: PathBuf,
    /// Thư mục chứa các bundle `.app`.
    pub app_roots: Vec<PathBuf>,
    /// Thư mục tìm CLI, theo thứ tự ưu tiên.
    pub cli_search_paths: Vec<PathBuf>,
    /// File chạy của app này, đúng như sẽ ghi vào cấu hình.
    pub app_command: PathBuf,
    pub run_cli: CliRunner,
}

impl Env {
    /// Mọi thứ nằm dưới `home` (bản chạy riêng và test).
    pub fn under(home: &Path, app_command: PathBuf, run_cli: CliRunner) -> Env {
        Env {
            home: home.to_path_buf(),
            codex_home: home.join(".codex"),
            app_roots: vec![home.join("Applications")],
            cli_search_paths: vec![home.join(".local/bin")],
            app_command,
            run_cli,
        }
    }

    /// Môi trường của tiến trình đang chạy. Bản chạy riêng chỉ được dùng HOME giả (`isolated_build` nếu không có).
    pub fn from_process() -> Result<Env, CmdError> {
        let app_command = std::env::current_exe().map_err(|e| CmdError::app_io("current_exe", &e))?;
        let run_cli: CliRunner = Arc::new(|call| run_with_timeout(call, CLI_TIMEOUT));
        let real = std::env::var_os("HOME").filter(|h| !h.is_empty()).map(PathBuf::from);
        if crate::state::is_private_run() {
            let reals: Vec<PathBuf> = real.into_iter().chain(account_home()).collect();
            let home = isolated_home(std::env::var_os(FAKE_HOME_VAR).as_deref(), &reals)?;
            return Ok(Env::under(&home, app_command, run_cli));
        }
        let home = real.or_else(account_home).ok_or_else(|| CmdError::new("io_failed", "no home directory"))?;
        let codex_home = std::env::var_os("CODEX_HOME").filter(|h| !h.is_empty()).map(PathBuf::from).unwrap_or_else(|| home.join(".codex"));
        Ok(Env {
            codex_home,
            app_roots: vec![PathBuf::from("/Applications"), home.join("Applications")],
            cli_search_paths: vec![home.join(".local/bin"), PathBuf::from("/opt/homebrew/bin"), PathBuf::from("/usr/local/bin")],
            home,
            app_command,
            run_cli,
        })
    }

    /// `~/…` để hiển thị.
    pub fn display(&self, path: &Path) -> String {
        match path.strip_prefix(&self.home) {
            Ok(rest) => format!("~/{}", rest.to_string_lossy().replace(std::path::MAIN_SEPARATOR, "/")),
            Err(_) => path.display().to_string(),
        }
    }

    /// CLI đầu tiên tìm thấy (chạy được) trong `cli_search_paths` rồi `extra`.
    pub fn find_cli(&self, name: &str, extra: &[PathBuf]) -> Option<PathBuf> {
        self.cli_search_paths.iter().chain(extra).map(|d| d.join(name)).find(|p| is_executable(p))
    }

    /// Bundle id của các app trong `app_roots`.
    pub fn installed_bundles(&self) -> std::collections::HashSet<String> {
        self.app_roots
            .iter()
            .filter_map(|r| std::fs::read_dir(r).ok())
            .flat_map(|d| d.flatten())
            .map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|x| x == "app"))
            .filter_map(|p| plist::Value::from_file(p.join("Contents/Info.plist")).ok())
            .filter_map(|v| v.as_dictionary()?.get("CFBundleIdentifier")?.as_string().map(str::to_string))
            .collect()
    }

    pub fn call(&self, program: &Path, args: &[&str]) -> bool {
        let dirs = program.parent().map(Path::to_path_buf).into_iter().chain(self.cli_search_paths.iter().cloned());
        let dirs = dirs.chain([PathBuf::from("/usr/bin"), PathBuf::from("/bin")]);
        (self.run_cli)(&CliCall {
            program: program.to_path_buf(),
            args: args.iter().map(|a| a.to_string()).collect(),
            home: self.home.clone(),
            codex_home: self.codex_home.clone(),
            path: std::env::join_paths(dirs).unwrap_or_default(),
        })
    }
}

fn is_executable(p: &Path) -> bool {
    let Ok(m) = std::fs::metadata(p) else { return false };
    #[cfg(unix)]
    let exec = std::os::unix::fs::PermissionsExt::mode(&m.permissions()) & 0o111 != 0;
    #[cfg(not(unix))]
    let exec = true;
    m.is_file() && exec
}

/// HOME giả cho bản chạy riêng: phải đặt, phải tồn tại và KHÔNG trỏ (kể cả qua symlink) về HOME thật.
pub fn isolated_home(fake: Option<&OsStr>, real_homes: &[PathBuf]) -> Result<PathBuf, CmdError> {
    let refuse = || CmdError::new("isolated_build", format!("set {FAKE_HOME_VAR} to a throwaway home directory"));
    let fake = fake.filter(|f| !f.is_empty()).ok_or_else(refuse)?;
    let fake = std::fs::canonicalize(fake).map_err(|_| refuse())?;
    if !fake.is_dir() || real_homes.iter().any(|r| same_dir(r, &fake)) {
        return Err(refuse());
    }
    Ok(fake)
}

/// Cùng một thư mục. So cả (thiết bị, inode): firmlink của macOS (`/System/Volumes/Data/…`) không bị `canonicalize` gỡ.
fn same_dir(real: &Path, canonical: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if let (Ok(a), Ok(b)) = (std::fs::metadata(real), std::fs::metadata(canonical))
            && (a.dev(), a.ino()) == (b.dev(), b.ino())
        {
            return true;
        }
    }
    std::fs::canonicalize(real).is_ok_and(|r| r == canonical)
}

/// HOME theo tài khoản hệ thống (không phụ thuộc biến môi trường).
#[cfg(unix)]
fn account_home() -> Option<PathBuf> {
    use std::os::unix::ffi::OsStrExt;
    let mut buf = vec![0 as libc::c_char; 16 * 1024];
    let mut pw: libc::passwd = unsafe { std::mem::zeroed() };
    let mut out: *mut libc::passwd = std::ptr::null_mut();
    // SAFETY: mọi con trỏ trỏ vào bộ nhớ sống suốt lời gọi; `pw_dir` trỏ vào `buf` và được chép ra ngay.
    let rc = unsafe { libc::getpwuid_r(libc::getuid(), &mut pw, buf.as_mut_ptr(), buf.len(), &mut out) };
    if rc != 0 || out.is_null() || pw.pw_dir.is_null() {
        return None;
    }
    let dir = unsafe { std::ffi::CStr::from_ptr(pw.pw_dir) };
    Some(PathBuf::from(OsStr::from_bytes(dir.to_bytes())))
}

#[cfg(not(unix))]
fn account_home() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE").map(PathBuf::from)
}

/// Chỗ đặt app không bền thì không ghi đường dẫn vào cấu hình: không phải bundle Font Atlas (kể cả `cargo run`),
/// App Translocation, thư mục tạm, ổ chỉ đọc (DMG).
pub fn is_stable_location(command: &Path) -> bool {
    let Some(text) = command.to_str() else { return false };
    if !command.ends_with("Font Atlas.app/Contents/MacOS/app") || text.contains("/AppTranslocation/") {
        return false;
    }
    let temp = [std::env::temp_dir(), "/tmp".into(), "/private/tmp".into(), "/var/folders".into(), "/private/var/folders".into()];
    !temp.iter().any(|t| command.starts_with(t)) && !on_read_only_volume(command)
}

#[cfg(unix)]
fn on_read_only_volume(path: &Path) -> bool {
    use std::os::unix::ffi::OsStrExt;
    let Some(existing) = path.ancestors().find(|p| p.exists()) else { return false };
    // `/` trên macOS là ổ hệ thống chỉ đọc: chỉ có nghĩa khi chính app nằm ở đó
    if existing == Path::new("/") {
        return false;
    }
    let Ok(c) = std::ffi::CString::new(existing.as_os_str().as_bytes()) else { return false };
    let mut st: libc::statvfs = unsafe { std::mem::zeroed() };
    // SAFETY: `c` kết thúc bằng NUL, `st` là bộ nhớ hợp lệ để ghi.
    unsafe { libc::statvfs(c.as_ptr(), &mut st) == 0 && st.f_flag & libc::ST_RDONLY != 0 }
}

#[cfg(not(unix))]
fn on_read_only_volume(_: &Path) -> bool {
    false
}
