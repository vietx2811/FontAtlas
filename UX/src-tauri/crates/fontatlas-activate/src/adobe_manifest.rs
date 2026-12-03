//! Danh sách font người dùng đã "Add" trong Creative Cloud, kể cả họ chỉ dùng được trong app Adobe (CoreText không thấy).
//!
//! Ngoại lệ HẸP so với luật "không đụng thư mục livetype": chỉ đọc đúng MỘT file siêu dữ liệu XML
//! (`livetype/.c/entitlements.xml`), chỉ lấy tên họ, tên kiểu và trạng thái cài. Không đọc file font, không ghi gì,
//! không log nội dung, không lưu ra đĩa. Định dạng lạ ở bất kỳ đâu → `None` (người gọi chỉ hiện font đã cài).
use std::io::Read;
use std::path::{Path, PathBuf};

use quick_xml::events::Event;

const MAX_BYTES: u64 = 8 * 1024 * 1024;
const MAX_DEPTH: usize = 12;
const MAX_ELEMENTS: usize = 200_000;
const MAX_NAME: usize = 256;

/// Một kiểu đã thêm nhưng CHỈ dùng được trong app Adobe (`installState` = `CC`).
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct AdobeAppsOnlyStyle {
    pub family: String,
    pub style: String,
    /// Họ này còn có kiểu khác đã cài vào máy (`installState` = `OS`).
    pub family_has_installed: bool,
}

/// Khoá so khớp tên họ/kiểu giữa CoreText và file siêu dữ liệu: NFC, thường hoá, gộp khoảng trắng.
pub fn adobe_key(s: &str) -> String {
    use unicode_normalization::UnicodeNormalization;
    s.nfc().collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()
}

/// Đường dẫn file siêu dữ liệu của Creative Cloud trong thư mục người dùng `home`.
pub fn adobe_manifest_path(home: &Path) -> PathBuf {
    home.join("Library/Application Support/Adobe/CoreSync/plugins/livetype/.c/entitlements.xml")
}

/// Đọc (chỉ đọc, đóng ngay) và trả các kiểu "chỉ trong app Adobe", đã sắp và bỏ trùng.
/// `None` = không có file, không phải file thường (symlink, FIFO…), quá lớn hoặc định dạng lạ.
pub fn read_adobe_apps_only(manifest: &Path) -> Option<Vec<AdobeAppsOnlyStyle>> {
    parse(&read_regular(manifest)?)
}

#[cfg(unix)]
fn read_regular(path: &Path) -> Option<String> {
    use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
    let f = std::fs::OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK).open(path).ok()?;
    let m = f.metadata().ok()?;
    // chỉ file thường của chính người dùng đang chạy app
    // SAFETY: getuid không có điều kiện tiên quyết.
    if !m.is_file() || m.uid() != unsafe { libc::getuid() } || m.len() > MAX_BYTES {
        return None;
    }
    let mut s = String::new();
    f.take(MAX_BYTES + 1).read_to_string(&mut s).ok()?;
    (s.len() as u64 <= MAX_BYTES).then_some(s)
}

#[cfg(not(unix))]
fn read_regular(_: &Path) -> Option<String> {
    None
}

#[derive(Default)]
struct Face {
    family: String,
    style: String,
    state: String,
    /// Trường đã gặp: phần tử trùng tên sau đó bị bỏ qua (không nối chuỗi).
    seen: [bool; 3],
}

impl Face {
    fn field(&mut self, i: usize) -> &mut String {
        [&mut self.family, &mut self.style, &mut self.state][i]
    }
}

/// Bỏ ký tự điều khiển / đảo chiều / rộng bằng không khỏi tên.
fn clean_name(s: &str) -> String {
    s.chars()
        .filter(|c| !c.is_control() && !matches!(c, '\u{200B}'..='\u{200F}' | '\u{2028}'..='\u{202E}' | '\u{2060}'..='\u{2069}' | '\u{FEFF}'))
        .collect::<String>()
        .trim()
        .to_string()
}

