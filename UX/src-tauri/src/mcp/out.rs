//! Dạng dữ liệu trả cho AI app: danh sách TRẮNG từng trường (không bao giờ đường dẫn file hay ghi chú tự do), mã font mờ, và lọc
//! chuỗi. Tên font/family/Case là dữ liệu KHÔNG tin cậy: bỏ ký tự điều khiển/đảo chiều, cắt độ dài, chỉ nằm trong trường dữ liệu.

use serde_json::Value;

use crate::dto::library::FaceKeyDto;

/// Độ dài tối đa của một chuỗi trong phản hồi.
pub const MAX_STRING: usize = 200;

/// Mã font mờ: `f_<hash 64 hex>_<face index>`.
pub fn font_ref(hash_hex: &str, face_index: u32) -> String {
    format!("f_{hash_hex}_{face_index}")
}

/// Chỉ nhận đúng dạng do `font_ref` sinh ra.
pub fn parse_ref(s: &str) -> Option<FaceKeyDto> {
    let (hash, index) = s.strip_prefix("f_")?.split_once('_')?;
    let ok = hash.len() == 64
        && hash.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        && !index.is_empty()
        && index.bytes().all(|b| b.is_ascii_digit());
    if !ok {
        return None;
    }
    Some(FaceKeyDto { hash_hex: hash.to_string(), face_index: index.parse().ok()? })
}

pub fn ref_of(k: &FaceKeyDto) -> String {
    font_ref(&k.hash_hex, k.face_index)
}

/// Ký tự điều khiển, ký tự định dạng Unicode (nhóm Cf: bidi, zero-width, tag…) và dấu ngắt dòng/đoạn.
fn is_unsafe_char(c: char) -> bool {
    c.is_control()
        || matches!(c,
            '\u{00AD}' | '\u{0600}'..='\u{0605}' | '\u{061C}' | '\u{06DD}' | '\u{070F}' | '\u{0890}'..='\u{0891}' | '\u{08E2}'
            | '\u{180E}' | '\u{200B}'..='\u{200F}' | '\u{2028}'..='\u{202E}' | '\u{2060}'..='\u{2064}' | '\u{2066}'..='\u{206F}'
            | '\u{FEFF}' | '\u{FFF9}'..='\u{FFFB}' | '\u{110BD}' | '\u{110CD}' | '\u{13430}'..='\u{1343F}'
            | '\u{1BCA0}'..='\u{1BCA3}' | '\u{1D173}'..='\u{1D17A}' | '\u{E0000}'..='\u{E007F}')
}

pub fn clean(s: &str) -> String {
    s.chars().map(|c| if matches!(c, '\n' | '\r' | '\t') { ' ' } else { c }).filter(|c| !is_unsafe_char(*c)).take(MAX_STRING).collect()
}

/// Lọc mọi chuỗi trong phản hồi (kể cả sâu trong DTO được chép nguyên).
pub fn sanitize(v: &mut Value) {
    match v {
        Value::String(s) => *s = clean(s),
        Value::Array(a) => a.iter_mut().for_each(sanitize),
        Value::Object(o) => o.values_mut().for_each(sanitize),
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn refs_round_trip_and_anything_else_is_rejected() {
        let h = "a".repeat(64);
        assert_eq!(parse_ref(&font_ref(&h, 3)).unwrap().face_index, 3);
        for bad in ["", "f_", "../../etc/passwd", "f_zz_0", &format!("f_{h}_-1"), &format!("f_{h}_"), &format!("f_{h}_0_1"), &format!("{h}_0")] {
            assert!(parse_ref(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn strings_from_fonts_lose_control_and_bidi_characters_and_are_truncated() {
        let mut v = json!({"a": ["Evil\u{202E}\u{0007}\nName", "x".repeat(500)]});
        sanitize(&mut v);
        assert_eq!(v["a"][0], "Evil Name");
        assert_eq!(v["a"][1].as_str().unwrap().len(), MAX_STRING);
    }
}
