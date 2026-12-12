//! Backend thật của tự cập nhật: `tauri-plugin-updater` (feed `latest.json`, gói `.app.tar.gz` ký minisign).
//! Plugin lo kiểm feed, tải và kiểm chữ ký. Bước THAY APP làm ở đây, không dùng `Update::install` của plugin: nó xoá bản cũ ngay cả khi
//! đổi chỗ lỗi, và khi bị từ chối quyền thì xin mật khẩu quản trị rồi `rm -rf`. Các chốt:
//! 1. chỉ thay một bundle `.app` thật, ghi được;
//! 2. gói phải đúng app và đúng phiên bản feed đã báo (chữ ký cập nhật không ràng buộc số phiên bản);
//! 3. bản giải nén phải qua `codesign --verify` (bản ký ad-hoc hỏng niêm phong thì macOS không chạy);
//! 4. đổi chỗ nguyên tử, bản cũ giữ cạnh app cho tới khi bản mới mở được.
use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use serde_json::json;
use tauri::{AppHandle, Runtime, Url};
use tauri_plugin_updater::{Error as PluginError, Update, UpdaterExt};

use crate::error::CmdError;
use crate::services::update::{UpdateBackend, UpdateCandidate};

/// Bản debug: địa chỉ feed thử (bản release bỏ qua).
pub const ENV_URL: &str = "FONTATLAS_UPDATE_URL";
/// Bản debug: khoá công khai TEST đi cùng feed thử (bản release bỏ qua).
pub const ENV_PUBKEY: &str = "FONTATLAS_UPDATE_PUBKEY";

const CHECK_TIMEOUT: Duration = Duration::from_secs(30);
/// Tải về đứng yên quá lâu thì bỏ (không giới hạn tổng thời gian tải).
const STALL_TIMEOUT: Duration = Duration::from_secs(60);

/// Nơi lấy bản cập nhật. `endpoints` rỗng: theo `tauri.conf.json` (hai endpoint: FontAtlas-releases rồi FontAtlas; plugin thử lần lượt,
/// endpoint trước không trả lời thì sang endpoint sau).
#[derive(Debug, Clone)]
pub struct Source {
    pub endpoints: Vec<Url>,
    pub pubkey: String,
}

/// `None` = bản này không tự cập nhật. Bản debug chỉ chạy khi chỉ định feed (không ra mạng thật khi chạy thử/test).
pub fn source(debug: bool, env_url: Option<&str>, env_pubkey: Option<&str>, conf_pubkey: &str) -> Option<Source> {
    let (endpoints, pubkey) = if debug {
        // Nhiều địa chỉ cách nhau bằng khoảng trắng hoặc dấu phẩy, đúng thứ tự thử; một địa chỉ hỏng thì bỏ cả feed thử.
        let list = env_url?.split(|c: char| c.is_whitespace() || c == ',').filter(|x| !x.is_empty()).map(|x| x.parse::<Url>().ok()).collect::<Option<Vec<_>>>()?;
        if list.is_empty() {
            return None;
        }
        (list, env_pubkey.unwrap_or(conf_pubkey))
    } else {
        (Vec::new(), conf_pubkey)
    };
    (!pubkey.trim().is_empty()).then(|| Source { endpoints, pubkey: pubkey.trim().to_string() })
}

fn location(reason: &str, path: &Path) -> CmdError {
    CmdError::new("update_location", format!("không thay được app ở {}", path.display())).with_detail(json!({ "reason": reason }))
}

