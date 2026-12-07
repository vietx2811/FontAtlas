//! Làm mới danh sách Adobe Fonts (chỉ siêu dữ liệu CoreText): tuần tự hoá lượt đọc và gộp yêu cầu dồn dập
//! (cửa sổ lấy lại focus, CoreText báo đổi bộ font) thành tối đa một lượt mỗi `MIN_GAP`, không bỏ sót lượt cuối.
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use crate::dto::tasks::{TaskKind, TaskState};
use crate::error::CmdError;
use crate::state::AppState;

pub const MIN_GAP: Duration = Duration::from_secs(2);

#[derive(Default)]
pub struct AdobeSync {
    run: Mutex<()>,
    running: AtomicUsize,
    scanned: AtomicBool,
    /// (lúc KẾT THÚC lượt gần nhất, đang có luồng chờ chạy)
    req: Mutex<(Option<Instant>, bool)>,
}

/// Hạ cờ "đang đọc" kể cả khi lượt đọc panic (không thì `scanning` kẹt true và nút làm mới bị khoá mãi).
struct Running<'a>(&'a AdobeSync);

impl Drop for Running<'_> {
    fn drop(&mut self) {
        self.0.req().0 = Some(Instant::now());
        self.0.scanned.store(true, Ordering::SeqCst);
        self.0.running.fetch_sub(1, Ordering::SeqCst);
    }
}

impl AdobeSync {
    fn req(&self) -> std::sync::MutexGuard<'_, (Option<Instant>, bool)> {
        self.req.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Chạy một lượt đọc (lượt khác đang chạy thì chờ). Trả lại giá trị của `read` SAU khi đã hạ cờ "đang đọc".
    pub(crate) fn run(&self, read: impl FnOnce() -> bool) -> bool {
        self.running.fetch_add(1, Ordering::SeqCst);
        let _running = Running(self);
        let _g = self.run.lock().unwrap_or_else(|e| e.into_inner());
        read()
    }

    pub(crate) fn scanning(&self) -> bool {
        self.running.load(Ordering::SeqCst) > 0 || !self.scanned.load(Ordering::SeqCst)
    }

    /// Còn phải chờ bao lâu nữa mới được bắt đầu lượt kế (`None` = chạy được).
    fn not_yet(&self) -> Option<Duration> {
        if self.running.load(Ordering::SeqCst) > 0 {
            return Some(Duration::from_millis(100));
        }
        let left = self.req().0.map_or(Duration::ZERO, |t| MIN_GAP.saturating_sub(t.elapsed()));
        (!left.is_zero()).then_some(left)
    }
}

/// App đang bật/tắt font (mỗi file đăng ký đều làm CoreText báo đổi): chờ xong việc rồi đọc một lần.
fn activation_busy(state: &AppState) -> bool {
    state.tasks.list().tasks.iter().any(|t| t.kind == TaskKind::Activation && t.state == TaskState::Running)
}

/// Xin làm mới ở nền: cách lượt trước ít nhất `MIN_GAP`, không chen vào lúc app đang bật/tắt font; các yêu cầu đến trong lúc
/// chờ được gộp. Yêu cầu đến trong lúc đang đọc vẫn có một lượt sau (không bỏ sót thay đổi cuối).
pub fn request_refresh(state: &Arc<AppState>) {
    {
        let mut r = state.gf.adobe_sync.req();
        if r.1 {
            return;
        }
        r.1 = true;
    }
    let st = Arc::clone(state);
    let spawned = std::thread::Builder::new().name("adobe-refresh".into()).spawn(move || {
        loop {
            if activation_busy(&st) {
                std::thread::sleep(Duration::from_millis(200));
            } else if let Some(wait) = st.gf.adobe_sync.not_yet() {
                std::thread::sleep(wait);
            } else {
                break;
            }
        }
        // hạ cờ TRƯỚC khi đọc: thay đổi xảy ra giữa lượt đọc sẽ xin được một lượt nữa
        st.gf.adobe_sync.req().1 = false;
        crate::services::gf::adobe_refresh(&st);
    });
    if spawned.is_err() {
        state.gf.adobe_sync.req().1 = false;
    }
}

/// Bundle id của app Creative Cloud (cố định: không nhận tham số nào từ giao diện).
pub const CREATIVE_CLOUD_BUNDLE: &str = "com.adobe.acc.AdobeCreativeCloud";

/// Mở app Creative Cloud (macOS: `open -b`). Chỉ mở app; không gửi gì cho nó.
pub fn open_creative_cloud() -> Result<(), CmdError> {
    open_with(|args| std::process::Command::new("/usr/bin/open").args(args).status().map(|s| s.success()))
}

fn open_with(run: impl FnOnce(&[&str]) -> std::io::Result<bool>) -> Result<(), CmdError> {
    if !cfg!(target_os = "macos") {
        return Err(CmdError::new("unsupported", "chỉ mở được trên macOS"));
    }
    match run(&["-b", CREATIVE_CLOUD_BUNDLE]) {
        Ok(true) => Ok(()),
        Ok(false) => Err(CmdError::new("creative_cloud_missing", "không mở được Creative Cloud")),
        Err(e) => Err(CmdError::new("creative_cloud_missing", e.to_string())),
    }
}

#[cfg(all(test, target_os = "macos"))]
mod open_tests {
    use super::*;

    #[test]
    fn opens_only_the_fixed_bundle_and_reports_failure() {
        let mut seen = vec![];
        assert!(open_with(|a| { seen = a.iter().map(|s| s.to_string()).collect(); Ok(true) }).is_ok());
        assert_eq!(seen, ["-b", "com.adobe.acc.AdobeCreativeCloud"]);
        assert_eq!(open_with(|_| Ok(false)).unwrap_err().code, "creative_cloud_missing");
    }
}
