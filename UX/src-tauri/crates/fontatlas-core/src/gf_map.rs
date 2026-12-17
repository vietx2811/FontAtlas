//! Ánh xạ tag Google Fonts (người gắn) → thuật ngữ của engine. Bảng và số liệu: `docs/team/eval/gf-to-engine.md`.
//! Chỉ áp cho font Google; giá trị từ ánh xạ đứng trên số đo của engine và không xoá số đo.

/// (tag GF, class, subclass) được bật: cùng tên hoặc cùng định nghĩa.
const CLASSES: [(&str, &str, Option<&str>); 16] = [
    ("/Sans/Geometric", "sans", Some("geometric")),
    ("/Sans/Grotesque", "sans", Some("grotesque")),
    ("/Sans/Neo Grotesque", "sans", Some("neo_grotesque")),
    ("/Sans/Humanist", "sans", Some("humanist")),
    ("/Sans/Rounded", "sans", Some("rounded")),
    ("/Serif/Humanist Venetian", "serif", Some("venetian_oldstyle")),
    ("/Serif/Old Style Garalde", "serif", Some("garalde")),
    ("/Serif/Transitional", "serif", Some("transitional")),
    ("/Serif/Didone", "serif", Some("didone")),
    ("/Slab/Clarendon", "slab", Some("clarendon")),
    ("/Slab/Humanist", "slab", Some("humanist_slab")),
    ("/Script/Upright Script", "script", Some("upright_script")),
    ("/Monospace/Monospace", "mono", None),
    // nhóm Theme: xem `class_of`
    ("/Theme/Blackletter", "blackletter", None),
    ("/Theme/Stencil", "display", Some("stencil")),
    ("/Theme/Pixel", "display", Some("pixel_bitmap")),
];

/// Theme chỉ quyết class khi họ không có tag nào của các nhóm này (kể cả tag chưa ánh xạ).
const PRIMARY_GROUPS: [&str; 4] = ["/Sans/", "/Serif/", "/Slab/", "/Monospace/"];

const FEELINGS: [(&str, &str); 5] = [
    ("sincerity", "/Expressive/Sincere"),
    ("excitement", "/Expressive/Excited"),
    ("competence", "/Expressive/Competent"),
    ("sophistication", "/Expressive/Sophisticated"),
    ("ruggedness", "/Expressive/Rugged"),
];

fn mapped(path: &str) -> Option<(&'static str, Option<&'static str>)> {
    CLASSES.iter().find(|c| c.0 == path).map(|c| (c.1, c.2))
}

/// Class/subclass từ tag của một họ: tag được ánh xạ có điểm cao nhất (hoà → đường dẫn nhỏ hơn).
pub fn class_of(tags: &[(String, u8)]) -> Option<(&'static str, Option<&'static str>)> {
    let has_primary = tags.iter().any(|(p, _)| PRIMARY_GROUPS.iter().any(|g| p.starts_with(g)));
    tags.iter()
        .filter(|(p, _)| !(has_primary && p.starts_with("/Theme/")))
        .filter_map(|(p, s)| mapped(p).map(|m| (*s, p, m)))
        .max_by(|a, b| a.0.cmp(&b.0).then_with(|| b.1.cmp(a.1)))
        .map(|x| x.2)
}

/// Các tag ánh xạ về đúng class (và subclass, nếu hỏi) này — cho bộ lọc.
pub fn tags_of_class(class: &str) -> impl Iterator<Item = &'static str> {
    CLASSES.iter().filter(move |c| c.1 == class).map(|c| c.0)
}

/// Tag Feeling cùng tên với chiều tính cách.
pub fn feeling_of(dim: &str) -> Option<&'static str> {
    FEELINGS.iter().find(|f| f.0 == dim).map(|f| f.1)
}

pub fn dim_of(path: &str) -> Option<&'static str> {
    FEELINGS.iter().find(|f| f.1 == path).map(|f| f.0)
}

/// Tên custom tag (tên tiếng Anh của GF) cho tag không ánh xạ được; `None` = đã ánh xạ, hoặc điểm chất lượng nội bộ.
pub fn custom_tag_name(path: &str) -> Option<&str> {
    let (group, name) = path.strip_prefix('/')?.split_once('/')?;
    (group != "Quality" && mapped(path).is_none() && dim_of(path).is_none()).then_some(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tags(list: &[(&str, u8)]) -> Vec<(String, u8)> {
        list.iter().map(|(p, s)| (p.to_string(), *s)).collect()
    }

    #[test]
    fn the_highest_scored_mapped_tag_decides_the_type_class() {
        assert_eq!(class_of(&tags(&[("/Sans/Geometric", 60), ("/Sans/Humanist", 90)])), Some(("sans", Some("humanist"))));
        assert_eq!(class_of(&tags(&[("/Serif/Old Style Garalde", 80)])), Some(("serif", Some("garalde"))));
        assert_eq!(class_of(&tags(&[("/Monospace/Monospace", 100)])), Some(("mono", None)));
        // tag mơ hồ và tag cảm giác không quyết class
        assert_eq!(class_of(&tags(&[("/Serif/Scotch", 100), ("/Expressive/Vintage", 90)])), None);
    }

    #[test]
    fn theme_tags_decide_the_class_only_without_a_sans_serif_slab_or_mono_tag() {
        assert_eq!(class_of(&tags(&[("/Theme/Pixel", 100)])), Some(("display", Some("pixel_bitmap"))));
        assert_eq!(class_of(&tags(&[("/Theme/Stencil", 100), ("/Slab/Clarendon", 55)])), Some(("slab", Some("clarendon"))));
        // có tag nhóm chữ dù là tag mơ hồ → theme không được quyết
        assert_eq!(class_of(&tags(&[("/Theme/Pixel", 100), ("/Sans/Superellipse", 60)])), None);
    }

    #[test]
    fn feelings_map_to_the_dimension_of_the_same_name() {
        assert_eq!(feeling_of("competence"), Some("/Expressive/Competent"));
        assert_eq!(dim_of("/Expressive/Rugged"), Some("ruggedness"));
        assert_eq!(dim_of("/Expressive/Vintage"), None);
    }

    #[test]
    fn unmapped_tags_become_custom_tags_named_like_google_fonts_does() {
        assert_eq!(custom_tag_name("/Expressive/Vintage"), Some("Vintage"));
        assert_eq!(custom_tag_name("/Serif/Scotch"), Some("Scotch"));
        assert_eq!(custom_tag_name("/Special use/Symbols"), Some("Symbols"));
        for mapped in ["/Sans/Humanist", "/Expressive/Sincere", "/Theme/Pixel", "/Monospace/Monospace", "/Quality/Drawing"] {
            assert_eq!(custom_tag_name(mapped), None, "{mapped}");
        }
    }
}