/// Chỉ ba trường ở đúng đường `typekitSyncState/fonts/font/properties/*` (tên trong `i18n` nằm sâu hơn, bị bỏ qua).
fn parse(xml: &str) -> Option<Vec<AdobeAppsOnlyStyle>> {
    let mut reader = quick_xml::Reader::from_str(xml);
    let mut path: Vec<Vec<u8>> = Vec::new();
    let mut face = Face::default();
    let mut out = Vec::new();
    // chỉ số trường đang được ghi
    let mut capture: Option<usize> = None;
    let mut installed = std::collections::HashSet::new();
    let (mut elements, mut closed_root) = (0usize, false);
    let field = |path: &[Vec<u8>]| -> Option<usize> {
        let head: [&[u8]; 4] = [b"typekitSyncState", b"fonts", b"font", b"properties"];
        if path.len() != 5 || !path[..4].iter().zip(head).all(|(a, b)| a == b) {
            return None;
        }
        [&b"familyName"[..], b"variationName", b"installState"].iter().position(|n| path[4] == *n)
    };
    loop {
        match reader.read_event().ok()? {
            Event::Start(e) => {
                elements += 1;
                let name = e.name().as_ref().to_vec();
                if path.is_empty() && (closed_root || name != b"typekitSyncState") {
                    return None;
                }
                path.push(name);
                if path.len() > MAX_DEPTH || elements > MAX_ELEMENTS {
                    return None;
                }
                if path.len() == 3 && path[1] == b"fonts" && path[2] == b"font" {
                    face = Face::default();
                }
                if let Some(i) = field(&path) {
                    capture = (!std::mem::replace(&mut face.seen[i], true)).then_some(i);
                }
            }
            Event::Empty(e) => {
                elements += 1;
                if elements > MAX_ELEMENTS || (path.is_empty() && e.name().as_ref() != b"typekitSyncState") {
                    return None;
                }
                // `<familyName/>` rỗng vẫn là phần tử đầu: phần tử trùng tên sau đó bị bỏ qua
                path.push(e.name().as_ref().to_vec());
                if let Some(i) = field(&path) {
                    face.seen[i] = true;
                }
                path.pop();
            }
            Event::End(_) => {
                if path.len() == 3 && path[1] == b"fonts" && path[2] == b"font" {
                    let (family, style) = (clean_name(&face.family), clean_name(&face.style));
                    let named = !family.is_empty() && family.len() <= MAX_NAME && style.len() <= MAX_NAME;
                    match face.state.as_str() {
                        "OS" => {
                            installed.insert(adobe_key(&family));
                        }
                        // thiếu tên: bỏ riêng mục đó
                        "CC" if named => out.push(AdobeAppsOnlyStyle { family, style, family_has_installed: false }),
                        "CC" => {}
                        // trạng thái lạ hoặc thiếu: định dạng không còn như ta biết → bỏ cả file
                        _ => return None,
                    }
                }
                capture = None;
                path.pop()?;
                closed_root |= path.is_empty();
            }
            Event::Text(t) => {
                if let Some(i) = capture.filter(|_| path.len() == 5) {
                    let text = t.decode().ok()?;
                    face.field(i).push_str(&text);
                }
            }
            // chỉ nhận thực thể dựng sẵn và tham chiếu ký tự; không có DTD nên không có thực thể tự định nghĩa
            Event::GeneralRef(r) => {
                let c = match r.resolve_char_ref().ok()? {
                    Some(c) => c,
                    None => match &*r.decode().ok()? {
                        "amp" => '&',
                        "lt" => '<',
                        "gt" => '>',
                        "quot" => '"',
                        "apos" => '\'',
                        _ => return None,
                    },
                };
                if let Some(i) = capture.filter(|_| path.len() == 5) {
                    face.field(i).push(c);
                }
            }
            Event::DocType(_) => return None,
            Event::Eof => break,
            _ => {}
        }
    }
    if !closed_root || !path.is_empty() {
        return None;
    }
    for s in &mut out {
        s.family_has_installed = installed.contains(&adobe_key(&s.family));
    }
    out.sort();
    out.dedup();
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// File giả tự viết theo cấu trúc (không chép từ máy ai).
    fn font(family: &str, style: &str, state: &str) -> String {
        format!(
            "<font><url>https://example.invalid/x</url><id>0</id><properties><fullName>{family} {style}</fullName>\
             <familyName>{family}</familyName><variationName>{style}</variationName><installState>{state}</installState>\
             <isVariable>false</isVariable><expiredAt/><i18n><locales type=\"array\"><locale><familyName>Khac</familyName></locale></locales></i18n></properties></font>"
        )
    }

    fn doc(fonts: &str) -> String {
        format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<typekitSyncState>\n  <state>ok</state>\n  <fonts type=\"array\">{fonts}</fonts>\n</typekitSyncState>\n")
    }

    fn names(v: Vec<AdobeAppsOnlyStyle>) -> Vec<(String, String)> {
        v.into_iter().map(|s| (s.family, s.style)).collect()
    }

    fn pair(a: &str, b: &str) -> (String, String) {
        (a.into(), b.into())
    }

    #[test]
    fn lists_only_apps_only_faces_sorted_deduped_and_unescaped() {
        let x = doc(&[
            font("Zeta Fake", "Bold", "CC"),
            font("Alpha &amp; Co &#233;", "Regular", "CC"),
            font("Installed Fake", "Regular", "OS"),
            font("", "Regular", "CC"),
            font("Zeta Fake", "Bold", "CC"),
        ]
        .concat());
        assert_eq!(names(parse(&x).unwrap()), [pair("Alpha & Co é", "Regular"), pair("Zeta Fake", "Bold")]);
        assert!(parse(&x).unwrap().iter().all(|s| !s.family_has_installed));
        let mixed = parse(&doc(&[font("Mixed Fake", "Bold", "CC"), font("Mixed Fake", "Regular", "OS")].concat())).unwrap();
        assert!(mixed.len() == 1 && mixed[0].family_has_installed);
        assert_eq!(parse(&doc("")), Some(vec![]));
    }

    #[test]
    fn repeated_fields_keep_the_first_control_characters_are_dropped_and_stray_font_elements_do_not_reset() {
        let one = "<font><properties><familyName>Fir\u{202E}st\u{200B}</familyName><familyName>Second</familyName>\
                   <variationName>Re&#7;gular</variationName><installState>CC</installState></properties></font>";
        assert_eq!(names(parse(&doc(one)).unwrap()), [pair("First", "Regular")]);
        let empty_first = one.replace("<familyName>Fir", "<familyName/><familyName>Fir");
        assert!(parse(&doc(&empty_first)).unwrap().is_empty(), "tên đầu rỗng → bỏ mục");
        let mixed = parse(&doc(&[font("Cafe\u{301} Fake", "Regular", "OS"), font("CAF\u{c9}  fake", "Bold", "CC")].concat())).unwrap();
        assert!(mixed.len() == 1 && mixed[0].family_has_installed, "NFD đã cài khớp NFC");
        let stray = doc(&font("A", "B", "CC")).replace("<state>ok</state>", "<state><font/></state><other><font></font></other>");
        assert_eq!(names(parse(&stray).unwrap()), [pair("A", "B")]);
    }

    #[test]
    fn strange_formats_fail_closed() {
        let ok = font("A", "B", "CC");
        let bad = [
            String::new(),
            "not xml".into(),
            "<other><fonts/></other>".into(),
            doc(&ok).replace("</typekitSyncState>", ""),
            format!("<!DOCTYPE t [<!ENTITY a \"aaaa\">]>{}", doc(&ok)),
            doc(&font("&custom;", "B", "CC")),
            // một mục có trạng thái lạ hoặc thiếu làm cả file bị bỏ
            doc(&format!("{ok}{}", font("Future", "Regular", "XX"))),
            doc(&format!("{ok}{}", font("NoState", "Regular", ""))),
            doc(&format!("{ok}<font><properties><familyName>X</familyName></properties></font>")),
            doc(&format!("{}{}", "<a>".repeat(20), "</a>".repeat(20))),
            doc(&"<a/>".repeat(MAX_ELEMENTS)),
        ];
        for (i, x) in bad.iter().enumerate() {
            assert_eq!(parse(x), None, "mẫu {i}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn reads_a_regular_file_only() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("e.xml");
        assert_eq!(read_adobe_apps_only(&p), None);
        std::fs::write(&p, doc(&font("A", "B", "CC"))).unwrap();
        assert_eq!(names(read_adobe_apps_only(&p).unwrap()), [pair("A", "B")]);
        let link = d.path().join("link.xml");
        std::os::unix::fs::symlink(&p, &link).unwrap();
        assert_eq!(read_adobe_apps_only(&link), None, "không theo symlink");
        assert_eq!(read_adobe_apps_only(d.path()), None);
        std::fs::File::options().write(true).open(&p).unwrap().set_len(MAX_BYTES + 1).unwrap();
        assert_eq!(read_adobe_apps_only(&p), None, "quá lớn");
    }

    #[test]
    fn manifest_path_is_the_single_metadata_file() {
        assert_eq!(
            adobe_manifest_path(Path::new("/Users/u")),
            Path::new("/Users/u/Library/Application Support/Adobe/CoreSync/plugins/livetype/.c/entitlements.xml")
        );
    }
}
