//! Làm mới danh sách Adobe Fonts (chỉ siêu dữ liệu CoreText): tuần tự hoá lượt đọc và gộp yêu cầu dồn dập
//! (cửa sổ lấy lại focus, CoreText báo đổi bộ font) thành tối đa một lượt mỗi `MIN_GAP`, không bỏ sót lượt cuối.
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use crate::state::AppState;

pub const MIN_GAP: Duration = Duration::from_secs(2);

#[derive(Default)]
pub struct AdobeSync {
    run: Mutex<()>,
    running: AtomicUsize,
    scanned: AtomicBool,
    /// (lúc bắt đầu lượt gần nhất, đang có luồng chờ chạy)
    req: Mutex<(Option<Instant>, bool)>,
}

impl AdobeSync {
    /// Chạy một lượt đọc (lượt khác đang chạy thì chờ). Trả lại giá trị của `read` SAU khi đã hạ cờ "đang đọc".
    pub(crate) fn run(&self, read: impl FnOnce() -> bool) -> bool {
        self.running.fetch_add(1, Ordering::SeqCst);
        let changed = {
            let _g = self.run.lock().unwrap_or_else(|e| e.into_inner());
            self.req.lock().unwrap_or_else(|e| e.into_inner()).0 = Some(Instant::now());
            read()
        };
        self.scanned.store(true, Ordering::SeqCst);
        self.running.fetch_sub(1, Ordering::SeqCst);
        changed
    }

    pub(crate) fn scanning(&self) -> bool {
        self.running.load(Ordering::SeqCst) > 0 || !self.scanned.load(Ordering::SeqCst)
    }
}

/// Xin làm mới ở nền. Trong `MIN_GAP` kể từ lượt trước thì chờ hết khoảng rồi mới chạy; các yêu cầu đến trong lúc chờ được gộp.
pub fn request_refresh(state: &Arc<AppState>) {
    let wait = {
        let mut r = state.gf.adobe_sync.req.lock().unwrap_or_else(|e| e.into_inner());
        if r.1 {
            return;
        }
        r.1 = true;
        r.0.map_or(Duration::ZERO, |t| MIN_GAP.saturating_sub(t.elapsed()))
    };
    let st = Arc::clone(state);
    let spawned = std::thread::Builder::new().name("adobe-refresh".into()).spawn(move || {
        std::thread::sleep(wait);
        // hạ cờ TRƯỚC khi đọc: thay đổi xảy ra giữa lượt đọc sẽ xin được một lượt nữa
        st.gf.adobe_sync.req.lock().unwrap_or_else(|e| e.into_inner()).1 = false;
        crate::services::gf::adobe_refresh(&st);
    });
    if spawned.is_err() {
        state.gf.adobe_sync.req.lock().unwrap_or_else(|e| e.into_inner()).1 = false;
    }
}