/// Bundle sẽ bị thay, suy từ đường dẫn file chạy; lỗi `update_location` nếu thay không được.
/// `detail.reason`: `not_bundle` | `translocated` | `read_only`.
pub fn install_target(exe: &Path) -> Result<PathBuf, CmdError> {
    let named = |p: &Path, n: &str| p.file_name().is_some_and(|f| f == n);
    let app = exe
        .parent()
        .filter(|m| named(m, "MacOS"))
        .and_then(Path::parent)
        .filter(|c| named(c, "Contents"))
        .and_then(Path::parent)
        .filter(|a| a.extension().is_some_and(|e| e == "app") && a.join("Contents/Info.plist").is_file())
        .ok_or_else(|| location("not_bundle", exe))?;
    // macOS chạy app còn quarantine từ một bản sao chỉ đọc ở đường dẫn ngẫu nhiên
    if app.components().any(|c| c.as_os_str() == "AppTranslocation") {
        return Err(location("translocated", app));
    }
    let parent = app.parent().ok_or_else(|| location("not_bundle", app))?;
    // ghi thử cạnh bundle (nơi đặt bản mới), và chính bundle phải ghi được thì mới dời được
    let probe = parent.join(format!(".fontatlas-probe-{}", std::process::id()));
    if std::fs::create_dir(&probe).is_err() {
        return Err(location("read_only", app));
    }
    let _ = std::fs::remove_dir(&probe);
    let c_app = c_path(app).ok_or_else(|| location("read_only", app))?;
    // SAFETY: chuỗi C hợp lệ, sống hết lời gọi
    if unsafe { libc::access(c_app.as_ptr(), libc::W_OK) } != 0 {
        return Err(location("read_only", app));
    }
    Ok(app.to_path_buf())
}

fn c_path(p: &Path) -> Option<std::ffi::CString> {
    use std::os::unix::ffi::OsStrExt;
    std::ffi::CString::new(p.as_os_str().as_bytes()).ok()
}

/// Tiền tố thư mục tạm đặt cạnh app; chỉ thư mục mang tiền tố này VÀ chứa `old.app` mới bị dọn.
const STAGE_PREFIX: &str = ".fontatlas-update-";
const OLD_APP: &str = "old.app";

/// Đổi chỗ nguyên tử hai thư mục (APFS). `false`: ổ không hỗ trợ hoặc bị từ chối.
#[cfg(target_os = "macos")]
fn swap(a: &Path, b: &Path) -> bool {
    let (Some(a), Some(b)) = (c_path(a), c_path(b)) else { return false };
    // SAFETY: hai chuỗi C hợp lệ, sống hết lời gọi
    unsafe { libc::renamex_np(a.as_ptr(), b.as_ptr(), libc::RENAME_SWAP) == 0 }
}

#[cfg(not(target_os = "macos"))]
fn swap(_: &Path, _: &Path) -> bool {
    false
}

fn install_failed(app: &Path, e: &std::io::Error) -> CmdError {
    if e.kind() == std::io::ErrorKind::PermissionDenied {
        location("read_only", app)
    } else {
        CmdError::new("update_install", e.to_string())
    }
}

/// Giải nén vào `stage`, kiểm niêm phong, rồi đưa vào chỗ của `app`. Mọi lỗi đều giữ nguyên app đang cài.
fn stage_and_swap(bytes: &[u8], app: &Path, stage: &Path) -> Result<(), CmdError> {
    let fail = |e: std::io::Error| install_failed(app, &e);
    let new = stage.join("new");
    std::fs::create_dir_all(&new).map_err(fail)?;
    let mut archive = tar::Archive::new(flate2::read::GzDecoder::new(Cursor::new(bytes)));
    for entry in archive.entries().map_err(fail)? {
        // `unpack_in` từ chối đường dẫn thoát ra ngoài thư mục đích
        if !entry.map_err(fail)?.unpack_in(&new).map_err(fail)? {
            return Err(mismatch("gói có đường dẫn không an toàn"));
        }
    }
    let staged = std::fs::read_dir(&new)
        .map_err(fail)?
        .flatten()
        .map(|e| e.path())
        .find(|p| p.extension().is_some_and(|e| e == "app"))
        .ok_or_else(|| mismatch("gói không có .app"))?;
    let seal = std::process::Command::new("/usr/bin/codesign").args(["--verify", "--deep", "--strict"]).arg(&staged).output().map_err(fail)?;
    if !seal.status.success() {
        return Err(mismatch(format!("chữ ký của bản mới không hợp lệ: {}", String::from_utf8_lossy(&seal.stderr).trim())));
    }
    let old = stage.join(OLD_APP);
    if swap(&staged, app) {
        // `staged` giờ là bản CŨ; không dời được cũng không sao (chỉ là không tự dọn)
        let _ = std::fs::rename(&staged, &old);
        return Ok(());
    }
    // ổ không có đổi chỗ nguyên tử: hai lần đổi tên, lỗi lần hai thì trả bản cũ về
    std::fs::rename(app, &old).map_err(fail)?;
    if let Err(e) = std::fs::rename(&staged, app) {
        let _ = std::fs::rename(&old, app);
        return Err(fail(e));
    }
    Ok(())
}

