//! Icon của app AI đã cài, đọc lúc chạy từ `.app` trên máy: không có logo nào trong repo, không ghi ra đĩa.
//! Tiến trình MCP chỉ báo MỘT bundle id trong danh sách dưới (của tiến trình cha đã mở nó); app tự tìm `.app`.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};

use base64::Engine;

use crate::dto::ai_presence::AiClientKindDto;

/// Bundle id được phép hỏi icon. Trùng với những id `ai_connect` dùng để biết app đã cài.
pub const KNOWN_BUNDLES: [&str; 5] =
    ["com.anthropic.claudefordesktop", "com.todesktop.230313mzl4w4u92", "com.openai.codex", "com.openai.chat", "com.microsoft.VSCode"];
const SIZE: isize = 32;
const MAX_ICON_BYTES: usize = 32 * 1024;

pub fn bundle_of_kind(kind: AiClientKindDto) -> Option<&'static str> {
    match kind {
        AiClientKindDto::ClaudeDesktop => Some(KNOWN_BUNDLES[0]),
        AiClientKindDto::Cursor => Some(KNOWN_BUNDLES[1]),
        AiClientKindDto::Codex => Some(KNOWN_BUNDLES[2]),
        AiClientKindDto::Chatgpt => Some(KNOWN_BUNDLES[3]),
        AiClientKindDto::Vscode => Some(KNOWN_BUNDLES[4]),
        // chạy trong terminal: không có .app riêng
        AiClientKindDto::ClaudeCode | AiClientKindDto::Other => None,
    }
}

pub fn bundle_id(app: &Path) -> Option<String> {
    let v = plist::Value::from_file(app.join("Contents/Info.plist")).ok()?;
    v.as_dictionary()?.get("CFBundleIdentifier")?.as_string().map(str::to_string)
}

/// Bundle id (trong danh sách) của app ngoài cùng chứa một tiến trình tổ tiên của ta. Dùng ở phía `app --mcp`.
pub fn parent_bundle() -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        let mut pid = std::os::unix::process::parent_id() as libc::c_int;
        for _ in 0..8 {
            if pid <= 1 {
                break;
            }
            if let Some(app) = exe_of(pid).and_then(|p| outermost_app(&p))
                && let Some(id) = bundle_id(&app).filter(|id| KNOWN_BUNDLES.contains(&id.as_str()))
            {
                return Some(id);
            }
            pid = ppid_of(pid)?;
        }
    }
    None
}

fn outermost_app(exe: &Path) -> Option<PathBuf> {
    let mut p = PathBuf::new();
    for c in exe.components() {
        p.push(c);
        if p.extension().is_some_and(|x| x == "app") {
            return Some(p);
        }
    }
    None
}

#[cfg(target_os = "macos")]
fn exe_of(pid: libc::c_int) -> Option<PathBuf> {
    use std::os::unix::ffi::OsStrExt;
    let mut buf = vec![0u8; libc::PROC_PIDPATHINFO_MAXSIZE as usize];
    // SAFETY: con trỏ và độ dài của cùng một bộ đệm sống suốt lời gọi.
    let n = unsafe { libc::proc_pidpath(pid, buf.as_mut_ptr().cast(), buf.len() as u32) };
    (n > 0).then(|| PathBuf::from(std::ffi::OsStr::from_bytes(&buf[..n as usize])))
}

#[cfg(target_os = "macos")]
fn ppid_of(pid: libc::c_int) -> Option<libc::c_int> {
    // SAFETY: cấu trúc C thuần số, mọi byte 0 là hợp lệ; kích thước truyền đúng bằng cấu trúc.
    let mut info: libc::proc_bsdinfo = unsafe { std::mem::zeroed() };
    let size = std::mem::size_of::<libc::proc_bsdinfo>() as libc::c_int;
    let n = unsafe { libc::proc_pidinfo(pid, libc::PROC_PIDTBSDINFO, 0, (&raw mut info).cast(), size) };
    (n == size).then_some(info.pbi_ppid as libc::c_int)
}

/// PNG 32 px (base64) của app có bundle id này; `None` nếu không cài hoặc không đọc được. Nhớ theo đường dẫn `.app`.
pub fn icon_for(bundle: &str) -> Option<String> {
    if !KNOWN_BUNDLES.contains(&bundle) {
        return None;
    }
    // tìm app một lần cho mỗi bundle id (ảnh chụp trạng thái chạy 4 lần/giây)
    static FOUND: LazyLock<Mutex<HashMap<String, Option<PathBuf>>>> = LazyLock::new(Default::default);
    static ICONS: LazyLock<Mutex<HashMap<PathBuf, Option<String>>>> = LazyLock::new(Default::default);
    let path = FOUND.lock().unwrap_or_else(|e| e.into_inner()).entry(bundle.to_string()).or_insert_with(|| find_app(bundle)).clone()?;
    ICONS.lock().unwrap_or_else(|e| e.into_inner()).entry(path.clone()).or_insert_with(|| render(&path)).clone()
}

/// Chỉ tìm trong các thư mục app mà "Kết nối AI" dùng (bản chạy riêng: dưới HOME giả).
fn find_app(bundle: &str) -> Option<PathBuf> {
    let env = super::ai_connect::env::Env::from_process().ok()?;
    env.app_roots
        .iter()
        .filter_map(|r| std::fs::read_dir(r).ok())
        .flat_map(|d| d.flatten())
        .map(|e| e.path())
        .find(|p| p.extension().is_some_and(|x| x == "app") && bundle_id(p).as_deref() == Some(bundle))
}

#[cfg(target_os = "macos")]
pub fn render(app: &Path) -> Option<String> {
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSWorkspace};
    use objc2_foundation::{NSDictionary, NSString};
    objc2::rc::autoreleasepool(|_| {
        let icon = NSWorkspace::sharedWorkspace().iconForFile(&NSString::from_str(app.to_str()?));
        let tiff = icon.TIFFRepresentation()?;
        let reps = NSBitmapImageRep::imageRepsWithData(&tiff);
        let rep = reps
            .iter()
            .filter(|r| r.pixelsWide() >= SIZE)
            .min_by_key(|r| r.pixelsWide())
            .and_then(|r| r.downcast::<NSBitmapImageRep>().ok())?;
        // SAFETY: bảng thuộc tính rỗng, không có giá trị sai kiểu.
        let png = unsafe { rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()) }?;
        let bytes = png.to_vec();
        (rep.pixelsWide() == SIZE && bytes.len() <= MAX_ICON_BYTES).then(|| base64::engine::general_purpose::STANDARD.encode(bytes))
    })
}

#[cfg(not(target_os = "macos"))]
pub fn render(_app: &Path) -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn outermost_bundle_and_allowlist() {
        let helper = Path::new("/Applications/X.app/Contents/Frameworks/X Helper.app/Contents/MacOS/X Helper");
        assert_eq!(outermost_app(helper).unwrap(), Path::new("/Applications/X.app"));
        assert_eq!(outermost_app(Path::new("/usr/bin/zsh")), None);
        assert_eq!(icon_for("com.apple.calculator"), None, "ngoài danh sách");
        assert_eq!(bundle_of_kind(AiClientKindDto::ClaudeCode), None);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn renders_a_32px_png_from_an_installed_app() {
        let b64 = render(Path::new("/System/Applications/Calculator.app")).expect("icon");
        let png = base64::engine::general_purpose::STANDARD.decode(b64).unwrap();
        assert_eq!(&png[1..4], b"PNG");
        assert_eq!(u32::from_be_bytes(png[16..20].try_into().unwrap()), 32);
    }
}
