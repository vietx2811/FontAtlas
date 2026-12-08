//! "App đang được dùng": cửa sổ đang focus VÀ người dùng vừa gõ/di chuột. Việc nền nặng chờ khi đúng.
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

/// Không có thao tác quá ngần này thì coi như người dùng đang nghỉ.
pub const IDLE_RESUME_SECS: f64 = 15.0;

#[derive(Default)]
pub struct Activity {
    focused: AtomicBool,
    idle_override: Mutex<Option<f64>>,
}

impl Activity {
    pub fn set_focused(&self, focused: bool) {
        self.focused.store(focused, Ordering::SeqCst);
    }

    /// Chỉ cho test: thay số giây nhàn rỗi đọc từ hệ thống.
    #[doc(hidden)]
    pub fn set_idle_for_test(&self, secs: Option<f64>) {
        *self.idle_override.lock().unwrap_or_else(|e| e.into_inner()) = secs;
    }

    pub fn in_use(&self) -> bool {
        if !self.focused.load(Ordering::SeqCst) {
            return false;
        }
        let over = *self.idle_override.lock().unwrap_or_else(|e| e.into_inner());
        over.unwrap_or_else(system_idle_secs) < IDLE_RESUME_SECS
    }
}

/// Giây kể từ thao tác bàn phím/chuột cuối (không cần quyền Accessibility).
#[cfg(target_os = "macos")]
fn system_idle_secs() -> f64 {
    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGEventSourceSecondsSinceLastEventType(state: i32, event_type: u32) -> f64;
    }
    const COMBINED_SESSION: i32 = 0;
    const ANY_INPUT: u32 = u32::MAX;
    // SAFETY: hàm chỉ đọc, nhận hai hằng số, không con trỏ.
    unsafe { CGEventSourceSecondsSinceLastEventType(COMBINED_SESSION, ANY_INPUT) }
}

#[cfg(not(target_os = "macos"))]
fn system_idle_secs() -> f64 {
    f64::MAX
}

/// Hạ QoS luồng hiện tại xuống "utility" trong suốt đời biến này (nhường CPU cho app người dùng đang chạy).
pub struct LowPriority;

impl LowPriority {
    pub fn enter() -> Self {
        #[cfg(target_os = "macos")]
        // SAFETY: chỉ đổi QoS của chính luồng gọi.
        unsafe {
            libc::pthread_set_qos_class_self_np(libc::qos_class_t::QOS_CLASS_UTILITY, 0);
        }
        LowPriority
    }
}

impl Drop for LowPriority {
    fn drop(&mut self) {
        #[cfg(target_os = "macos")]
        // SAFETY: như trên.
        unsafe {
            libc::pthread_set_qos_class_self_np(libc::qos_class_t::QOS_CLASS_DEFAULT, 0);
        }
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    unsafe extern "C" {
        fn qos_class_self() -> u32;
    }

    fn qos() -> u32 {
        // SAFETY: chỉ đọc QoS của luồng hiện tại.
        unsafe { qos_class_self() }
    }

    #[test]
    fn low_priority_runs_at_utility_qos_and_restores_default() {
        std::thread::spawn(|| {
            {
                let _low = LowPriority::enter();
                assert_eq!(qos(), libc::qos_class_t::QOS_CLASS_UTILITY as u32);
            }
            assert_eq!(qos(), libc::qos_class_t::QOS_CLASS_DEFAULT as u32);
        })
        .join()
        .unwrap();
    }
}
