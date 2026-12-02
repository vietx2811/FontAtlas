//! Chuyển một tệp vào Thùng rác hệ điều hành (KHÔNG BAO GIỜ xoá vĩnh viễn) và biết nó nằm đâu để hoàn tác.
//! macOS: `NSFileManager.trashItemAtURL:resultingItemURL:error:` trả về URL mới trong Thùng rác.
use std::path::{Path, PathBuf};

use crate::state::AppState;

/// Trả đường dẫn mới của tệp trong Thùng rác.
#[cfg(target_os = "macos")]
pub fn trash_item(path: &Path) -> Result<PathBuf, String> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};
    let p = path.to_str().ok_or("đường dẫn không phải UTF-8")?;
    if !path.is_file() {
        return Err(format!("không có tệp: {p}"));
    }
    let fm = NSFileManager::defaultManager();
    let url = NSURL::fileURLWithPath(&NSString::from_str(p));
    let mut out = None;
    fm.trashItemAtURL_resultingItemURL_error(&url, Some(&mut out))
        .map_err(|e| e.localizedDescription().to_string())?;
    let dest = out.and_then(|u| u.path()).map(|s| s.to_string()).ok_or("hệ thống không trả đường dẫn trong Thùng rác")?;
    Ok(PathBuf::from(dest))
}

#[cfg(not(target_os = "macos"))]
pub fn trash_item(_path: &Path) -> Result<PathBuf, String> {
    Err("chuyển vào Thùng rác chưa hỗ trợ trên hệ điều hành này".into())
}

/// Thư mục thay Thùng rác: do test tiêm, hoặc mọi lần chạy riêng tư (bản debug / FONTATLAS_DATA_DIR) → `<data>/trash-sim`.
/// `None` = bản chạy thật: dùng Thùng rác hệ điều hành.
pub fn sim_dir(state: &AppState) -> Option<PathBuf> {
    state.gf.trash_override().or_else(|| crate::state::is_private_run().then(|| state.dirs.data.join("trash-sim")))
}

/// Chuyển một file vào Thùng rác của app: thật hoặc giả (xem `sim_dir`). Trả đường dẫn mới để Hoàn tác đưa về.
pub fn trash_for(state: &AppState, path: &Path) -> Result<PathBuf, String> {
    let Some(dir) = sim_dir(state) else { return trash_item(path) };
    trash_into(&dir, path)
}

/// Thùng rác giả: chuyển file vào `dir` (không phải Thùng rác hệ điều hành). Trả đường dẫn mới.
pub fn trash_into(dir: &Path, path: &Path) -> Result<PathBuf, String> {
    if !path.is_file() {
        return Err(format!("không có tệp: {}", path.display()));
    }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let n = SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    let dest = dir.join(format!("{}-{n}-{}", std::process::id(), path.file_name().unwrap_or_default().to_string_lossy()));
    if std::fs::rename(path, &dest).is_err() {
        // khác ổ đĩa: chép rồi xoá bản gốc (chỉ ở thư mục giả của test/QA)
        std::fs::copy(path, &dest).map_err(|e| e.to_string())?;
        std::fs::remove_file(path).map_err(|e| e.to_string())?;
    }
    Ok(dest)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Thùng rác GIẢ trong thư mục tạm (test không bao giờ đụng ~/.Trash): trả đường dẫn mới và đưa về chỗ cũ được.
    #[test]
    fn trashing_returns_the_new_location_and_the_file_can_be_put_back() {
        let d = tempfile::tempdir().unwrap();
        let sim = d.path().join("sim");
        let f = d.path().join("fontatlas-trash-test.txt");
        std::fs::write(&f, b"x").unwrap();
        let t = trash_into(&sim, &f).unwrap();
        assert!(!f.exists() && t.starts_with(&sim) && t.exists(), "{t:?}");
        std::fs::rename(&t, &f).unwrap();
        assert!(f.exists());
    }

    #[test]
    fn trashing_a_missing_file_fails_without_side_effects() {
        let d = tempfile::tempdir().unwrap();
        assert!(trash_into(&d.path().join("sim"), &d.path().join("khong-co.ttf")).is_err());
        assert!(!d.path().join("sim").exists());
        // đường thật cũng từ chối file không có trước khi gọi hệ điều hành
        assert!(trash_item(&d.path().join("khong-co.ttf")).is_err());
    }
}