fn replace_app(bytes: &[u8], app: &Path) -> Result<(), CmdError> {
    let parent = app.parent().ok_or_else(|| location("not_bundle", app))?;
    let stage = parent.join(format!("{STAGE_PREFIX}{}-{}", std::process::id(), crate::services::dup_resolve::now_ms()));
    std::fs::create_dir(&stage).map_err(|e| install_failed(app, &e))?;
    let done = stage_and_swap(bytes, app, &stage);
    // còn `old.app` khi lỗi nghĩa là chưa trả về được: TUYỆT ĐỐI không xoá
    if done.is_err() && !stage.join(OLD_APP).exists() {
        let _ = std::fs::remove_dir_all(&stage);
    }
    done
}

/// Xoá các bản cũ còn giữ cạnh `app` (gọi khi bản đang chạy đã mở được).
fn remove_previous(app: &Path) {
    let Some(parent) = app.parent() else { return };
    let Ok(rd) = std::fs::read_dir(parent) else { return };
    for e in rd.flatten() {
        if e.file_name().to_string_lossy().starts_with(STAGE_PREFIX) && e.path().join(OLD_APP).is_dir() {
            let _ = std::fs::remove_dir_all(e.path());
        }
    }
}

fn mismatch(message: impl Into<String>) -> CmdError {
    CmdError::new("update_mismatch", message)
}

/// `<Tên>.app/Contents/Info.plist` trong gói phải đúng identifier và phiên bản đã báo.
fn verify_archive(bytes: &[u8], version: &str, identifier: &str) -> Result<(), CmdError> {
    let bad = |e: std::io::Error| mismatch(format!("gói cập nhật không đọc được: {e}"));
    let mut archive = tar::Archive::new(flate2::read::GzDecoder::new(Cursor::new(bytes)));
    for entry in archive.entries().map_err(bad)? {
        let mut entry = entry.map_err(bad)?;
        let path = entry.path().map_err(bad)?.into_owned();
        let tail: Vec<_> = path.iter().skip(1).collect();
        if tail != ["Contents", "Info.plist"] {
            continue;
        }
        let mut data = Vec::new();
        entry.read_to_end(&mut data).map_err(bad)?;
        let info = plist::Value::from_reader(Cursor::new(data)).map_err(|e| mismatch(format!("Info.plist trong gói hỏng: {e}")))?;
        let get = |k: &str| info.as_dictionary().and_then(|d| d.get(k)).and_then(|v| v.as_string()).unwrap_or_default().to_string();
        let (got_id, got_version) = (get("CFBundleIdentifier"), get("CFBundleShortVersionString"));
        return if got_id != identifier {
            Err(mismatch(format!("gói là của app khác: {got_id}")))
        } else if got_version != version {
            Err(mismatch(format!("gói là bản {got_version}, feed báo {version}")))
        } else {
            Ok(())
        };
    }
    Err(mismatch("gói không có Info.plist"))
}

fn map(e: PluginError) -> CmdError {
    let code = match &e {
        PluginError::Reqwest(r) if r.is_decode() => "update_feed",
        PluginError::Reqwest(_) | PluginError::Network(_) => "update_network",
        PluginError::ReleaseNotFound
        | PluginError::Serialization(_)
        | PluginError::TargetNotFound(_)
        | PluginError::Semver(_)
        | PluginError::UrlParse(_) => "update_feed",
        PluginError::Minisign(_) | PluginError::Base64(_) | PluginError::SignatureUtf8(_) => "update_signature",
        _ => "update_install",
    };
    CmdError::new(code, e.to_string())
}

