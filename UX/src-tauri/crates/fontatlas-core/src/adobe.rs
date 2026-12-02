//! Adobe Fonts chỉ đọc: file trong thư mục font của Adobe Creative Cloud (`…/Adobe/CoreSync/plugins/livetype`) không bao giờ được
//! mở, đọc, băm, phân tích, chép hay di chuyển bởi Font Atlas. Mọi đường đọc file font theo đường dẫn đều phải kiểm hàm này.
use std::path::Path;

fn hit(p: &Path) -> bool {
    let c: Vec<_> = p.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
    c.windows(4).any(|w| w[0] == "Adobe" && w[1] == "CoreSync" && w[2] == "plugins" && w[3] == "livetype")
}

/// Đường dẫn nằm trong thư mục font của Adobe CC? Xét cả đường dẫn thô lẫn đã canonical hoá (symlink không lách được); chỉ `stat`.
pub fn is_adobe_cc_path(p: &Path) -> bool {
    hit(p) || std::fs::canonicalize(p).is_ok_and(|c| hit(&c))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_only_the_four_component_sequence() {
        assert!(is_adobe_cc_path(Path::new("/x/Adobe/CoreSync/plugins/livetype/.r/.1.otf")));
        assert!(!is_adobe_cc_path(Path::new("/x/Adobe/CoreSync/plugins/other/a.otf")));
        assert!(!is_adobe_cc_path(Path::new("/x/Fonts/livetype/a.otf")));
    }

    #[test]
    fn open_analyze_and_head_refuse_without_reading() {
        let d = std::env::temp_dir().join(format!("fa-adobe-core-{}", std::process::id()));
        let dir = d.join("Adobe/CoreSync/plugins/livetype/r");
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("a.ttf");
        std::fs::write(&f, b"not readable anyway").unwrap();
        assert_eq!(crate::FontFile::open(&f).unwrap_err().code(), "adobe_managed");
        assert_eq!(crate::analyze_path(&f).unwrap_err().code(), "adobe_managed");
        assert!(crate::extras::head_info(&f, 0).is_none());
        let _ = std::fs::remove_file(&f);
    }
}
