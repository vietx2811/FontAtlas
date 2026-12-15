//! Chuẩn hoá tên hãng chữ (name ID 8) và người thiết kế (name ID 9). Khoá tìm/gộp do `fontatlas-store` tính bằng `vi_fold`.

/// Tăng khi đổi luật chuẩn hoá: store dựng lại `face_makers`.
pub const MAKERS_VERSION: u32 = 2;

/// Đuôi pháp nhân bị cắt (so chữ thường, bỏ dấu chấm cuối). KHÔNG có "type foundry": "Indian Type Foundry" sẽ thành "Indian".
const LEGAL: &[&str] = &["sdn. bhd", "sdn bhd", "incorporated", "inc", "limited", "ltd", "gmbh", "corporation", "corp", "llc", "co", "ag", "gbr"];

/// Biến thể → tên chung (khoá chữ thường sau khi cắt đuôi và "The "). Linotype giữ riêng, không gộp vào Monotype.
const ALIASES: &[(&str, &str)] = &[
    ("monotype", "Monotype"),
    ("monotype imaging", "Monotype"),
    ("monotype typography", "Monotype"),
    ("agfa monotype", "Monotype"),
    ("linotype", "Linotype"),
    ("linotype library", "Linotype"),
    ("apple", "Apple"),
    ("apple computer", "Apple"),
    ("microsoft", "Microsoft"),
    ("microsoft typography", "Microsoft"),
    ("jamrapatel", "Jamra Patel"),
];

fn strip_legal(raw: &str) -> &str {
    let mut s = raw.trim();
    loop {
        let t = s.trim_end_matches([' ', ',', ';', '.', '&']);
        let cut = LEGAL.iter().find_map(|suffix| {
            let at = t.len().checked_sub(suffix.len())?;
            let tail = t.get(at..)?;
            let boundary = at == 0 || t[..at].ends_with([' ', ',']);
            (boundary && tail.eq_ignore_ascii_case(suffix)).then_some(at)
        });
        match cut {
            Some(at) => s = &t[..at],
            // chỉ bỏ dấu câu thừa khi đã cắt đuôi: giữ "J.R." nguyên
            None if s.len() != raw.trim().len() => return t,
            None => return s,
        }
    }
}

/// Bỏ byte 0 và ký tự điều khiển (bảng name hỏng).
fn clean(s: &str) -> String {
    s.chars().filter(|c| !c.is_control() || c.is_whitespace()).collect()
}

fn collapse(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn foundry(manufacturer: &str) -> Option<String> {
    let name = collapse(strip_legal(&clean(manufacturer)));
    let name = match name.get(..4) {
        Some(the) if the.eq_ignore_ascii_case("the ") => name[4..].to_string(),
        _ => name,
    };
    if name.is_empty() {
        return None;
    }
    let low = name.to_lowercase();
    Some(ALIASES.iter().find(|(k, _)| *k == low).map_or(name, |(_, v)| (*v).to_string()))
}

pub fn designers(raw: &str) -> Vec<String> {
    let mut parts: Vec<String> = Vec::new();
    let raw = clean(raw);
    for chunk in strip_legal(&raw).split([',', '&', '/']) {
        let words: Vec<&str> = chunk.split_whitespace().collect();
        for person in words.split(|w| w.eq_ignore_ascii_case("and")) {
            let joined = person.join(" ");
            let low = joined.trim_end_matches('.').to_ascii_lowercase();
            if matches!(low.as_str(), "jr" | "sr" | "ii" | "iii") {
                if let Some(last) = parts.last_mut() {
                    last.push_str(", ");
                    last.push_str(&joined);
                }
                continue;
            }
            let name = strip_legal(&joined);
            if !name.is_empty() {
                parts.push(name.to_string());
            }
        }
    }
    let mut seen = std::collections::HashSet::new();
    parts.retain(|p| seen.insert(p.to_lowercase()));
    parts
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn foundry_aliases_and_legal_suffixes() {
        for (raw, want) in [
            ("Monotype Imaging Inc.", "Monotype"),
            ("The Monotype Corporation", "Monotype"),
            ("Agfa Monotype Corporation", "Monotype"),
            ("Monotype Typography, Inc.", "Monotype"),
            ("Linotype GmbH", "Linotype"),
            ("Apple Computer, Inc.", "Apple"),
            ("Apple Inc.", "Apple"),
            ("Microsoft Corporation", "Microsoft"),
            ("Dalton Maag Ltd", "Dalton Maag"),
            ("Dainippon Screen Mfg. Co., Ltd.", "Dainippon Screen Mfg"),
            ("Indian Type Foundry", "Indian Type Foundry"),
            ("The Indian Type Foundry", "Indian Type Foundry"),
            ("Carter & Cone", "Carter & Cone"),
            ("JamraPatel LLC", "Jamra Patel"),
            ("Google", "Google"),
        ] {
            assert_eq!(foundry(raw).as_deref(), Some(want), "{raw}");
        }
        assert_eq!(foundry("  "), None);
        assert_eq!(foundry("Inc."), None);
    }

    #[test]
    fn designers_split_into_people() {
        for (raw, want) in [
            ("Pablo Impallari, Rodrigo Fuenzalida", vec!["Pablo Impallari", "Rodrigo Fuenzalida"]),
            ("Steve Hartwell & Shojiro Nomura", vec!["Steve Hartwell", "Shojiro Nomura"]),
            ("International TypeFounders, Inc", vec!["International TypeFounders"]),
            ("A / B and C", vec!["A", "B", "C"]),
            ("Anderson Sandoval", vec!["Anderson Sandoval"]),
            ("Morris Fuller Benton, Jr.", vec!["Morris Fuller Benton, Jr."]),
            ("Đỗ Văn, Đỗ Văn", vec!["Đỗ Văn"]),
            ("  ", vec![]),
        ] {
            assert_eq!(designers(raw), want, "{raw}");
        }
    }
}
