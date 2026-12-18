//! Những gì biết được về một họ ngoài hồ sơ đo (cho facet), và cách `FaceQueryDto` của Library áp lên họ Google CHƯA tải:
//! chỉ khẳng định điều danh mục nói; điều danh mục không nói trả `Unknown` để giao diện đếm riêng.

use crate::dto::family_cards::{FamilyCardDto, FamilyViDto};
use crate::dto::langs::{LangModeDto, LangFilterDto};
use crate::dto::library::{FaceQueryDto, ViFilterDto};

#[derive(Debug, Default, Clone, serde::Serialize, serde::Deserialize)]
pub(crate) struct CardFacts {
    pub weights: Vec<u16>,
    pub italic: bool,
    pub upright: bool,
    /// Dải trục `wght` của họ Variable.
    pub wght: Option<(f64, f64)>,
    /// `ttf`/`otf` theo file của danh mục; rỗng = không biết.
    pub formats: Vec<String>,
}

impl CardFacts {
    /// Từ danh sách kiểu của thẻ (trục lấy từ thẻ).
    pub fn of(styles: impl Iterator<Item = (Option<u16>, bool)>, card: &FamilyCardDto, formats: Vec<String>) -> Self {
        let mut f = CardFacts { formats, ..Default::default() };
        for (weight, italic) in styles {
            f.weights.extend(weight);
            f.italic |= italic;
            f.upright |= !italic;
        }
        f.wght = card.axes.iter().find(|a| a.tag == "wght").map(|a| (a.min, a.max));
        f.formats.sort();
        f.formats.dedup();
        f
    }

    /// Các bậc 100…900 mà họ có: kiểu rơi vào bậc đó, hoặc trục `wght` phủ tới.
    pub fn weight_steps(&self) -> Vec<u16> {
        (1..=9u16)
            .map(|i| i * 100)
            .filter(|&b| self.weights.iter().any(|&w| (w.saturating_add(50) / 100 * 100).clamp(100, 900) == b) || self.wght.is_some_and(|(lo, hi)| lo <= f64::from(b) && f64::from(b) <= hi))
            .collect()
    }
}

/// Class của FontAtlas theo category Google (dùng tới khi font được đo).
pub(crate) fn class_of_category(category: &str) -> Option<&'static str> {
    Some(match category {
        "sans-serif" => "sans",
        "serif" => "serif",
        "display" => "display",
        "handwriting" => "handwriting",
        "monospace" => "mono",
        _ => return None,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Match {
    Yes,
    No,
    Unknown,
}

/// `license` của thẻ Google → `license_class` mà bộ lọc Library gửi.
fn license_class(license: &str) -> &'static str {
    match license {
        "OFL" => "ofl",
        "Apache" => "apache",
        _ => "other",
    }
}

fn lang(card: &FamilyCardDto, f: &LangFilterDto) -> Match {
    // danh mục chỉ khẳng định được tiếng Việt
    if f.code == "vie" && card.vi == FamilyViDto::Full { Match::Yes } else { Match::Unknown }
}

/// Áp bộ lọc theo face lên họ chưa có file. `No` thắng `Unknown`: họ chắc chắn không khớp thì không tính là "chưa biết".
pub(crate) fn match_catalogue(card: &FamilyCardDto, facts: &CardFacts, q: &FaceQueryDto) -> Match {
    let overlaps = |axis: &str, lo: f64, hi: f64| card.axes.iter().any(|a| a.tag == axis && a.min <= hi && lo <= a.max);
    let no = [
        // chưa có file nên không thuộc nguồn, Font List hay danh sách face nào
        !q.source_ids.is_empty() || q.face_keys.is_some() || q.collection_id.is_some(),
        q.favorites_only && !card.is_favorite,
        !q.tag_ids.iter().all(|t| card.tag_ids.contains(t)),
        !q.classes.is_empty() && !card.class.as_ref().is_some_and(|c| q.classes.contains(c)),
        !q.license.is_empty() && !q.license.iter().any(|l| l.eq_ignore_ascii_case(license_class(&card.license))),
        q.variable.is_some_and(|v| v == card.axes.is_empty()),
        q.italic.is_some_and(|i| if i { !facts.italic } else { !facts.upright }),
        q.style_count.is_some_and(|r| !(r[0].min(r[1])..=r[0].max(r[1])).contains(&card.style_count)),
        q.weight_class.is_some_and(|[lo, hi]| {
            let covered = q.var_axis_match.wght && overlaps("wght", f64::from(lo), f64::from(hi));
            !(covered || facts.weights.iter().any(|w| (lo..=hi).contains(w)))
        }),
        !q.formats.is_empty() && !facts.formats.is_empty() && !q.formats.iter().any(|f| facts.formats.contains(&f.trim().to_ascii_lowercase())),
    ];
    if no.contains(&true) {
        return Match::No;
    }
    let vietnamese = card.vi == FamilyViDto::Full;
    let langs_unknown = !q.langs.is_empty()
        && match q.lang_mode {
            LangModeDto::All => q.langs.iter().any(|f| lang(card, f) != Match::Yes),
            LangModeDto::Any => q.langs.iter().all(|f| lang(card, f) != Match::Yes),
        };
    let unknown = [
        matches!(q.vi, Some(ViFilterDto::Full | ViFilterDto::Supported)) && !vietnamese,
        q.hard.iter().any(|h| !(vietnamese && matches!(h.as_str(), "vi_supported" | "vi_complete"))),
        langs_unknown,
        !q.formats.is_empty() && facts.formats.is_empty(),
        !q.subclasses.is_empty(),
        q.confident_only || q.certain_only || q.min_confidence.is_some(),
        !q.traits.is_empty(),
        !q.anatomy.is_empty(),
        !q.ot_features.is_empty(),
        q.color.is_some(),
        q.width_class.is_some(),
        // trục đo từ hình chữ (không phải trục fvar)
        !q.axis_filters.is_empty() || !q.raw_axis_ranges.is_empty(),
    ];
    if unknown.contains(&true) { Match::Unknown } else { Match::Yes }
}
