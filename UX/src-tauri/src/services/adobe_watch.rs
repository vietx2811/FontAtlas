//! Làm mới danh sách Adobe Fonts (chỉ siêu dữ liệu CoreText): tuần tự hoá lượt đọc và gộp yêu cầu dồn dập
//! (cửa sổ lấy lại focus, CoreText báo đổi bộ font) thành tối đa một lượt mỗi `MIN_GAP`, không bỏ sót lượt cuối.
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use crate::dto::tasks::{TaskKind, TaskState};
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
