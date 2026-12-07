//! Nghe CoreText báo "bộ font đã đăng ký vừa đổi" (Creative Cloud bật/gỡ font, app khác cài font…). Chỉ là tín hiệu: không mang
//! dữ liệu, không đọc file nào. Nền tảng khác macOS: không làm gì.
use std::sync::OnceLock;

type Callback = Box<dyn Fn() + Send + Sync>;
static CALLBACK: OnceLock<Callback> = OnceLock::new();

/// Đăng ký một lần cho cả tiến trình. Gọi từ luồng chính (thông báo được giao qua run loop của luồng đăng ký).
/// Trả `false` nếu không đăng ký được hoặc đã đăng ký trước đó.
pub fn watch_registered_fonts(on_change: impl Fn() + Send + Sync + 'static) -> bool {
    if CALLBACK.set(Box::new(on_change)).is_err() {
        return false;
    }
    imp::register()
}

#[cfg(target_os = "macos")]
mod imp {
    use objc2_core_foundation::{CFDictionary, CFNotificationCenter, CFNotificationName, CFNotificationSuspensionBehavior, CFString};
    use std::ffi::c_void;

    unsafe extern "C-unwind" fn on_note(
        _center: *mut CFNotificationCenter,
        _observer: *mut c_void,
        _name: *const CFNotificationName,
        _object: *const c_void,
        _info: *const CFDictionary,
    ) {
        if let Some(cb) = super::CALLBACK.get() {
            cb();
        }
    }

    pub(super) fn register() -> bool {
        // SAFETY: hằng CoreText hợp lệ suốt đời tiến trình.
        let name: &CFString = unsafe { objc2_core_text::kCTFontManagerRegisteredFontsChangedNotification };
        // Thay đổi từ tiến trình khác đến qua trung tâm phân tán; từ chính tiến trình này qua trung tâm cục bộ.
        let centers = [CFNotificationCenter::distributed_center(), CFNotificationCenter::local_center()];
        let mut ok = false;
        for c in centers.into_iter().flatten() {
            // SAFETY: observer là địa chỉ tĩnh không bao giờ giải phóng; callback đúng chữ ký; object null = mọi nguồn.
            unsafe {
                c.add_observer(
                    std::ptr::addr_of!(super::CALLBACK).cast::<c_void>(),
                    Some(on_note),
                    Some(name),
                    std::ptr::null(),
                    CFNotificationSuspensionBehavior::DeliverImmediately,
                );
            }
            ok = true;
        }
        ok
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    pub(super) fn register() -> bool {
        false
    }
}
