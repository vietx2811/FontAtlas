//! Adobe Fonts: chỉ đọc. Creative Cloud giữ toàn quyền kích hoạt; Font Atlas không bao giờ copy, di chuyển, chuyển đổi,
//! đóng gói hay đăng ký file của Adobe (kể cả file đã nằm trong thư viện, vì thư mục `livetype` được quét để liệt kê).

use std::path::Path;

use crate::paths::{canonical_path, is_adobe_livetype};

/// Mã `FileOutcome::Failed` khi bị từ chối kích hoạt font do Adobe quản lý (UI: nút tắt + tooltip, không báo lỗi).
pub const MANAGED_BY_ADOBE: &str = "managed_by_adobe";
pub(crate) const MANAGED_BY_ADOBE_MESSAGE: &str = "font này do Adobe Creative Cloud quản lý; Font Atlas chỉ đọc, không kích hoạt";

fn comps(p: &Path) -> Vec<String> {
    p.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect()
}

/// File nằm trong thư mục font của Adobe Creative Cloud (xét cả đường dẫn thô lẫn đã canonical hoá, symlink không lách được).
pub fn is_adobe_managed(path: &Path) -> bool {
    is_adobe_livetype(&comps(path)) || canonical_path(path).is_ok_and(|c| is_adobe_livetype(&comps(&c)))
}

/// Liên kết "Tìm trên Adobe Fonts / Find on Adobe Fonts". Chỉ mở trình duyệt, không gửi gì khác ngoài tên family.
pub fn find_on_adobe_url(family: &str) -> String {
    let mut q = String::new();
    for b in family.trim().bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => q.push(b as char),
            _ => q.push_str(&format!("%{b:02X}")),
        }
    }
    format!("https://fonts.adobe.com/search?query={q}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_livetype_dir_only() {
        let a = Path::new("/Users/u/Library/Application Support/Adobe/CoreSync/plugins/livetype/.r/.1.otf");
        assert!(is_adobe_managed(a));
        assert!(!is_adobe_managed(Path::new("/Users/u/Fonts/Adobe/Foo.otf")));
    }

    #[test]
    fn url_encodes_family() {
        assert_eq!(find_on_adobe_url("Source Serif 4"), "https://fonts.adobe.com/search?query=Source%20Serif%204");
        assert_eq!(find_on_adobe_url("  Be Vietnam Pro "), "https://fonts.adobe.com/search?query=Be%20Vietnam%20Pro");
        assert_eq!(find_on_adobe_url("A&B=C#"), "https://fonts.adobe.com/search?query=A%26B%3DC%23");
    }
}
