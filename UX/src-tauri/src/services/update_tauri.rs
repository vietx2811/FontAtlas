//! Backend thật của tự cập nhật: `tauri-plugin-updater` (feed `latest.json`, gói `.app.tar.gz` ký minisign).
//! Plugin kiểm chữ ký khi tải. Ở đây thêm hai chốt mà plugin không có:
//! 1. chỉ thay một bundle `.app` thật, ghi được, cùng ổ với thư mục tạm (plugin sẽ thay cả thư mục chứa binary nếu không phải bundle);
//! 2. gói tải về phải đúng app và đúng phiên bản feed đã báo (chữ ký không ràng buộc số phiên bản).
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

/// Nơi lấy bản cập nhật. `endpoint = None`: theo `tauri.conf.json`.
#[derive(Debug, Clone)]
pub struct Source {
    pub endpoint: Option<Url>,
    pub pubkey: String,
}

/// `None` = bản này không tự cập nhật. Bản debug chỉ chạy khi chỉ định feed (không ra mạng thật khi chạy thử/test).
pub fn source(debug: bool, env_url: Option<&str>, env_pubkey: Option<&str>, conf_pubkey: &str) -> Option<Source> {
    let (endpoint, pubkey) = if debug {
        (Some(env_url?.parse::<Url>().ok()?), env_pubkey.unwrap_or(conf_pubkey))
    } else {
        (None, conf_pubkey)
    };
    (!pubkey.trim().is_empty()).then(|| Source { endpoint, pubkey: pubkey.trim().to_string() })
}

fn location(reason: &str, path: &Path) -> CmdError {
    CmdError::new("update_location", format!("không thay được app ở {}", path.display())).with_detail(json!({ "reason": reason }))
}

/// Bundle sẽ bị thay, suy từ đường dẫn file chạy; lỗi `update_location` nếu thay không an toàn.
/// `detail.reason`: `not_bundle` | `translocated` | `read_only` | `other_volume`.
pub fn install_target(exe: &Path, tmp: &Path) -> Result<PathBuf, CmdError> {
    use std::os::unix::fs::MetadataExt;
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
    // ghi thử cạnh bundle: không ghi được thì plugin sẽ xin mật khẩu quản trị rồi `rm -rf`, không dùng đường đó
    let probe = parent.join(format!(".fontatlas-update-probe-{}", std::process::id()));
    if std::fs::create_dir(&probe).is_err() {
        return Err(location("read_only", app));
    }
    let _ = std::fs::remove_dir(&probe);
    // plugin ĐỔI TÊN bundle sang thư mục tạm: khác ổ là lỗi
    match (std::fs::metadata(app), std::fs::metadata(tmp)) {
        (Ok(a), Ok(t)) if a.dev() == t.dev() => Ok(app.to_path_buf()),
        _ => Err(location("other_volume", app)),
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

impl<R: Runtime> UpdateBackend for TauriBackend<R> {
    fn check(&self) -> Result<Option<Arc<dyn UpdateCandidate>>, CmdError> {
        let exe = match &self.exe {
            Some(p) => p.clone(),
            None => std::env::current_exe().map_err(|e| CmdError::app_io("update_check", &e))?,
        };
        let mut b = self
            .app
            .updater_builder()
            .pubkey(self.source.pubkey.clone())
            .executable_path(&exe)
            .timeout(CHECK_TIMEOUT)
            .configure_client(|c| c.read_timeout(STALL_TIMEOUT));
        if let Some(url) = &self.source.endpoint {
            b = b.endpoints(vec![url.clone()]).map_err(map)?;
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
        install_target(&self.exe, &std::env::temp_dir())?; // biết trước là không cài được thì đừng tải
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
        install_target(&self.exe, &std::env::temp_dir())?;
        self.update.install(bytes).map_err(map)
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