pub struct TauriBackend<R: Runtime> {
    app: AppHandle<R>,
    source: Source,
    /// Chỉ test đặt; mặc định là file đang chạy.
    exe: Option<PathBuf>,
}

impl<R: Runtime> TauriBackend<R> {
    pub fn new(app: AppHandle<R>, source: Source, exe: Option<PathBuf>) -> Self {
        TauriBackend { app, source, exe }
    }
}

impl<R: Runtime> TauriBackend<R> {
    fn exe(&self) -> Result<PathBuf, CmdError> {
        match &self.exe {
            Some(p) => Ok(p.clone()),
            None => std::env::current_exe().map_err(|e| CmdError::app_io("update_check", &e)),
        }
    }
}

impl<R: Runtime> UpdateBackend for TauriBackend<R> {
    fn cleanup(&self) {
        if let Ok(app) = self.exe().and_then(|e| install_target(&e)) {
            remove_previous(&app);
        }
    }

    fn check(&self) -> Result<Option<Arc<dyn UpdateCandidate>>, CmdError> {
        let exe = self.exe()?;
        let mut b = self
            .app
            .updater_builder()
            .pubkey(self.source.pubkey.clone())
            .executable_path(&exe)
            .timeout(CHECK_TIMEOUT)
            .configure_client(|c| c.read_timeout(STALL_TIMEOUT));
        if !self.source.endpoints.is_empty() {
            b = b.endpoints(self.source.endpoints.clone()).map_err(map)?;
        }
        let updater = b.build().map_err(map)?;
        let found = tauri::async_runtime::block_on(updater.check()).map_err(map)?;
        let identifier = self.app.config().identifier.clone();
        Ok(found.map(|update| Arc::new(Candidate { update, exe, identifier }) as Arc<dyn UpdateCandidate>))
    }
}

struct Candidate {
    update: Update,
    exe: PathBuf,
    identifier: String,
}

impl UpdateCandidate for Candidate {
    fn version(&self) -> String {
        self.update.version.clone()
    }
    fn notes(&self) -> Option<String> {
        self.update.body.clone()
    }
    fn date(&self) -> Option<String> {
        self.update.date.map(|d| d.to_string())
    }
    fn download(&self, progress: &mut dyn FnMut(u64, Option<u64>)) -> Result<Vec<u8>, CmdError> {
        install_target(&self.exe)?; // biết trước là không cài được thì đừng tải
        let mut done = 0u64;
        let bytes = tauri::async_runtime::block_on(self.update.download(
            |chunk, total| {
                done += chunk as u64;
                progress(done, total);
            },
            || {},
        ))
        .map_err(map)?;
        verify_archive(&bytes, &self.update.version, &self.identifier)?;
        Ok(bytes)
    }
    fn install(&self, bytes: &[u8]) -> Result<(), CmdError> {
        let app = install_target(&self.exe)?;
        replace_app(bytes, &app)
    }
}

/// Gắn tự cập nhật vào app đang chạy (gọi trong `setup`, trước khi boot). Không có nguồn thì để tắt.
pub fn attach(app: &AppHandle, state: &crate::state::AppState) {
    use tauri::Emitter;
    state.update.set_current_version(app.package_info().version.to_string());
    if !cfg!(target_os = "macos") {
        return;
    }
    let conf_pubkey = app.config().plugins.0.get("updater").and_then(|v| v.get("pubkey")).and_then(|v| v.as_str()).unwrap_or_default().to_string();
    let env = |k: &str| std::env::var(k).ok();
    let (url, key) = (env(ENV_URL), env(ENV_PUBKEY));
    let Some(src) = source(cfg!(debug_assertions), url.as_deref(), key.as_deref(), &conf_pubkey) else { return };
    state.update.set_backend(Arc::new(TauriBackend::new(app.clone(), src, None)));
    let h = app.clone();
    state.update.set_listener(Box::new(move |s| {
        let _ = h.emit(crate::services::update::EVENT, s);
    }));
    let h = app.clone();
    // request_restart phát RunEvent::Exit: font phiên được gỡ và worker dừng gọn trước khi mở lại
    state.update.set_restart(Box::new(move || h.request_restart()));
}
