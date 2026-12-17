//! Tool đọc theo hợp đồng `docs/team/plans/2026-12-01-ai-mcp-tool-contract.md` (đầu mối đổi: 08), dùng lại service của app.

use std::collections::{HashMap, HashSet};

use fontatlas_index::FaceKey as IxKey;
use fontatlas_store::{DesiredState, StoreError};
use serde_json::{Map, Value, json};

use crate::dto::analysis::{CompareOptsDto, LangDto, SimilarModeDto, SimilarOptsDto};
use crate::dto::library::{FaceKeyDto, FaceQueryDto, FaceRowDto};
use crate::dto::suggest::{LockedSlotDto, RoleRefDto, SuggestCombosReqDto, SuggestPartnersReqDto};
use crate::error::CmdError;
use crate::services::library::EffMap;
use crate::services::{analysis, cases, compare, describe, duplicates, langs, library, smart_sets, sources, suggest, suggest_pair};

use super::out::{parse_ref, ref_of};
use super::session::Ready;

pub const DEFAULT_LIMIT: u32 = 20;
pub const MAX_LIMIT: u32 = 50;
/// `license_class` được coi là giấy phép mở (công tắc `ai_mcp_open_only`).
/// Trần số thẻ duyệt cho một lần `search_families` có lọc phụ (thư viện thật vài nghìn họ).
const MAX_FAMILY_SCAN: u32 = 5000;
const OPEN_LICENSES: [&str; 2] = ["ofl", "apache"];
const MAX_VI_MISSING: usize = 60;
/// Trần đầu vào (hợp đồng §2): chuỗi, mảng lọc, `roles`/`locked`/`refs`.
const MAX_INPUT_STRING: usize = 200;
const MAX_INPUT_ARRAY: usize = 20;
const MAX_ROLES: usize = 6;
const MAX_CASE_FACES: usize = 200;
/// `list_facets.tags`: phần còn lại lấy bằng `list_tags`.
const MAX_FACET_TAGS: usize = 50;
/// `get_fonts.refs`, `search_fonts.fields`, số ô tối đa của `list_facets` chéo, số phép lọc đo.
const MAX_BATCH_REFS: usize = 50;
const MAX_MEASURES: usize = 16;
const MAX_FACET_CELLS: usize = 200;
/// Với `fields[]`, mỗi mục lớn hơn nhiều: trang nhỏ hơn để phản hồi ≤ 256 KB.
const MAX_LIMIT_WITH_FIELDS: u32 = 20;
/// Ngân sách byte của một lần `get_fonts` (trần phản hồi là 256 KB): ref chưa vừa được trả ở `deferred` để gọi lại.
const BATCH_BYTE_BUDGET: usize = 200_000;
/// Cột thêm có thể chọn bằng `fields[]` (ngoài `FaceSummary` luôn có).
const DETAIL_FIELDS: [&str; 15] =
    ["designer", "foundry", "version", "licenseText", "licenseUrl", "glyphCount", "languages", "axes", "variationAxes", "openType", "vietnamese", "otherCopies", "embedding", "anatomy", "color"];
/// Khoá trục đo hợp lệ cho `measures` (khớp `AxisId::key`) và các tên gọi ngắn.
const MEASURE_ALIASES: [(&str, &str); 3] = [("x_height", "x_height_em"), ("stem_weight", "stem"), ("ascender", "ascender_em")];
/// Chiều nhóm của `list_facets`.
const FACET_DIMS: [&str; 4] = ["class", "language", "license", "viStatus"];

/// Lỗi của một lần gọi: chỉ có MÃ. `protocol` → lỗi JSON-RPC `-32602`.
#[derive(Debug)]
pub struct ToolError {
    pub code: String,
    pub protocol: bool,
}

impl ToolError {
    pub fn new(code: &str) -> ToolError {
        ToolError { code: code.into(), protocol: false }
    }

    fn unknown_ref() -> ToolError {
        ToolError { code: "unknown_ref".into(), protocol: true }
    }

    /// Tham số sai dạng so với schema.
    pub fn invalid() -> ToolError {
        ToolError { code: "invalid_arg".into(), protocol: true }
    }
}

fn code_of(code: &str) -> &str {
    match code {
        "not_initialized" => "library_not_ready",
        "outdated_schema" | "newer_schema" => "library_version",
        "invalid_arg" | "not_found" => code,
        c if c.ends_with("_unknown") || c.ends_with("_invalid") || c.ends_with("_duplicate") => "invalid_arg",
        _ => "internal",
    }
}

impl From<StoreError> for ToolError {
    fn from(e: StoreError) -> ToolError {
        // chỉ mã: thông điệp có thể chứa đường dẫn DB
        eprintln!("fontatlas mcp: store: {}", e.code());
        ToolError::new(code_of(e.code()))
    }
}

impl From<CmdError> for ToolError {
    fn from(e: CmdError) -> ToolError {
        // chỉ mã: thông điệp có thể chép chuỗi người gọi hoặc đường dẫn
        eprintln!("fontatlas mcp: {}", e.code);
        ToolError::new(code_of(&e.code))
    }
}

// ---- khai báo ----

pub struct Spec {
    pub name: &'static str,
    pub description: &'static str,
    pub schema: Value,
    pub output: Value,
}

fn object(props: Value, required: &[&str]) -> Value {
    json!({ "type": "object", "properties": props, "required": required, "additionalProperties": false })
}

fn paging(mut props: Value) -> Value {
    props["limit"] = json!({ "type": "integer", "minimum": 1, "description": "Default 20, at most 50." });
    props["offset"] = json!({ "type": "integer", "minimum": 0 });
    props
}

/// Schema đầu ra: các khoá cấp một (đều luôn có mặt).
fn returns(keys: &[(&str, &str)]) -> Value {
    let props: Map<String, Value> = keys.iter().map(|(k, t)| (k.to_string(), json!({ "type": t }))).collect();
    let required: Vec<&str> = keys.iter().map(|(k, _)| *k).collect();
    json!({ "type": "object", "properties": props, "required": required })
}

/// Như `returns` nhưng không khai khoá bắt buộc: đầu ra đổi dạng theo tham số.
fn open_returns(keys: &[(&str, &str)]) -> Value {
    let props: Map<String, Value> = keys.iter().map(|(k, t)| (k.to_string(), json!({ "type": t }))).collect();
    json!({ "type": "object", "properties": props, "required": [], "additionalProperties": false })
}

fn measures_schema() -> Value {
    let mut axes: Vec<&str> = fontatlas_index::AxisId::ALL.iter().map(|a| a.key()).collect();
    axes.extend(MEASURE_ALIASES.iter().map(|(alias, _)| *alias)); // client kiểm schema phải thấy cả tên gọi ngắn
    json!({
        "type": "array", "maxItems": MAX_MEASURES,
        "description": "Filters on measured traits; all must match. unit raw (default) uses the measured value; percentile uses the 0-1 rank within the library (values outside 0-1 are rejected). Aliases: x_height = x_height_em, stem_weight = stem, ascender = ascender_em.",
        "items": object(json!({
            "axis": { "type": "string", "enum": axes },
            "min": { "type": "number" }, "max": { "type": "number" },
            "unit": { "type": "string", "enum": ["raw", "percentile"] }
        }), &["axis"])
    })
}

/// Đặc trưng giải phẫu đã qua gold (nguồn: `anatomy2::SHIPPED`); nhãn/chú giải tiếng Anh để AI diễn đạt lại cho người dùng.
const ANATOMY_TEXT: &[(&str, &str, &str)] = &[
    ("a_storey", "Storeys of the a", "Whether the lowercase a is single-storey (one bowl) or double-storey (bowl with a hook above)."),
    ("apex_a", "Apex of the A", "Top of the capital A: pointed, flat (truncated) or round."),
    ("apex_m", "Apex of the M", "Outer top corners of the capital M where the stems meet the diagonals: pointed, flat or round."),
    ("apex_v", "Apex of the V", "Bottom vertex of the capital V: pointed, flat or round."),
    ("apex_w", "Apex of the W", "Bottom vertices of the capital W: pointed, flat or round."),
    ("cap_i_bars", "Capital I bars", "Whether the capital I has horizontal bars (serifs) at top and bottom."),
    ("dot_shape", "Dot shape", "Shape of the dots on i and j: round, square or other."),
    ("figures_default", "Default figures", "Whether the default numerals are lining (cap height) or oldstyle (varying heights)."),
    ("four_top", "Top of the 4", "Whether the diagonal and vertical strokes of the 4 meet at a closed point or leave the top open."),
    ("g_storey", "Storeys of the g", "Whether the lowercase g is single-storey (one bowl and a tail) or double-storey (a bowl linked to a second loop below)."),
    ("m_legs", "Legs of the m", "Whether the stems of the lowercase m are vertical or splayed outwards."),
    ("one_flag", "Flag of the 1", "Shape of the figure 1: flag only, flag with a foot serif, or a bare stem."),
    ("q_tail", "Tail of the Q", "Where the tail of the capital Q sits: outside the bowl, crossing into its counter, or detached from it."),
    ("seven_bar", "Bar on the 7", "Whether the 7 has a crossbar through its stem."),
    ("zero_style", "Zero style", "Whether the zero is plain, slashed or dotted."),
];
const ANATOMY_MAX_TRAITS: usize = 6;

const FORMATS: [&str; 6] = ["ttf", "otf", "ttc", "otc", "woff", "woff2"];
const MAX_OT_FEATURES: usize = 12;

/// Tham số lọc nhóm kiểu: thẻ OpenType, font màu, định dạng file (dùng chung `search_fonts` và `list_facets`).
fn filter_props() -> Map<String, Value> {
    let Value::Object(m) = json!({
        "otFeatures": { "type": "array", "maxItems": MAX_OT_FEATURES, "items": { "type": "string" }, "description": "OpenType feature tags the font must have, 4 characters each: liga, smcp, onum, lnum, tnum, frac, swsh, calt, ss01 to ss20. Lining and oldstyle figures are lnum and onum. See list_facets facet filters for the tags in the library." },
        "otMode": { "type": "string", "enum": ["all", "any"], "description": "With otFeatures: all (default) needs every tag, any needs at least one." },
        "color": { "type": "boolean", "description": "true: color fonts only (COLR, SVG, sbix or CBDT). false: no color fonts." },
        "formats": { "type": "array", "maxItems": 6, "items": { "type": "string", "enum": FORMATS }, "description": "File format, any of the listed." },
        "styleMin": { "type": "integer", "description": "Fonts whose family has at least this many styles." },
        "styleMax": { "type": "integer", "description": "Fonts whose family has at most this many styles." }
    }) else { unreachable!() };
    m
}

/// Gộp `filter_props` vào object thuộc tính của một công cụ.
fn with_filters(mut props: Value) -> Value {
    if let Value::Object(o) = &mut props {
        o.extend(filter_props());
    }
    props
}

fn anatomy_schema() -> Value {
    let props: Map<String, Value> = fontatlas_core::anatomy2::SHIPPED
        .iter()
        .map(|(id, codes)| {
            let mut all: Vec<&str> = codes.to_vec();
            all.push(fontatlas_core::anatomy2::NOT_APPLICABLE);
            (id.to_string(), json!({ "type": "array", "items": { "type": "string", "enum": all } }))
        })
        .collect();
    json!({
        "type": "object", "maxProperties": ANATOMY_MAX_TRAITS, "properties": props, "additionalProperties": false,
        "description": "Filter on anatomy traits: AND between traits, OR between the codes of one trait. not_applicable matches fonts the trait does not apply to (script, display, blackletter). Fonts without a measured value never match. Some values are beta (see list_facets with facet anatomy)."
    })
}

fn fields_schema() -> Value {
    json!({ "type": "array", "maxItems": 20, "items": { "type": "string", "enum": DETAIL_FIELDS }, "description": "Extra columns beyond the summary." })
}

fn page_schema() -> Value {
    returns(&[("total", "integer"), ("offset", "integer"), ("limit", "integer"), ("items", "array")])
}

/// Mô tả tool là văn bản CỐ ĐỊNH của ta: không bao giờ chèn dữ liệu từ thư viện.
pub fn specs() -> Vec<Spec> {
    let font = json!({ "type": "string", "description": "A font ref returned by another tool, e.g. from search_fonts." });
    let strings = json!({ "type": "array", "items": { "type": "string" } });
    let boolean = json!({ "type": "boolean" });
    let integer = json!({ "type": "integer" });
    let role = json!({ "type": "string", "description": "e.g. heading, subheading, body, caption." });
    let level = json!({ "type": "string", "enum": ["similar", "moderate", "contrast"] });
    let contrast_axes = json!({
        "type": "object",
        "description": "Wanted contrast against the anchor, per axis: class, weight (steps of 100), xHeight, personality ({dim}: partner is rated high on that Aaker dimension: sincerity, excitement, competence, sophistication or ruggedness). Personality scores are Beta.",
        "properties": { "class": level, "weight": level, "xHeight": level, "personality": { "type": "object", "properties": { "dim": { "type": "string", "enum": fontatlas_core::personality::DIMS } }, "required": ["dim"], "additionalProperties": false } },
        "additionalProperties": false
    });
    let scripts = json!({ "type": "array", "items": { "type": "string", "enum": ["Latn", "Cyrl", "Grek", "Arab", "Hebr", "Deva", "Thai", "Jpan", "Hans", "Hang"] }, "description": "ISO 15924 scripts every partner must cover fully." });
    vec![
        Spec {
            name: "search_fonts",
            description: "Search the local font library. Returns metadata only, with an opaque ref per font. All filters are optional and combine with AND. personality (brand personality scores, only dimensions rated high) is Beta: treat it as a hint, not a fact.",
            schema: object(
                paging(with_filters(json!({
                    "query": { "type": "string", "description": "Family or style name." },
                    "class": { "type": "array", "items": { "type": "string" }, "description": "serif, slab, sans, mono, script, handwriting, display, blackletter, symbol, uncertain." },
                    "weightMin": integer, "weightMax": integer,
                    "language": { "type": "array", "items": { "type": "string" }, "description": "ISO 639-3 codes; all must be fully covered." },
                    "vietnamese": { "type": "string", "enum": ["full", "supported"] },
                    "license": { "type": "array", "items": { "type": "string" }, "description": "ofl, apache, other, unknown." },
                    "italic": boolean, "variable": boolean, "favorite": boolean, "active": boolean, "cloudOnly": boolean,
                    "tagId": integer, "fontSetId": integer,
                    "sort": { "type": "string", "enum": ["auto", "family", "weight", "added", "released", "file_created"] },
                    "measures": measures_schema(),
                    "anatomy": anatomy_schema(),
                    "anatomyGroup": { "type": "string", "enum": ["face", "family"], "description": "With anatomy: family keeps every style of a family when at least one style matches. Default face." },
                    "fields": fields_schema()
                }))),
                &[],
            ),
            output: page_schema(),
        },
        Spec {
            name: "search_families",
            description: "Search font families as cards, covering both the local library and the online catalog (not-yet-downloaded Google Fonts families have no measurements). Returns metadata only. All filters are optional and combine with AND. Adobe Fonts the user added but has not installed are listed last with source adobe and availability adobe_apps_only: names only, usable inside Adobe apps only, no font ref.",
            schema: object(
                paging(json!({
                    "query": { "type": "string", "description": "Family or designer name." },
                    "source": { "type": "array", "items": { "type": "string", "enum": ["library", "google", "adobe"] } },
                    "availability": { "type": "array", "items": { "type": "string", "enum": ["local", "downloaded", "active", "notDownloaded", "adobe_apps_only"] } },
                    "category": { "type": "array", "items": { "type": "string" }, "description": "serif, sans-serif, display, handwriting, monospace." },
                    "subset": { "type": "array", "items": { "type": "string" }, "description": "Script subsets such as latin, vietnamese." },
                    "variable": boolean,
                    "license": { "type": "array", "items": { "type": "string" }, "description": "ofl, apache, other, unknown." },
                    "vietnamese": boolean,
                    "favorite": boolean,
                    "styleMin": { "type": "integer", "description": "Families with at least this many styles." },
                    "styleMax": { "type": "integer", "description": "Families with at most this many styles." },
                    "sort": { "type": "string", "enum": ["name", "added", "styleCount"] },
                    "descending": boolean
                })),
                &[],
            ),
            output: page_schema(),
        },
        Spec {
            name: "get_family",
            description: "One family card: metadata, license, variable axes, subsets, Vietnamese coverage and its styles with a ref for each style that is in the library.",
            schema: object(json!({ "id": { "type": "string", "description": "A family id returned by search_families, e.g. library:inter." } }), &["id"]),
            output: returns(&[("id", "string"), ("family", "string"), ("source", "string"), ("styles", "array")]),
        },
        Spec {
            name: "activate_fonts",
            description: "Turn fonts on in the user's design apps, right now and without asking. Needs FontAtlas to be running. At most 50 fonts per call and 200 per hour; the user can undo it. Fonts that cannot be changed are reported in skipped with a code.",
            schema: object(json!({ "refs": { "type": "array", "items": font, "minItems": 1, "maxItems": 50 }, "pairingId": integer, "scope": { "type": "string", "enum": ["session", "permanent"], "description": "session (default) lasts until restart." } }), &[]),
            output: returns(&[("done", "integer"), ("skipped", "array"), ("failed", "array"), ("undoUntil", "integer")]),
        },
        Spec {
            name: "deactivate_fonts",
            description: "Turn fonts off again. Needs FontAtlas to be running. At most 50 fonts per call and 200 per hour; the user can undo it. No font file is deleted.",
            schema: object(json!({ "refs": { "type": "array", "items": font, "minItems": 1, "maxItems": 50 }, "pairingId": integer }), &[]),
            output: returns(&[("done", "integer"), ("skipped", "array"), ("failed", "array"), ("undoUntil", "integer")]),
        },
        Spec {
            name: "get_font_path",
            description: "Absolute path of a font file on the user's computer. Use this instead of searching the filesystem or asking for access to font folders such as ~/Library/Fonts. To only look at a font, use render_specimen. Only works while the user has switched on sharing font paths with AI in FontAtlas; Adobe fonts are never shared. Every call is logged for the user.",
            schema: object(json!({ "ref": font }), &["ref"]),
            output: returns(&[("ref", "string"), ("path", "string"), ("licenseClass", "string")]),
        },
        Spec {
            name: "get_font_file",
            description: "The font file itself (at most 5 MB), returned as an embedded resource. This is the way to get a font file: do not read the filesystem or ask for access to ~/Library/Fonts. To only look at a font, use render_specimen. Only works while the user has switched on sharing font files with AI in FontAtlas; Adobe fonts are never shared. Fonts may be copyrighted: sharing is the user's decision. Every call is logged for the user.",
            schema: object(json!({ "ref": font }), &["ref"]),
            output: returns(&[("ref", "string"), ("bytes", "integer"), ("licenseClass", "string"), ("licenseNotice", "string")]),
        },
        Spec {
            name: "render_specimen",
            description: "See a font: a PNG of your text (one line, at most 80 characters) set in that font, black on white. Use this to judge how a font looks; it needs no font file and no filesystem access. Text that does not fit is cut and reported as truncated. At most 60 per minute. Adobe fonts are not rendered. FontAtlas must be open: every picture sent is logged for the user.",
            schema: object(json!({ "ref": font, "text": { "type": "string" }, "size": { "type": "integer", "enum": SPECIMEN_SIZES, "description": "Pixel size, default 96." } }), &["ref", "text"]),
            output: returns(&[("ref", "string"), ("width", "integer"), ("height", "integer"), ("truncated", "boolean"), ("text", "string")]),
        },
        Spec {
            name: "list_facets",
            description: "Counts of classes, languages and licenses in the library (and tags when sharing is on); facet anatomy adds counts of anatomy traits and facet filters adds counts of OpenType tags, color and file formats. With groupBy (up to 3 of class, language, license, viStatus) and the same optional filters as search_fonts, returns cross-counts instead: cells of {keys, count}.",
            schema: object(
                with_filters(json!({
                    "groupBy": { "type": "array", "maxItems": 3, "items": { "type": "string", "enum": FACET_DIMS } },
                    "class": { "type": "array", "items": { "type": "string" } },
                    "weightMin": integer, "weightMax": integer,
                    "language": { "type": "array", "items": { "type": "string" }, "description": "ISO 639-3 codes; all must be fully covered." },
                    "vietnamese": { "type": "string", "enum": ["full", "supported"] },
                    "license": { "type": "array", "items": { "type": "string" } },
                    "italic": boolean, "variable": boolean,
                    "measures": measures_schema(),
                    "anatomy": anatomy_schema(),
                    "anatomyGroup": { "type": "string", "enum": ["face", "family"], "description": "Count faces (default) or families in the anatomy facet." },
                    "facet": { "type": "string", "enum": ["anatomy", "filters"], "description": "anatomy: for each shipped trait, its values with count, beta flag, and the number of fonts without a measured value. filters: the most common OpenType tags, color and non-color fonts, and file formats, each counted with every other filter applied. Only returned when asked." }
                })),
                &[],
            ),
            output: open_returns(&[("anatomy", "array"), ("filters", "object"), ("classes", "array"), ("languages", "array"), ("licenses", "array"), ("groupBy", "array"), ("total", "integer"), ("cells", "array"), ("truncated", "boolean")]),
        },
        Spec {
            name: "get_font",
            description: "Details of one font: metadata, license, measured traits, languages, Vietnamese coverage, OpenType groups, variable axes, other copies, color font flag, activation state, anatomy (measured details such as zero style, each with code and beta flag; only those that could be measured) and personality (brand personality scores, only dimensions rated high; measured dimensions are Beta, those with source \"google\" come from Google Fonts tags).",
            schema: object(json!({ "ref": font }), &["ref"]),
            output: returns(&[("ref", "string"), ("family", "string"), ("axes", "array"), ("languages", "object"), ("openType", "array"), ("vietnamese", "object")]),
        },
        Spec {
            name: "get_fonts",
            description: "Details of up to 50 fonts in one call, same fields as get_font. Optional fields[] keeps only the listed extra columns. A malformed ref fails the whole call (unknown_ref); well-formed refs that are not in the library are listed in notFound; refs that did not fit the response size budget are listed in deferred (call again with them).",
            schema: object(json!({ "refs": { "type": "array", "items": font, "minItems": 1, "maxItems": 50 }, "fields": fields_schema() }), &["refs"]),
            output: returns(&[("items", "array"), ("notFound", "array"), ("deferred", "array")]),
        },
        Spec {
            name: "list_sources",
            description: "Where fonts come from: the Library, watched folders and online sources, with face counts and status. No file paths (only when sharing is turned on in FontAtlas).",
            schema: object(json!({}), &[]),
            output: returns(&[("items", "array")]),
        },
        Spec {
            name: "resolve_term",
            description: "Translates a design word or phrase (Vietnamese or English, e.g. warm, trustworthy) into measured-trait filters and hard constraints using the built-in dictionary. Use the filters with search_fonts.",
            schema: object(json!({ "term": { "type": "string", "description": "A short phrase." } }), &["term"]),
            output: returns(&[("matched", "array"), ("filters", "array"), ("hard", "array"), ("unknownWords", "array")]),
        },
        Spec {
            name: "find_similar",
            description: "Fonts that look like the given one, with the traits that match and differ. mode overall (default) is the overall look; structure (similar construction) and details (similar small features) are beta and return one best style per family.",
            schema: object(json!({ "ref": font, "limit": integer, "sameFamily": boolean, "mode": { "type": "string", "enum": ["overall", "structure", "details"] } }), &["ref"]),
            output: returns(&[("method", "string"), ("mode", "string"), ("items", "array")]),
        },
        Spec {
            name: "suggest_partners",
            description: "Fonts that could pair with the given heading font for a role, with reason codes. No scores. Each item carries basis (class, weight, xHeight: level similar/moderate/contrast plus the measured number) and the page carries applied (what was used). languages and contrastAxes narrow the results. styles: weight_width, mono_companion, superfamily, contrast, display_vs_neutral, same_structure, same_era, harmony (needs the image model); weight_width alone returns several faces of one family.",
            schema: object(paging(json!({ "ref": font, "role": role, "styles": strings, "vietnameseOnly": boolean, "languages": scripts, "contrastAxes": contrast_axes })), &["ref"]),
            output: page_schema(),
        },
        Spec {
            name: "role_fit",
            description: "How well one font fits a role: good, ok, weak or unknown, with reason codes.",
            schema: object(json!({ "ref": font, "role": role }), &["ref", "role"]),
            output: returns(&[("fit", "string"), ("reasons", "array")]),
        },
        Spec {
            name: "suggest_combos",
            description: "Font combinations for a list of roles. The first role is the anchor. The same seed gives the same result. Each slot has reasons and basis against the anchor (class, weight, xHeight); combos have viMissing. styles, languages and contrastAxes narrow the partners of unlocked slots.",
            schema: object(
                json!({
                    "roles": strings,
                    "locked": { "type": "array", "items": object(json!({ "role": role, "ref": font }), &["role", "ref"]) },
                    "k": { "type": "integer", "description": "3 to 5." },
                    "seed": { "type": "integer", "minimum": 0 },
                    "styles": strings,
                    "vietnameseOnly": boolean,
                    "languages": scripts,
                    "contrastAxes": contrast_axes
                }),
                &[],
            ),
            output: returns(&[("combos", "array")]),
        },
        Spec {
            name: "compare_fonts",
            description: "Measured traits of 2 to 6 fonts side by side. The first one is the baseline.",
            schema: object(json!({ "refs": { "type": "array", "items": font, "minItems": 2, "maxItems": 6 } }), &["refs"]),
            output: returns(&[("items", "array")]),
        },
        Spec { name: "list_active_fonts", description: "Fonts currently activated through FontAtlas.", schema: object(paging(json!({})), &[]), output: page_schema() },
        Spec {
            name: "get_library_health",
            description: "Report only: counts of duplicates, missing files and unreadable fonts, and PostScript name clashes. Nothing is changed.",
            schema: object(json!({}), &[]),
            output: returns(&[("duplicateGroups", "integer"), ("missingFiles", "integer"), ("nameClashes", "array"), ("problems", "integer")]),
        },
        Spec { name: "list_font_sets", description: "Font Sets, the user's saved groups of fonts (only when sharing Pairings and Font Sets is turned on in FontAtlas). Each item has smart: true for a Smart Set, whose members follow its rules.", schema: object(paging(json!({})), &[]), output: page_schema() },
        Spec { name: "list_tags", description: "Tags (only when sharing is turned on in FontAtlas).", schema: object(paging(json!({})), &[]), output: page_schema() },
        Spec { name: "list_pairings", description: "Pairings (client or project font sets; only when sharing is turned on in FontAtlas).", schema: object(paging(json!({})), &[]), output: page_schema() },
        Spec {
            name: "get_pairing",
            description: "Fonts and combos of one Pairing (only when sharing is turned on). Free-text notes are never returned.",
            schema: object(json!({ "pairingId": integer }), &["pairingId"]),
            output: returns(&[("id", "integer"), ("name", "string"), ("faceTotal", "integer"), ("faces", "array"), ("combos", "array")]),
        },
    ]
}

// ---- đọc tham số ----

/// Tên/tham số cũ (Case, Collection) vẫn gọi được, trả đúng như tên mới, nhưng không liệt kê trong `tools/list` (spec MCP v2 §2.0).
pub fn canonical(name: &str, args: &Map<String, Value>) -> (String, Map<String, Value>) {
    let name = match name {
        "list_cases" => "list_pairings",
        "get_case" => "get_pairing",
        "list_collections" | "list_font_lists" => "list_font_sets",
        n => n,
    };
    let mut args = args.clone();
    let rename = |args: &mut Map<String, Value>, from: &str, to: &str| {
        if !args.contains_key(to)
            && let Some(v) = args.remove(from)
        {
            args.insert(to.to_string(), v);
        }
    };
    rename(&mut args, "collectionId", "fontSetId");
    rename(&mut args, "fontListId", "fontSetId");
    if name == "get_pairing" {
        rename(&mut args, "caseId", "pairingId");
        rename(&mut args, "id", "pairingId");
    }
    (name.to_string(), args)
}

/// Kiểm đầu vào trước khi đọc bất cứ gì: đối số lạ bị từ chối (schema khai `additionalProperties: false`), chuỗi và mảng có trần.
pub fn check_args(name: &str, args: &Map<String, Value>) -> Result<(), ToolError> {
    let spec = specs().into_iter().find(|s| s.name == name).ok_or_else(ToolError::invalid)?;
    check_object(name, &spec.schema, args)
}

fn check_object(tool: &str, schema: &Value, args: &Map<String, Value>) -> Result<(), ToolError> {
    for (key, value) in args {
        let prop = schema["properties"].get(key).ok_or_else(ToolError::invalid)?;
        match value {
            Value::String(s) if s.chars().count() > MAX_INPUT_STRING => return Err(ToolError::invalid()),
            Value::Array(items) => {
                let max = match (tool, key.as_str()) {
                    ("get_fonts", "refs") => MAX_BATCH_REFS,
                    (_, "measures") => MAX_MEASURES,
                    (_, "roles" | "locked" | "refs") => MAX_ROLES,
                    _ => MAX_INPUT_ARRAY,
                };
                if items.len() > max {
                    return Err(ToolError::invalid());
                }
                for item in items {
                    match item {
                        Value::String(s) if s.chars().count() > MAX_INPUT_STRING => return Err(ToolError::invalid()),
                        Value::Object(o) => check_object(tool, &prop["items"], o)?,
                        Value::Array(_) => return Err(ToolError::invalid()),
                        _ => {}
                    }
                }
            }
            // chỉ `anatomy` nhận object: {đặc trưng: [mã]}, trần số đặc trưng/số mã/độ dài (mã lạ bị `apply_anatomy` từ chối)
            Value::Object(o) if key == "anatomy" => {
                let ok = o.len() <= ANATOMY_MAX_TRAITS
                    && o.iter().all(|(k, v)| {
                        k.chars().count() <= MAX_INPUT_STRING
                            && v.as_array().is_some_and(|a| a.len() <= 8 && a.iter().all(|x| x.as_str().is_some_and(|s| s.chars().count() <= MAX_INPUT_STRING)))
                    });
                if !ok {
                    return Err(ToolError::invalid());
                }
            }
            Value::Object(_) => return Err(ToolError::invalid()),
            _ => {}
        }
    }
    Ok(())
}

struct Args<'a>(&'a Map<String, Value>);

impl Args<'_> {
    fn get(&self, k: &str) -> Option<&Value> {
        self.0.get(k).filter(|v| !v.is_null())
    }

    fn parsed<T: serde::de::DeserializeOwned>(&self, k: &str) -> Result<Option<T>, ToolError> {
        self.get(k).map(|v| serde_json::from_value(v.clone()).map_err(|_| ToolError::invalid())).transpose()
    }

    fn need<T: serde::de::DeserializeOwned>(&self, k: &str) -> Result<T, ToolError> {
        self.parsed(k)?.ok_or_else(ToolError::invalid)
    }

    fn flag(&self, k: &str) -> Result<bool, ToolError> {
        Ok(self.parsed::<bool>(k)?.unwrap_or(false))
    }

    /// `limit` quá trần thì cắt, không báo lỗi.
    fn page(&self) -> Result<(u32, u32), ToolError> {
        let limit = self.parsed::<u32>("limit")?.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
        Ok((limit, self.parsed::<u32>("offset")?.unwrap_or(0)))
    }
}

// ---- ngữ cảnh một lần gọi ----

/// (hash, face_index, face_id, license_class)
type FaceListing = (Vec<u8>, u32, i64, Option<String>);

struct Ctx<'a> {
    r: &'a Ready,
    /// Mọi face AI được thấy: (hash, index) → face_id. Khi `open_only` chỉ có font giấy phép mở.
    ids: HashMap<(String, u32), i64>,
    active: HashMap<(String, u32), &'static str>,
    classes: EffMap,
    /// Nhóm trùng của cả thư viện, tính MỘT lần cho cả lần gọi (nhiều item cùng cần `otherCopies`).
    dups: std::cell::RefCell<Option<std::rc::Rc<Vec<crate::dto::analysis::DuplicateGroupDto>>>>,
}

impl<'a> Ctx<'a> {
    fn new(r: &'a Ready) -> Result<Ctx<'a>, ToolError> {
        let open_only = r.open_only;
        let (ids, active) = r.state.with_store(|s| {
            let read = || -> rusqlite::Result<Vec<FaceListing>> {
                let mut st = s.conn().prepare("SELECT fi.hash, f.face_index, f.face_id, f.license_class FROM faces f JOIN files fi ON fi.file_id = f.file_id")?;
                let rows = st.query_map([], |x| Ok((x.get(0)?, x.get(1)?, x.get(2)?, x.get(3)?)))?;
                rows.collect()
            };
            let ids: HashMap<(String, u32), i64> = read()
                .map_err(StoreError::from)?
                .into_iter()
                .filter(|x| !open_only || x.3.as_deref().is_some_and(|l| OPEN_LICENSES.contains(&l)))
                .filter_map(|(h, i, id, _)| {
                    let hash: [u8; 32] = h.try_into().ok()?;
                    Some(((blake3::Hash::from(hash).to_hex().to_string(), i), id))
                })
                .collect();
            let mut active = HashMap::new();
            for a in s.activation_rows()? {
                if a.state != DesiredState::Active {
                    continue;
                }
                let scope = a.scope.as_str();
                for k in s.face_keys_of_hash(&a.hash)? {
                    let k = FaceKeyDto::from(&k);
                    active.insert((k.hash_hex, k.face_index), scope);
                }
            }
            active.retain(|k, _| ids.contains_key(k));
            Ok((ids, active))
        })?;
        let classes = library::effective_classes(&r.state)?;
        Ok(Ctx { r, ids, active, classes, dups: std::cell::RefCell::new(None) })
    }

    fn dup_groups(&self) -> Result<std::rc::Rc<Vec<crate::dto::analysis::DuplicateGroupDto>>, ToolError> {
        if let Some(d) = self.dups.borrow().as_ref() {
            return Ok(d.clone());
        }
        let d = std::rc::Rc::new(duplicates::duplicate_groups(&self.r.state, &self.base_query())?);
        *self.dups.borrow_mut() = Some(d.clone());
        Ok(d)
    }

    fn visible(&self, k: &FaceKeyDto) -> bool {
        self.ids.contains_key(&(k.hash_hex.clone(), k.face_index))
    }

    /// `ref` đúng dạng VÀ có trong phần thư viện được thấy; ngược lại `unknown_ref`.
    fn font(&self, v: Option<String>) -> Result<FaceKeyDto, ToolError> {
        v.as_deref().and_then(parse_ref).filter(|k| self.visible(k)).ok_or_else(ToolError::unknown_ref)
    }

    /// Bộ lọc giấy phép tương ứng với công tắc (cho các service nhận `FaceQueryDto`).
    fn base_query(&self) -> FaceQueryDto {
        let license = if self.r.open_only { OPEN_LICENSES.iter().map(|s| s.to_string()).collect() } else { vec![] };
        FaceQueryDto { license, ..Default::default() }
    }

    fn ix_visible(&self) -> Option<HashSet<IxKey>> {
        self.r.open_only.then(|| self.ids.keys().map(|(h, i)| IxKey { hash: h.clone(), index: *i }).collect())
    }

    /// `FaceSummary` của hợp đồng.
    fn summary(&self, f: &FaceRowDto) -> Value {
        let class = self.classes.get(&f.face_id);
        let mut v = json!({
            "ref": super::out::font_ref(&f.hash_hex, f.face_index),
            "family": f.family,
            "style": f.subfamily,
            "class": class.map(|c| c.class.clone()),
            "weight": f.weight_class,
            "width": f.width_class,
            "italic": f.is_italic,
            "variable": f.is_variable,
            "licenseClass": f.license_class,
            "viStatus": f.vi_status,
            "viMissing": f.vi_missing,
            "active": self.active.contains_key(&(f.hash_hex.clone(), f.face_index)),
            "cloudOnly": f.on_cloud_only,
            "missing": f.missing,
        });
        if let Some(sub) = class.and_then(|c| c.sub.as_ref()) {
            v["subclass"] = json!(sub);
        }
        if class.is_some_and(|c| c.google) {
            v["classSource"] = json!("google");
        }
        // chỉ chiều đạt mức cao; không có thì bỏ trường
        if let Some(p) = analysis::personality_of(&self.r.state, &f.hash_hex, f.face_index) {
            v["personality"] = p.iter().map(|p| json!({ "dim": p.dim.key(), "score": p.score, "confidence": p.confidence, "source": p.source, "beta": p.source != "google" })).collect();
        }
        v
    }

    /// Dòng thư viện của các khoá được thấy (kể cả file đang thiếu).
    fn rows(&self, keys: &[FaceKeyDto]) -> Result<HashMap<(String, u32), FaceRowDto>, ToolError> {
        let mut out = HashMap::new();
        let keys: Vec<FaceKeyDto> = keys.iter().filter(|k| self.visible(k)).cloned().collect();
        for chunk in keys.chunks(MAX_LIMIT as usize) {
            let q = FaceQueryDto { face_keys: Some(chunk.to_vec()), include_missing: true, limit: chunk.len() as u32, ..Default::default() };
            for row in library::query_faces(&self.r.state, &q)?.items {
                out.insert((row.hash_hex.clone(), row.face_index), row);
            }
        }
        Ok(out)
    }

    fn require_sharing(&self) -> Result<(), ToolError> {
        if self.r.share_cases { Ok(()) } else { Err(ToolError::new("ai_cases_disabled")) }
    }

    /// Số font được thấy của một bộ lọc (collection/tag).
    fn count(&self, mut q: FaceQueryDto) -> Result<u64, ToolError> {
        q.limit = 1;
        q.include_missing = true;
        Ok(library::query_faces(&self.r.state, &q)?.total)
    }
}

fn role(name: &str) -> RoleRefDto {
    RoleRefDto { name: name.chars().take(40).collect(), profile: None, size: None }
}

fn page<T: Into<Value>>(total: u64, limit: u32, offset: u32, items: Vec<T>) -> Value {
    json!({ "total": total, "offset": offset, "limit": limit, "items": items.into_iter().map(Into::into).collect::<Vec<Value>>() })
}

fn slice<T>(all: Vec<T>, limit: u32, offset: u32) -> Vec<T> {
    all.into_iter().skip(offset as usize).take(limit as usize).collect()
}

// ---- tool ----

/// Bộ lọc dùng chung của `search_fonts` và `list_facets` (không gồm phân trang/sắp xếp theo trang): trả truy vấn + tập face được giao (nếu có).
fn build_filter(c: &Ctx, a: &Args) -> Result<(FaceQueryDto, Option<HashSet<i64>>), ToolError> {
    let (tag, collection) = (a.parsed::<i64>("tagId")?, a.parsed::<i64>("fontSetId")?);
    if tag.is_some() || collection.is_some() {
        c.require_sharing()?;
    }
    let mut q = Map::new();
    for (arg, field) in [("query", "text"), ("class", "classes"), ("vietnamese", "vi"), ("license", "license"), ("italic", "italic"), ("variable", "variable"), ("sort", "sort")] {
        if let Some(v) = a.get(arg) {
            q.insert(field.into(), v.clone());
        }
    }
    let codes = a.parsed::<Vec<String>>("language")?.unwrap_or_default();
    q.insert("langs".into(), codes.iter().map(|c| json!({ "code": c, "level": "full" })).collect());
    let mut q: FaceQueryDto = serde_json::from_value(Value::Object(q)).map_err(|_| ToolError::invalid())?;
    let (lo, hi) = (a.parsed::<u16>("weightMin")?, a.parsed::<u16>("weightMax")?);
    if lo.is_some() || hi.is_some() {
        q.weight_class = Some([lo.unwrap_or(100).clamp(100, 900), hi.unwrap_or(900).clamp(100, 900)]);
    }
    apply_anatomy(a, &mut q)?;
    apply_type_filters(a, &mut q)?;
    q.favorites_only = a.flag("favorite")?;
    q.tag_ids = tag.into_iter().collect();
    // Smart Set: DB chỉ đọc nên không đồng bộ được thành viên đã lưu → tính từ luật rồi giao vào `within`
    let smart = match collection {
        Some(id) => smart_sets::live_members(&c.r.state, id)?,
        None => None,
    };
    q.collection_id = collection.filter(|_| smart.is_none());
    apply_measures(a, &mut q)?;

    // giấy phép mở (công tắc), đang bật, chưa tải về: giao các tập face_id
    let mut within: Option<HashSet<i64>> = c.r.open_only.then(|| c.ids.values().copied().collect());
    let mut keep = |ids: HashSet<i64>, wanted: bool| {
        let base: HashSet<i64> = within.take().unwrap_or_else(|| c.ids.values().copied().collect());
        within = Some(base.into_iter().filter(|id| ids.contains(id) == wanted).collect());
    };
    if let Some(members) = smart {
        keep(members, true);
    }
    if let Some(wanted) = a.parsed::<bool>("active")? {
        keep(c.active.keys().filter_map(|k| c.ids.get(k).copied()).collect(), wanted);
    }
    if let Some(wanted) = a.parsed::<bool>("cloudOnly")? {
        let ids = c.r.state.with_store(|s| {
            let read = || -> rusqlite::Result<HashSet<i64>> {
                let mut st = s.conn().prepare(
                    "SELECT face_id FROM faces WHERE file_id IN (SELECT file_id FROM file_locations WHERE missing = 0 AND cloud_only = 1)
                       AND file_id NOT IN (SELECT file_id FROM file_locations WHERE missing = 0 AND cloud_only = 0)",
                )?;
                let rows = st.query_map([], |x| x.get(0))?;
                rows.collect()
            };
            Ok(read().map_err(StoreError::from)?)
        })?;
        keep(ids, wanted);
    }
    Ok((q, within))
}

/// Số kiểu của họ: `styleMin`/`styleMax` → khoảng đóng; khoảng ngược → `invalid_arg`.
fn style_range(a: &Args) -> Result<Option<[u32; 2]>, ToolError> {
    let (lo, hi) = (a.parsed::<u32>("styleMin")?, a.parsed::<u32>("styleMax")?);
    if lo.is_none() && hi.is_none() {
        return Ok(None);
    }
    let r = [lo.unwrap_or(1), hi.unwrap_or(u32::MAX)];
    if r[0] > r[1] {
        return Err(ToolError::invalid());
    }
    Ok(Some(r))
}

/// `otFeatures`/`otMode`/`color`/`formats`/`styleMin`/`styleMax`. Thẻ không đúng 4 ký tự chữ-số, định dạng lạ hoặc khoảng ngược → `invalid_arg`.
fn apply_type_filters(a: &Args, q: &mut FaceQueryDto) -> Result<(), ToolError> {
    let tags: Vec<String> = a.parsed("otFeatures")?.unwrap_or_default();
    if tags.len() > MAX_OT_FEATURES || tags.iter().any(|t| t.len() != 4 || !t.bytes().all(|b| b.is_ascii_alphanumeric())) {
        return Err(ToolError::invalid());
    }
    q.ot_features = tags;
    q.ot_mode = match a.parsed::<String>("otMode")?.as_deref() {
        None | Some("all") => crate::dto::langs::LangModeDto::All,
        Some("any") => crate::dto::langs::LangModeDto::Any,
        _ => return Err(ToolError::invalid()),
    };
    q.color = a.parsed::<bool>("color")?;
    let formats: Vec<String> = a.parsed("formats")?.unwrap_or_default();
    if formats.iter().any(|f| !FORMATS.contains(&f.as_str())) {
        return Err(ToolError::invalid());
    }
    q.formats = formats;
    q.style_count = style_range(a)?;
    Ok(())
}

/// Facet bộ lọc nhóm kiểu: thẻ OpenType phổ biến, font màu/không màu, định dạng (mỗi facet bỏ bộ lọc của chính nó).
fn filters_block(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    let (mut q, _) = build_filter(c, a)?;
    if c.r.open_only && q.license.is_empty() {
        q.license = OPEN_LICENSES.iter().map(|s| s.to_string()).collect();
    }
    let f = library::filter_facets(&c.r.state, &q)?;
    let list = |v: &[crate::dto::library::FilterFacetValueDto]| v.iter().map(|x| json!({ "value": x.value, "count": x.count })).collect::<Vec<_>>();
    Ok(json!({ "otFeatures": list(&f.ot_features), "color": { "yes": f.color_yes, "no": f.color_no }, "formats": list(&f.formats) }))
}

/// `anatomy{trait: [code]}` và `anatomyGroup`. Đặc trưng/mã lạ (kể cả đặc trưng chưa ship) → `invalid_arg`; tối đa 6 đặc trưng.
fn apply_anatomy(a: &Args, q: &mut FaceQueryDto) -> Result<(), ToolError> {
    use crate::dto::library::{AnatomyFilterDto, AnatomyGroupDto};
    if let Some(m) = a.parsed::<Map<String, Value>>("anatomy")? {
        if m.len() > ANATOMY_MAX_TRAITS {
            return Err(ToolError::invalid());
        }
        for (id, codes) in m {
            let (_, valid) = fontatlas_core::anatomy2::SHIPPED.iter().find(|(t, _)| *t == id).ok_or_else(ToolError::invalid)?;
            let codes: Vec<String> = serde_json::from_value(codes).map_err(|_| ToolError::invalid())?;
            let known = |c: &String| valid.contains(&c.as_str()) || c == fontatlas_core::anatomy2::NOT_APPLICABLE;
            if codes.is_empty() || codes.len() > 8 || !codes.iter().all(known) {
                return Err(ToolError::invalid());
            }
            q.anatomy.push(AnatomyFilterDto { trait_id: id, codes });
        }
    }
    q.anatomy_group = match a.parsed::<String>("anatomyGroup")?.as_deref() {
        None | Some("face") => AnatomyGroupDto::Face,
        Some("family") => AnatomyGroupDto::Family,
        _ => return Err(ToolError::invalid()),
    };
    Ok(())
}

/// Facet giải phẫu (chỉ khi được hỏi đích danh): mỗi đặc trưng đã ship, giá trị kèm số đếm và cờ beta.
fn anatomy_block(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    let (mut q, _) = build_filter(c, a)?;
    if c.r.open_only && q.license.is_empty() {
        q.license = OPEN_LICENSES.iter().map(|s| s.to_string()).collect();
    }
    let facets = analysis::anatomy_facets(&c.r.state, &q)?;
    let out: Vec<Value> = facets
        .iter()
        .filter_map(|f| {
            let (_, label, gloss) = ANATOMY_TEXT.iter().find(|(id, _, _)| *id == f.trait_id)?;
            let values: Vec<Value> = f.values.iter().map(|v| json!({ "code": v.code, "count": v.count, "beta": v.beta })).collect();
            Some(json!({ "id": f.trait_id, "label": label, "gloss": gloss, "values": values, "unknown": f.unknown }))
        })
        .collect();
    Ok(Value::Array(out))
}

/// `measures[{axis, min?, max?, unit?}]` → khoảng đo thô (`raw`) hoặc bộ lọc phân vị (`percentile`). Trục lạ/khoảng ngược → `invalid_arg`.
fn apply_measures(a: &Args, q: &mut FaceQueryDto) -> Result<(), ToolError> {
    let list = a.parsed::<Vec<Map<String, Value>>>("measures")?.unwrap_or_default();
    if list.len() > MAX_MEASURES {
        return Err(ToolError::invalid());
    }
    for m in list {
        let m = Args(&m);
        let name: String = m.need("axis")?;
        let key = MEASURE_ALIASES.iter().find(|(alias, _)| *alias == name).map_or(name.as_str(), |(_, k)| *k);
        if !fontatlas_index::AxisId::ALL.iter().any(|x| x.key() == key) {
            return Err(ToolError::invalid());
        }
        let (min, max) = (m.parsed::<f32>("min")?, m.parsed::<f32>("max")?);
        let range = [min.unwrap_or(-1.0e9), max.unwrap_or(1.0e9)];
        if min.is_none() && max.is_none() || !range.iter().all(|x| x.is_finite()) || range[0] > range[1] {
            return Err(ToolError::invalid());
        }
        let unit = m.parsed::<String>("unit")?.unwrap_or_else(|| "raw".into());
        if unit == "percentile" && !range.iter().enumerate().all(|(i, x)| (0.0..=1.0).contains(x) || (min.is_none() && i == 0) || (max.is_none() && i == 1)) {
            return Err(ToolError::invalid());
        }
        match unit.as_str() {
            "raw" => q.raw_axis_ranges.push(crate::dto::library::RawAxisRangeDto { axis: key.into(), range }),
            "percentile" => q.axis_filters.push(crate::dto::library::AxisFilterDto { axis: key.into(), range: Some(range), equals: None, strength: crate::dto::library::StrengthDto::Required, weight: 1.0 }),
            _ => return Err(ToolError::invalid()),
        }
    }
    Ok(())
}

/// `fields[]` hợp lệ (đã khử trùng, giữ thứ tự) hoặc `None` nếu không chọn.
fn wanted_fields(a: &Args) -> Result<Option<Vec<String>>, ToolError> {
    let Some(f) = a.parsed::<Vec<String>>("fields")? else { return Ok(None) };
    let mut out: Vec<String> = Vec::new();
    for x in f {
        if !DETAIL_FIELDS.contains(&x.as_str()) {
            return Err(ToolError::invalid());
        }
        if !out.contains(&x) {
            out.push(x);
        }
    }
    Ok((!out.is_empty()).then_some(out))
}

fn search_fonts(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    let (mut limit, offset) = a.page()?;
    let fields = wanted_fields(a)?;
    if fields.is_some() {
        limit = limit.min(MAX_LIMIT_WITH_FIELDS);
    }
    let (mut q, within) = build_filter(c, a)?;
    q.limit = limit;
    q.offset = offset;
    let result = library::query_faces_within(&c.r.state, &q, within.as_ref())?;
    let mut items = Vec::with_capacity(result.items.len());
    for f in &result.items {
        let mut v = c.summary(f);
        if let Some(fields) = &fields {
            let key = FaceKeyDto { hash_hex: f.hash_hex.clone(), face_index: f.face_index };
            if let (Some(o), Value::Object(extra)) = (v.as_object_mut(), detail_extras(c, &key, Some(fields), Some(f))?) {
                o.extend(extra);
            }
        }
        items.push(v);
    }
    Ok(page(result.total, limit, offset, items))
}

fn counts<'a>(items: impl Iterator<Item = (&'a str, u64)>) -> Vec<Value> {
    items.map(|(id, count)| json!({ "id": id, "count": count })).collect()
}

fn list_facets(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    let group: Vec<String> = a.parsed("groupBy")?.unwrap_or_default();
    let mut dims: Vec<&str> = Vec::new();
    for g in &group {
        let d = FACET_DIMS.iter().find(|x| **x == g.as_str()).ok_or_else(ToolError::invalid)?;
        if dims.contains(d) {
            return Err(ToolError::invalid());
        }
        dims.push(d);
    }
    if dims.len() > 3 {
        return Err(ToolError::invalid());
    }
    let filtered = ["class", "weightMin", "weightMax", "language", "vietnamese", "license", "italic", "variable", "measures", "anatomy", "otFeatures", "otMode", "color", "formats", "styleMin", "styleMax"]
        .iter()
        .any(|k| a.get(k).is_some());
    let (want_anatomy, want_filters) = match a.parsed::<String>("facet")?.as_deref() {
        None => (false, false),
        Some("anatomy") => (true, false),
        Some("filters") => (false, true),
        _ => return Err(ToolError::invalid()),
    };
    if !dims.is_empty() || filtered {
        let mut out = facet_cells(c, a, &dims)?;
        if want_anatomy {
            out["anatomy"] = anatomy_block(c, a)?;
        }
        if want_filters {
            out["filters"] = filters_block(c, a)?;
        }
        return Ok(out);
    }
    let q = c.base_query();
    let classes = analysis::class_facets(&c.r.state, &q)?;
    let languages = langs::language_list(&c.r.state, &q)?;
    let mut licenses = Vec::new();
    for l in ["ofl", "apache", "other", "unknown"] {
        if c.r.open_only && !OPEN_LICENSES.contains(&l) {
            continue;
        }
        let n = library::query_faces(&c.r.state, &FaceQueryDto { license: vec![l.into()], limit: 1, ..Default::default() })?.total;
        if n > 0 {
            licenses.push((l, n));
        }
    }
    let languages: Vec<Value> = languages
        .items
        .iter()
        .filter_map(|x| serde_json::to_value(x).ok())
        .filter(|x| x["count"].as_u64().is_some_and(|n| n > 0))
        .collect();
    let mut out = json!({
        "classes": counts(classes.iter().map(|x| (x.class.as_str(), u64::from(x.count)))),
        "languages": languages,
        "licenses": counts(licenses.iter().map(|x| (x.0, x.1))),
    });
    if c.r.share_cases {
        let first = library::list_tags(&c.r.state)?.into_iter().take(MAX_FACET_TAGS).map(|x| (x.id, x.name)).collect();
        out["tags"] = Value::Array(named_counts(c, first, true)?);
    }
    if want_anatomy {
        out["anatomy"] = anatomy_block(c, a)?;
    }
    if want_filters {
        out["filters"] = filters_block(c, a)?;
    }
    Ok(out)
}

/// Đếm chéo trên tập face khớp bộ lọc: một ô cho mỗi tổ hợp giá trị của các chiều `dims` (face có nhiều ngôn ngữ đủ thì tính vào từng ngôn ngữ).
fn facet_cells(c: &Ctx, a: &Args, dims: &[&str]) -> Result<Value, ToolError> {
    let (mut q, within) = build_filter(c, a)?;
    // các chiều dùng cách đọc riêng: `class` là phân loại hiệu lực của từng face; giữ bộ lọc class của người gọi như đã xây
    q.limit = 1000;
    let mut rows: Vec<FaceRowDto> = Vec::new();
    let mut page = library::query_faces_within(&c.r.state, &q, within.as_ref())?;
    let total = page.total;
    loop {
        let n = page.items.len();
        rows.extend(page.items);
        if n == 0 || rows.len() as u64 >= total {
            break;
        }
        q.offset = q.offset.saturating_add(n as u32);
        page = library::query_faces_within(&c.r.state, &q, within.as_ref())?;
    }
    let only_langs: Vec<String> = a.parsed("language")?.unwrap_or_default();
    let matching: HashSet<(String, u32)> = rows.iter().map(|r| (r.hash_hex.clone(), r.face_index)).collect();
    let langs_by_face: HashMap<(String, u32), Vec<String>> = if dims.contains(&"language") {
        // đã lọc ngôn ngữ: chỉ đọc đúng các ngôn ngữ đó (không kéo cả bảng); chỉ giữ dòng của face khớp bộ lọc
        let in_clause = if only_langs.is_empty() { String::new() } else { format!(" AND lang IN ({})", vec!["?"; only_langs.len()].join(",")) };
        let all: Vec<(Vec<u8>, u32, String)> = c.r.state.with_store(|s| {
            let read = || -> rusqlite::Result<Vec<(Vec<u8>, u32, String)>> {
                let mut st = s.conn().prepare(&format!("SELECT hash, face_index, lang FROM face_langs WHERE level = 'full'{in_clause} ORDER BY lang"))?;
                let rows = st.query_map(rusqlite::params_from_iter(only_langs.iter()), |x| Ok((x.get(0)?, x.get(1)?, x.get(2)?)))?;
                rows.collect()
            };
            Ok(read().map_err(StoreError::from)?)
        })?;
        let mut m: HashMap<(String, u32), Vec<String>> = HashMap::new();
        for (h, i, l) in all {
            if let Ok(hash) = <[u8; 32]>::try_from(h) {
                let key = (blake3::Hash::from(hash).to_hex().to_string(), i);
                if matching.contains(&key) {
                    m.entry(key).or_default().push(l);
                }
            }
        }
        m
    } else {
        HashMap::new()
    };
    // đã lọc theo ngôn ngữ thì chiều ngôn ngữ chỉ liệt kê các ngôn ngữ được lọc (không dội cả trăm ngôn ngữ phụ)
    let mut cells: std::collections::BTreeMap<Vec<String>, u64> = std::collections::BTreeMap::new();
    for r in &rows {
        // mỗi chiều cho danh sách giá trị của face này; tích Descartes
        let mut combos: Vec<Vec<String>> = vec![vec![]];
        for d in dims {
            let vals: Vec<String> = match *d {
                "class" => vec![c.classes.get(&r.face_id).map_or_else(|| "unclassified".to_string(), |x| x.class.clone())],
                "license" => vec![r.license_class.clone()],
                "viStatus" => vec![r.vi_status.clone()],
                _ => {
                    let mut v = langs_by_face.get(&(r.hash_hex.clone(), r.face_index)).cloned().unwrap_or_default();
                    if !only_langs.is_empty() {
                        v.retain(|l| only_langs.contains(l));
                    }
                    if v.is_empty() { vec!["none".to_string()] } else { v }
                }
            };
            combos = combos.into_iter().flat_map(|base| vals.iter().map(move |v| base.iter().cloned().chain(std::iter::once(v.clone())).collect())).collect();
        }
        for k in combos {
            *cells.entry(k).or_insert(0) += 1;
        }
    }
    let mut list: Vec<(Vec<String>, u64)> = cells.into_iter().collect();
    list.sort_by(|x, y| y.1.cmp(&x.1).then_with(|| x.0.cmp(&y.0)));
    let truncated = list.len() > MAX_FACET_CELLS;
    list.truncate(MAX_FACET_CELLS);
    let cells: Vec<Value> = list
        .into_iter()
        .map(|(k, n)| {
            let keys: Map<String, Value> = dims.iter().zip(k).map(|(d, v)| (d.to_string(), Value::String(v))).collect();
            json!({ "keys": keys, "count": n })
        })
        .collect();
    Ok(json!({ "groupBy": dims, "total": total, "cells": cells, "truncated": truncated }))
}

/// Giá trị các đặc trưng giải phẫu đã ship của một font: `{trait: {code, beta, quality}}`; đặc trưng chưa đo/thất bại/mã ngoài bảng thì bỏ.
fn anatomy_of(c: &Ctx, key: &FaceKeyDto) -> Result<Value, ToolError> {
    // cùng nguồn với lệnh Tauri `get_face_traits`
    let t = match crate::services::anatomy::face_traits(&c.r.state, key) {
        Ok(t) => t,
        Err(e) if e.code == "invalid_arg" => return Ok(Value::Null),
        Err(e) => return Err(e.into()),
    };
    let mut out = Map::new();
    for x in t.traits.iter().filter(|x| x.quality != "failed") {
        let Some(code) = x.code.as_deref() else { continue };
        out.insert(x.id.clone(), json!({ "code": code, "beta": x.is_beta, "quality": x.quality }));
    }
    Ok(if out.is_empty() { Value::Null } else { Value::Object(out) })
}

/// Các cột chi tiết ngoài `FaceSummary`; `only` = chỉ giữ các khoá này (tên trong `DETAIL_FIELDS`).
fn detail_extras(c: &Ctx, key: &FaceKeyDto, only: Option<&[String]>, row: Option<&FaceRowDto>) -> Result<Value, ToolError> {
    let d = analysis::get_face_light(&c.r.state, key, LangDto::En, row.cloned())?;
    let m = &d.metadata;
    let want = |f: &str| only.is_none_or(|o| o.iter().any(|x| x == f));
    let languages: Vec<(String, String)> = if want("languages") {
        c.r.state.with_store(|s| {
            let read = || -> rusqlite::Result<Vec<(String, String)>> {
                let hash = blake3::Hash::from_hex(&key.hash_hex).map(|h| h.as_bytes().to_vec()).unwrap_or_default();
                let mut st = s.conn().prepare("SELECT lang, level FROM face_langs WHERE hash = ?1 AND face_index = ?2 ORDER BY lang")?;
                let rows = st.query_map(rusqlite::params![hash, key.face_index], |x| Ok((x.get(0)?, x.get(1)?)))?;
                rows.collect()
            };
            Ok(read().map_err(StoreError::from)?)
        })?
    } else {
        Vec::new()
    };
    // gọn: hai mảng mã thay vì một object cho mỗi ngôn ngữ
    let codes = |level: &str| languages.iter().filter(|x| x.1 == level).map(|x| x.0.as_str()).collect::<Vec<_>>();
    let copies: Vec<String> = if want("otherCopies") {
        c.dup_groups()?
            .iter()
            .filter(|g| g.faces.iter().any(|f| f.row.hash_hex == key.hash_hex && f.row.face_index == key.face_index))
            .flat_map(|g| g.faces.iter())
            .map(|f| FaceKeyDto { hash_hex: f.row.hash_hex.clone(), face_index: f.row.face_index })
            .filter(|k| k != key && c.visible(k))
            .map(|k| ref_of(&k))
            .collect()
    } else {
        Vec::new()
    };
    let anatomy = if want("anatomy") { anatomy_of(c, key)? } else { Value::Null };
    // font màu (COLR/SVG/sbix/CBDT): chỉ khi được hỏi; `false` cũng trả để phân biệt với "chưa biết"
    let color = if want("color") {
        c.ids.get(&(key.hash_hex.clone(), key.face_index)).and_then(|id| {
            c.r.state
                .with_store(|s| Ok(s.conn().query_row("SELECT has_color FROM faces WHERE face_id = ?1", [id], |x| x.get::<_, i64>(0)).map_err(StoreError::from)?))
                .ok()
                .map(|v| v != 0)
        })
    } else {
        None
    };
    let mut extra = json!({
        "anatomy": anatomy,
        "color": color,
        "designer": m.designer,
        "foundry": m.manufacturer,
        "version": m.version,
        "licenseText": m.license,
        "licenseUrl": m.license_url,
        "embedding": d.extras.embedding,
        "glyphCount": d.file.num_glyphs,
        "languages": { "full": codes("full"), "near": codes("near") },
        "axes": d.axes.iter().map(|x| json!({ "id": x.key, "value": x.value, "percentile": x.percentile, "estimated": x.quality == "estimated" })).collect::<Vec<_>>(),
        "variationAxes": m.variable_axes,
        "openType": d.extras.ot_groups.iter().map(|g| json!({ "group": g.group, "features": g.tags })).collect::<Vec<_>>(),
        "vietnamese": { "status": d.vietnamese.status, "missingCount": d.vietnamese.missing.len(), "missing": d.vietnamese.missing.iter().take(MAX_VI_MISSING).collect::<Vec<_>>() },
        "otherCopies": copies,
    });
    if let (Some(only), Value::Object(o)) = (only, &mut extra) {
        o.retain(|k, _| only.iter().any(|f| f == k));
    }
    drop_nulls(&mut extra);
    Ok(extra)
}

fn font_detail(c: &Ctx, key: &FaceKeyDto, only: Option<&[String]>, row: Option<&FaceRowDto>) -> Result<Value, ToolError> {
    let d = analysis::get_face_light(&c.r.state, key, LangDto::En, row.cloned())?;
    let mut out = c.summary(&d.row);
    if let (Some(o), Value::Object(e)) = (out.as_object_mut(), detail_extras(c, key, only, row)?) {
        o.extend(e);
    }
    // trường tuỳ chọn không có giá trị thì bỏ hẳn (get_font là phản hồi lớn nhất)
    drop_nulls(&mut out);
    Ok(out)
}

fn get_font(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    let key = c.font(a.parsed("ref")?)?;
    font_detail(c, &key, None, None)
}

/// Lô ≤ 50 ref: ref đúng dạng nhưng không thấy → `notFound`; sai dạng → `invalid_arg`.
fn get_fonts(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    let refs: Vec<String> = a.need("refs")?;
    if refs.is_empty() || refs.len() > MAX_BATCH_REFS {
        return Err(ToolError::invalid());
    }
    let fields = wanted_fields(a)?;
    let mut seen: HashSet<String> = HashSet::new();
    // một truy vấn cho cả lô (thay vì mỗi ref một lần): các hàng dùng chung cho chi tiết từng font
    let batch_keys: Vec<FaceKeyDto> = refs.iter().filter_map(|r| parse_ref(r)).collect();
    let rows = c.rows(&batch_keys)?;
    let (mut items, mut not_found, mut deferred) = (Vec::new(), Vec::new(), Vec::<String>::new());
    let mut used = 0usize;
    for r in refs {
        let key = parse_ref(&r).ok_or_else(ToolError::unknown_ref)?;
        if !seen.insert(r.clone()) {
            continue;
        }
        if !c.visible(&key) {
            not_found.push(r);
            continue;
        }
        if used >= BATCH_BYTE_BUDGET {
            deferred.push(r);
            continue;
        }
        let v = font_detail(c, &key, fields.as_deref(), rows.get(&(key.hash_hex.clone(), key.face_index)))?;
        used += v.to_string().len();
        items.push(v);
    }
    Ok(json!({ "items": items, "notFound": not_found, "deferred": deferred }))
}

fn list_sources(c: &Ctx) -> Result<Value, ToolError> {
    c.require_sharing()?;
    let items: Vec<Value> = sources::list_sources(&c.r.state)?
        .into_iter()
        .filter_map(|s| {
            let kind = match s.kind.as_str() {
                "library" => "library",
                "directory" | "loose" => "local",
                "google_fonts" | "adobe_fonts" => "online",
                _ => return None,
            };
            let status = if s.scanning { "scanning" } else if s.available { "ready" } else { "unavailable" };
            // tên kiểu đường dẫn (nguồn không có tên thư mục, vd "/"): không để lộ, thay bằng nhãn trung tính
            let name = if s.name.contains(['/', '\\']) || s.name.starts_with('~') { "Folder".to_string() } else { s.name };
            Some(json!({ "id": s.id, "kind": kind, "name": name, "faceCount": s.face_count, "status": status }))
        })
        .collect();
    Ok(json!({ "items": items }))
}

fn resolve_term(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    let term: String = a.need("term")?;
    let d = describe::describe(&c.r.state, &term);
    let matched: Vec<Value> = d.matched.iter().map(|m| json!({ "id": m.id, "text": m.text, "group": m.group })).collect();
    let filters: Vec<Value> = d
        .filters
        .iter()
        .map(|f| json!({ "axis": f.axis, "range": f.range, "equals": f.equals, "strength": match f.strength { crate::dto::library::StrengthDto::Required => "required", crate::dto::library::StrengthDto::Preferred => "preferred" } }))
        .collect();
    let unknown: Vec<String> = d.unknown_words.iter().take(20).map(|w| super::out::clean(w).chars().take(40).collect()).collect();
    let mut out = json!({ "matched": matched, "filters": filters, "hard": d.hard, "unknownWords": unknown });
    drop_nulls(&mut out);
    Ok(out)
}

fn drop_nulls(v: &mut Value) {
    match v {
        Value::Object(o) => {
            o.retain(|_, x| !x.is_null());
            o.values_mut().for_each(drop_nulls);
        }
        Value::Array(a) => a.iter_mut().for_each(drop_nulls),
        _ => {}
    }
}

fn find_similar(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    let key = c.font(a.parsed("ref")?)?;
    let (limit, _) = a.page()?;
    let same_family = a.flag("sameFamily")?;
    let mode = match a.parsed::<String>("mode")?.as_deref() {
        None | Some("overall") => SimilarModeDto::Overall,
        Some("structure") => SimilarModeDto::Structure,
        Some("details") => SimilarModeDto::Details,
        _ => return Err(ToolError::invalid()),
    };
    let b = analysis::bundle(&c.r.state)?;
    let ix = IxKey { hash: key.hash_hex.clone(), index: key.face_index };
    let family = b.index.profile(&ix).map(|p| p.family.clone());
    if mode != SimilarModeDto::Overall {
        // beta: xếp theo tầng, mỗi family một đại diện; font thiếu số đo dáng rơi về overall (kết quả ghi mode đã dùng)
        let q = FaceQueryDto { limit: limit.saturating_add(1).min(100), ..Default::default() };
        let opts = SimilarOptsDto { mode: Some(mode), ..Default::default() };
        let keep = |k: &IxKey| c.ids.contains_key(&(k.hash.clone(), k.index));
        let found = analysis::similar_families_where(&c.r.state, &key, &opts, &q, &keep)?;
        let used = found.mode.unwrap_or(SimilarModeDto::Overall);
        let items: Vec<Value> = found
            .items
            .iter()
            .filter(|g| same_family || Some(&g.family) != family.as_ref())
            .take(limit as usize)
            .map(|g| json!({ "face": c.summary(&g.representative.row), "similarOn": g.representative.same, "differsOn": g.representative.differ, "familyStyles": g.count }))
            .collect();
        let method = if b.model_version.is_some() && b.index.has_image(&ix) { "embedding+axes" } else { "axes_only" };
        let mode_name = serde_json::to_value(used).unwrap_or(Value::Null);
        return Ok(json!({ "method": method, "mode": mode_name, "beta": used != SimilarModeDto::Overall, "items": items }));
    }
    let hits = analysis::similar_where(&c.r.state, &key, &SimilarOptsDto { k: limit, ..Default::default() }, &|k| {
        c.ids.contains_key(&(k.hash.clone(), k.index)) && (same_family || b.index.profile(k).map(|p| &p.family) != family.as_ref())
    })?;
    let method = if b.model_version.is_some() && b.index.has_image(&ix) { "embedding+axes" } else { "axes_only" };
    let items: Vec<Value> = hits.iter().map(|h| json!({ "face": c.summary(&h.row), "similarOn": h.same, "differsOn": h.differ })).collect();
    Ok(json!({ "method": method, "mode": "overall", "items": items }))
}

fn suggest_partners(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    let anchor = c.font(a.parsed("ref")?)?;
    let (limit, offset) = a.page()?;
    let req = SuggestPartnersReqDto {
        anchor_role: role("heading"),
        target_role: role(&a.parsed::<String>("role")?.unwrap_or_else(|| "body".into())),
        styles: a.parsed("styles")?.unwrap_or_default(),
        project_vi: a.flag("vietnameseOnly")?,
        limit,
        offset,
        filter: c.r.open_only.then(|| c.base_query()),
        languages: a.parsed("languages")?,
        contrast_axes: a.parsed("contrastAxes")?,
    };
    let found = suggest_pair::suggest_partners(&c.r.state, &anchor, &req)?;
    let items: Vec<Value> = found
        .items
        .iter()
        // mức và lý do là của CẢ đối tác, không tách theo style
        .map(|p| json!({ "face": c.summary(&p.row), "gate": p.gate, "roleFit": p.role_fit, "styles": p.styles, "styleFit": p.style_fit, "reasons": p.reasons, "warnings": p.warnings, "basis": p.basis }))
        .collect();
    let mut out = page(found.total, limit, offset, items);
    if !found.unavailable.is_empty() {
        out["unavailableStyles"] = json!(found.unavailable);
    }
    out["applied"] = json!(found.applied);
    Ok(out)
}

fn role_fit(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    let key = c.font(a.parsed("ref")?)?;
    let name: String = a.need("role")?;
    let x = suggest::role_fit(&c.r.state, &key, &role(&name), false)?;
    Ok(json!({ "fit": x.fit, "reasons": x.reasons }))
}

fn suggest_combos(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    let base = SuggestCombosReqDto::default();
    let mut locked = Vec::new();
    for l in a.parsed::<Vec<Map<String, Value>>>("locked")?.unwrap_or_default() {
        let l = Args(&l);
        locked.push(LockedSlotDto { role: role(&l.need::<String>("role")?), face: c.font(l.parsed("ref")?)? });
    }
    let roles: Vec<String> = a.parsed("roles")?.unwrap_or_default();
    if roles.len() > 6 {
        return Err(ToolError::invalid());
    }
    let req = SuggestCombosReqDto {
        roles: if roles.is_empty() { base.roles.clone() } else { roles.iter().map(|n| role(n)).collect() },
        locked,
        k: a.parsed::<u32>("k")?.unwrap_or(base.k).clamp(3, 5),
        seed: a.parsed("seed")?.unwrap_or(0),
        styles: a.parsed("styles")?.unwrap_or_default(),
        project_vi: a.flag("vietnameseOnly")?,
        languages: a.parsed("languages")?,
        contrast_axes: a.parsed("contrastAxes")?,
        ..base
    };
    let visible = c.ix_visible();
    let combos: Vec<Value> = suggest_pair::suggest_combos_within(&c.r.state, &req, visible.as_ref())?
        .iter()
        .map(|x| {
            let slots: Vec<Value> = x.slots.iter().map(|s| json!({ "role": s.role.name, "face": c.summary(&s.row), "fit": s.fit, "reasons": s.reasons, "basis": s.basis })).collect();
            json!({ "slots": slots, "style": x.style, "reasons": x.reasons, "warnings": x.warnings, "viMissing": x.vi_missing })
        })
        .collect();
    Ok(json!({ "combos": combos }))
}

fn compare_fonts(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    let refs: Vec<String> = a.need("refs")?;
    if !(2..=6).contains(&refs.len()) {
        return Err(ToolError::invalid());
    }
    let keys = refs.into_iter().map(|s| c.font(Some(s))).collect::<Result<Vec<_>, _>>()?;
    let result = compare::compare_faces(&c.r.state, &keys, &CompareOptsDto { lang: LangDto::En })?;
    let items: Vec<Value> = result.faces.iter().map(|f| json!({ "face": c.summary(&f.row), "axes": f.axes })).collect();
    Ok(json!({ "items": items }))
}

fn list_active_fonts(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    let (limit, offset) = a.page()?;
    let mut all: Vec<(FaceKeyDto, &str)> = c.active.iter().map(|((h, i), scope)| (FaceKeyDto { hash_hex: h.clone(), face_index: *i }, *scope)).collect();
    all.sort_by(|x, y| (&x.0.hash_hex, x.0.face_index).cmp(&(&y.0.hash_hex, y.0.face_index)));
    let total = all.len() as u64;
    let shown = slice(all, limit, offset);
    let rows = c.rows(&shown.iter().map(|x| x.0.clone()).collect::<Vec<_>>())?;
    let items: Vec<Value> = shown.iter().filter_map(|(k, scope)| Some(json!({ "face": c.summary(rows.get(&(k.hash_hex.clone(), k.face_index))?), "scope": scope }))).collect();
    Ok(page(total, limit, offset, items))
}

fn get_library_health(c: &Ctx) -> Result<Value, ToolError> {
    let duplicate_groups = duplicates::duplicate_groups(&c.r.state, &c.base_query())?.len();
    let bundle = analysis::bundle(&c.r.state)?;
    let ref_of_id = |id: i64| {
        let k = bundle.by_face_id.get(&id)?;
        c.ids.contains_key(&(k.hash.clone(), k.index)).then(|| super::out::font_ref(&k.hash, k.index))
    };
    let clashes: Vec<Value> = library::name_clashes(&c.r.state)?
        .into_iter()
        .filter_map(|x| {
            let refs: Vec<String> = std::iter::once(x.vf_face_id).chain(x.static_face_ids).filter_map(ref_of_id).collect();
            (refs.len() >= 2).then(|| json!({ "postscriptName": x.ps_names.first(), "refs": refs }))
        })
        .take(MAX_LIMIT as usize)
        .collect();
    // file lỗi chưa đọc được giấy phép: ở chế độ chỉ-giấy-phép-mở không đếm
    let problems = if c.r.open_only { 0 } else { library::list_problems(&c.r.state)?.len() };
    let missing: Vec<i64> = c.r.state.with_store(|s| {
        let read = || -> rusqlite::Result<Vec<i64>> {
            let mut st = s.conn().prepare("SELECT face_id FROM faces WHERE file_id NOT IN (SELECT file_id FROM file_locations WHERE missing = 0)")?;
            let rows = st.query_map([], |x| x.get(0))?;
            rows.collect()
        };
        Ok(read().map_err(StoreError::from)?)
    })?;
    let seen: HashSet<i64> = c.ids.values().copied().collect();
    Ok(json!({
        "duplicateGroups": duplicate_groups,
        "missingFiles": missing.iter().filter(|id| seen.contains(id)).count(),
        "nameClashes": clashes,
        "problems": problems,
    }))
}

/// `{id, name, count}` của tag (`tags`) hoặc collection; `count` chỉ tính font được thấy.
fn named_counts(c: &Ctx, items: Vec<(i64, String)>, tags: bool) -> Result<Vec<Value>, ToolError> {
    items
        .into_iter()
        .map(|(id, name)| {
            let q = c.base_query();
            let count = if tags {
                c.count(FaceQueryDto { tag_ids: vec![id], ..q })?
            } else if let Some(members) = smart_sets::live_members(&c.r.state, id)? {
                library::query_faces_within(&c.r.state, &FaceQueryDto { limit: 1, include_missing: true, ..q }, Some(&members))?.total
            } else {
                c.count(FaceQueryDto { collection_id: Some(id), ..q })?
            };
            Ok(json!({ "id": id, "name": name, "count": count }))
        })
        .collect()
}

fn paged_names(c: &Ctx, a: &Args, all: Vec<(i64, String)>, tags: bool) -> Result<Value, ToolError> {
    let (limit, offset) = a.page()?;
    let total = all.len() as u64;
    Ok(page(total, limit, offset, named_counts(c, slice(all, limit, offset), tags)?))
}

fn list_collections(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    c.require_sharing()?;
    let list = library::list_collections(&c.r.state)?;
    let smart: std::collections::HashSet<i64> = list.iter().filter(|x| x.smart).map(|x| x.id).collect();
    let all = list.into_iter().map(|x| (x.id, x.name)).collect();
    let mut out = paged_names(c, a, all, false)?;
    // Smart Set: thành viên theo luật (không thêm/bỏ tay)
    if let Some(items) = out.get_mut("items").and_then(Value::as_array_mut) {
        for it in items {
            let on = it.get("id").and_then(Value::as_i64).is_some_and(|id| smart.contains(&id));
            it["smart"] = json!(on);
        }
    }
    Ok(out)
}

fn list_tags(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    c.require_sharing()?;
    let tags = library::list_tags(&c.r.state)?;
    let google: std::collections::HashSet<i64> = tags.iter().filter(|t| t.source == "google").map(|t| t.id).collect();
    let mut out = paged_names(c, a, tags.into_iter().map(|x| (x.id, x.name)).collect(), true)?;
    for item in out["items"].as_array_mut().into_iter().flatten() {
        if item["id"].as_i64().is_some_and(|id| google.contains(&id)) {
            item["source"] = json!("google");
        }
    }
    Ok(out)
}

fn list_cases(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    c.require_sharing()?;
    let (limit, offset) = a.page()?;
    let all = cases::list_cases(&c.r.state, false)?;
    let total = all.len() as u64;
    let mut items = Vec::new();
    for x in slice(all, limit, offset) {
        let count = if c.r.open_only { cases::get_case(&c.r.state, x.id)?.faces.iter().filter(|f| c.visible(&f.key)).count() } else { x.face_count as usize };
        items.push(json!({ "id": x.id, "name": x.name, "faceCount": count }));
    }
    Ok(page(total, limit, offset, items))
}

fn get_pairing(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    c.require_sharing()?;
    let id: i64 = a.need("pairingId")?;
    let case = cases::get_case(&c.r.state, id)?;
    if case.deleted_at.is_some() {
        return Err(ToolError::new("not_found"));
    }
    let mut keys: Vec<FaceKeyDto> = case.faces.iter().map(|f| f.key.clone()).collect();
    keys.extend(case.combos.iter().flat_map(|x| x.slots.iter().map(|s| s.key.clone())));
    let rows = c.rows(&keys)?;
    let face = |k: &FaceKeyDto| rows.get(&(k.hash_hex.clone(), k.face_index)).map(|r| c.summary(r));
    let face_total = case.faces.iter().filter(|f| c.visible(&f.key)).count();
    let faces: Vec<Value> = case.faces.iter().filter_map(|f| face(&f.key)).take(MAX_CASE_FACES).map(|f| json!({ "face": f })).collect();
    // ghi chú (combo, slot) và brief là văn bản tự do: không trả
    let combos: Vec<Value> = case
        .combos
        .iter()
        .map(|x| {
            let slots: Vec<Value> = x
                .slots
                .iter()
                .map(|s| {
                    let mut v = json!({ "role": s.role });
                    if let Some(f) = face(&s.key) {
                        v["face"] = f;
                    }
                    v
                })
                .collect();
            json!({ "name": x.name, "slots": slots })
        })
        .collect();
    Ok(json!({ "id": case.id, "name": case.name, "faceTotal": face_total, "faces": faces, "combos": combos }))
}

// ---- thẻ family (query_families dùng chung với app) ----

fn card_id_of(k: &crate::dto::family_cards::FamilyKeyDto) -> String {
    let v = serde_json::to_value(k).unwrap_or_default();
    format!("{}:{}", v["source"].as_str().unwrap_or(""), fontatlas_gfonts::index::norm(&k.family))
}

/// Thẻ cho AI: danh sách trắng; không `local_copy`, không đường dẫn; tag chỉ khi công tắc chia sẻ bật; ref chỉ cho style có trong phần thư viện được thấy.
fn family_json(c: &Ctx, card: &crate::dto::family_cards::FamilyCardDto) -> Value {
    let styles: Vec<Value> = card
        .styles
        .iter()
        .map(|s| {
            let mut v = json!({ "name": s.name, "weight": s.weight, "italic": s.italic, "availability": s.availability });
            if let Some(k) = s.face.as_ref().filter(|k| c.visible(k)) {
                v["ref"] = json!(super::out::ref_of(k));
            }
            v
        })
        .collect();
    let mut v = json!({
        "id": card_id_of(&card.key),
        "source": serde_json::to_value(card.key.source).unwrap_or_default(),
        "family": card.family,
        "availability": card.availability,
        "measured": card.measured,
        "category": card.category,
        "class": card.class,
        "designers": card.designers,
        "license": card.license,
        "licenseReview": card.license_review,
        "axes": card.axes.iter().map(|a| json!({ "tag": a.tag, "min": a.min, "max": a.max })).collect::<Vec<_>>(),
        "subsets": card.subsets,
        "vietnamese": card.vi,
        "viMissing": card.vi_missing,
        "styleCount": card.style_count,
        "styles": styles,
        "favorite": card.is_favorite,
        "updateAvailable": card.update_available,
        "dateAdded": card.date_added,
    });
    if c.r.share_cases {
        v["tagIds"] = json!(card.tag_ids);
    }
    v
}

fn search_families(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    super::adobe::with_apps_only(c.r, a.0, |rest| search_cards(c, &Args(rest)))
}

fn search_cards(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    use crate::dto::family_cards::{FamilyQueryDto, FamilySortDto};
    let (limit, offset) = a.page()?;
    let sort = match a.parsed::<String>("sort")?.as_deref() {
        None | Some("name") => FamilySortDto::Name,
        Some("added") => FamilySortDto::DateAdded,
        Some("styleCount") => FamilySortDto::StyleCount,
        _ => return Err(ToolError::invalid()),
    };
    let mut license: Vec<String> = a.parsed("license")?.unwrap_or_default();
    if c.r.open_only {
        license = if license.is_empty() { OPEN_LICENSES.iter().map(|s| s.to_string()).collect() } else { license.into_iter().filter(|l| OPEN_LICENSES.contains(&l.as_str())).collect() };
        if license.is_empty() {
            return Ok(page(0, limit, offset, Vec::<Value>::new()));
        }
    }
    let q = FamilyQueryDto {
        text: a.parsed("query")?,
        sources: a.parsed("source")?.unwrap_or_default(),
        availability: a.parsed("availability")?.unwrap_or_default(),
        categories: a.parsed("category")?.unwrap_or_default(),
        subsets: a.parsed("subset")?.unwrap_or_default(),
        license,
        vietnamese: a.flag("vietnamese")?,
        favorites_only: a.flag("favorite")?,
        style_count: style_range(a)?,
        sort,
        descending: a.flag("descending")?,
        ..Default::default()
    };
    let variable = a.flag("variable")?;
    let post = variable || c.r.open_only; // lọc phụ làm sau truy vấn
    let visible_lib = |x: &crate::dto::family_cards::FamilyCardDto| x.key.source != crate::dto::family_cards::FamilySourceDto::Library || x.styles.iter().any(|s| s.face.as_ref().is_some_and(|k| c.visible(k)));
    let keep = |x: &crate::dto::family_cards::FamilyCardDto| (!variable || !x.axes.is_empty()) && (!c.r.open_only || visible_lib(x));
    if !post {
        // không lọc phụ: để service cắt trang (rẻ, tổng đúng)
        let page_ = crate::services::family_cards::query_families(&c.r.state, &FamilyQueryDto { offset, limit: Some(limit), ..q.clone() })?;
        let items: Vec<Value> = page_.items.iter().map(|x| family_json(c, x)).collect();
        return Ok(page(u64::from(page_.total), limit, offset, items));
    }
    // có lọc phụ: duyệt từng trang 500 thẻ, tối đa MAX_FAMILY_SCAN thẻ; dừng khi đã đủ trang + một phần để biết tổng (tổng là cận dưới khi bị cắt)
    let mut cards = Vec::new();
    let mut scanned = 0u32;
    loop {
        let pg = crate::services::family_cards::query_families(&c.r.state, &FamilyQueryDto { offset: scanned, limit: Some(500), ..q.clone() })?;
        let n = pg.items.len() as u32;
        scanned += n;
        cards.extend(pg.items.into_iter().filter(|x| keep(x)));
        if n == 0 || scanned >= pg.total || scanned >= MAX_FAMILY_SCAN {
            break;
        }
    }
    let total = cards.len() as u64;
    let items: Vec<Value> = slice(cards, limit, offset).iter().map(|x| family_json(c, x)).collect();
    Ok(page(total, limit, offset, items))
}

fn get_family(c: &Ctx, a: &Args) -> Result<Value, ToolError> {
    use crate::dto::family_cards::{FamilyKeyDto, FamilySourceDto};
    let id: String = a.need("id")?;
    let (src, fam) = id.split_once(':').ok_or_else(ToolError::unknown_ref)?;
    let source = match src {
        "library" => FamilySourceDto::Library,
        "google" => FamilySourceDto::Google,
        _ => return Err(ToolError::unknown_ref()),
    };
    let key = FamilyKeyDto { source, family: fam.to_string() };
    let card = crate::services::family_cards::get_family_card(&c.r.state, &key).map_err(|_| ToolError::unknown_ref())?;
    // open_only: ngoài giấy phép mở hoặc họ Library không còn face nào được thấy = không tồn tại
    let hidden = c.r.open_only
        && (!OPEN_LICENSES.contains(&card.license.as_str()) || (source == FamilySourceDto::Library && !card.styles.iter().any(|s| s.face.as_ref().is_some_and(|k| c.visible(k)))));
    if hidden {
        return Err(ToolError::unknown_ref());
    }
    Ok(family_json(c, &card))
}

/// Tool ghi: không phải chỉ đọc (mô tả cho client).
pub fn is_write(name: &str) -> bool {
    matches!(name, "activate_fonts" | "deactivate_fonts")
}

fn set_fonts(c: &Ctx, a: &Args, client: &str, action: crate::services::ai_control::AiAction) -> Result<Value, ToolError> {
    use crate::services::ai_control::{AiAction, AiRequest};
    let refs: Vec<String> = a.parsed("refs")?.unwrap_or_default();
    let mut faces: Vec<FaceKeyDto> = Vec::new();
    for r in refs {
        faces.push(c.font(Some(r))?);
    }
    if let Some(id) = a.parsed::<i64>("pairingId")? {
        c.require_sharing()?;
        let case = cases::get_case(&c.r.state, id)?;
        if case.deleted_at.is_some() {
            return Err(ToolError::new("not_found"));
        }
        faces.extend(case.faces.iter().map(|f| f.key.clone()).chain(case.combos.iter().flat_map(|x| x.slots.iter().map(|s| s.key.clone()))).filter(|k| c.visible(k)));
    }
    faces.sort_by(|x, y| (&x.hash_hex, x.face_index).cmp(&(&y.hash_hex, y.face_index)));
    faces.dedup();
    if faces.is_empty() || faces.len() > crate::services::ai_control::MAX_PER_CALL {
        return Err(ToolError::invalid());
    }
    let scope = match a.parsed::<String>("scope")?.as_deref() {
        None | Some("session") => None,
        Some("permanent") if action == AiAction::Activate => Some(crate::dto::activation::ScopeDto::Persistent),
        _ => return Err(ToolError::invalid()),
    };
    let out = crate::services::ai_socket::send(&c.r.state.dirs.data, AiRequest { action, app: client.to_string(), faces, scope }).map_err(|e| ToolError::new(match e.as_str() {
        c @ ("app_not_running" | "app_busy" | "ai_activate_disabled" | "invalid_arg") => c,
        _ => "internal",
    }))?;
    let item = |i: &crate::services::ai_control::AiItem| json!({ "ref": super::out::ref_of(&i.face), "code": i.code });
    Ok(json!({
        "done": out.done.len(),
        "skipped": out.skipped.iter().map(item).collect::<Vec<_>>(),
        "failed": out.failed.iter().map(item).collect::<Vec<_>>(),
        "undoUntil": out.undo_until,
    }))
}

/// Chỉ đọc cũng đi ra ngoài máy: `openWorldHint = true` (spec §2.9).
pub fn is_open_world(name: &str) -> bool {
    matches!(name, "get_font_path" | "get_font_file" | "render_specimen")
}

const LICENSE_NOTICE: &str = "Fonts may be copyrighted. Handing a font file to an AI service is the user's decision and responsibility.";

/// Vị trí đọc được đầu tiên của font (bỏ vị trí thiếu): file gốc của người dùng trước, bản chép trong Thư viện sau cùng. Font Adobe CC / Adobe Fonts: `adobe_managed`, không bao giờ trả.
fn share_location(c: &Ctx, key: &FaceKeyDto) -> Result<String, ToolError> {
    let hash = blake3::Hash::from_hex(&key.hash_hex).map_err(|_| ToolError::unknown_ref())?;
    // (đường dẫn, nguồn là Adobe Fonts?, đã mất?) — lấy MỌI vị trí kể cả đã mất; lỗi đọc dòng = lỗi (fail closed, dòng đó có thể là Adobe)
    let rows: Vec<(String, bool, bool)> = c.r.state.with_store(|s| {
        let mut st = s
            .conn()
            .prepare(
                "SELECT l.path, COALESCE(src.kind = 'adobe_fonts', 0), l.missing FROM file_locations l JOIN files f ON f.file_id = l.file_id \
                 LEFT JOIN u.sources src ON src.source_id = l.source_id WHERE f.hash = ?1 ORDER BY l.cloud_only, COALESCE(src.kind = 'library', 0), l.location_id",
            )
            .map_err(StoreError::from)?;
        let rows = st.query_map([hash.as_bytes().to_vec()], |r| Ok((r.get::<_, String>(0)?, r.get::<_, bool>(1)?, r.get::<_, bool>(2)?))).map_err(StoreError::from)?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>().map_err(StoreError::from)?)
    })?;
    // Adobe: kiểm TRƯỚC mọi thao tác mở/đọc/hash, trên MỌI vị trí (kể cả đã mất). Cùng nhận diện với activation + core + cờ nguồn.
    // BẤT KỲ vị trí Adobe → từ chối cả hash (bản sao trơn cùng nội dung vẫn là file Adobe)
    if rows.iter().any(|(p, adobe_src, _)| *adobe_src || is_adobe_path(p)) {
        return Err(ToolError::new("adobe_managed"));
    }
    let Some((path, _, _)) = rows.iter().find(|r| !r.2) else { return Err(ToolError::new("file_missing")) };
    // chuỗi đưa cho AI phải nguyên vẹn: có ký tự điều khiển/đảo chiều hoặc quá dài = từ chối, không "làm sạch" làm sai đường
    if super::out::clean(path) != *path || path.chars().count() > 1024 {
        return Err(ToolError::new("path_unsafe"));
    }
    Ok(path.clone())
}

/// Một đường dẫn là của Adobe CC / Adobe Fonts nếu BẤT KỲ nhận diện nào nói vậy (chỉ `stat`/canonicalize, không mở file).
fn is_adobe_path(p: &str) -> bool {
    let path = std::path::Path::new(p);
    crate::services::ai_control::is_adobe_managed(p) || fontatlas_activate::is_adobe_managed(path) || fontatlas_core::is_adobe_cc_path(path)
}

/// Mở file MỘT lần để gửi: không theo symlink ở thành phần cuối, không chặn trên FIFO, chỉ nhận file thường; rồi lấy đường THẬT
/// của fd (F_GETPATH) và chạy lại kiểm Adobe TRƯỚC khi đọc byte nào. Mọi đọc sau đó đi qua đúng fd này (không mở lại theo tên).
fn open_for_share(path: &str, max: u64) -> Result<(std::fs::File, u64), ToolError> {
    use std::os::unix::fs::OpenOptionsExt;
    let f = std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
        .map_err(|_| ToolError::new("file_missing"))?;
    let real = fd_path(&f).ok_or_else(|| ToolError::new("file_missing"))?;
    if is_adobe_path(&real) {
        return Err(ToolError::new("adobe_managed"));
    }
    let m = f.metadata().map_err(|_| ToolError::new("file_missing"))?;
    if !m.is_file() {
        return Err(ToolError::new("file_missing"));
    }
    if m.len() > max {
        return Err(ToolError::new("file_too_large"));
    }
    Ok((f, m.len()))
}

#[cfg(target_os = "macos")]
fn fd_path(f: &std::fs::File) -> Option<String> {
    use std::os::fd::AsRawFd;
    let mut buf = vec![0u8; libc::PATH_MAX as usize + 1];
    // SAFETY: fd hợp lệ trong lời gọi; F_GETPATH ghi tối đa PATH_MAX byte vào buf.
    let r = unsafe { libc::fcntl(f.as_raw_fd(), libc::F_GETPATH, buf.as_mut_ptr()) };
    if r == -1 {
        return None;
    }
    let n = buf.iter().position(|b| *b == 0)?;
    String::from_utf8(buf[..n].to_vec()).ok()
}

#[cfg(not(target_os = "macos"))]
fn fd_path(f: &std::fs::File) -> Option<String> {
    use std::os::fd::AsRawFd;
    std::fs::read_link(format!("/proc/self/fd/{}", f.as_raw_fd())).ok()?.to_str().map(String::from)
}

fn share_font(c: &Ctx, a: &Args, client: &str, kind: crate::services::ai_control::ShareKind) -> Result<Value, ToolError> {
    use crate::services::ai_control::{MAX_FILE_BYTES, ShareKind, ShareRequest};
    let enabled = if kind == ShareKind::Path { c.r.share_paths } else { c.r.share_files };
    if !enabled {
        return Err(ToolError::new(if kind == ShareKind::Path { "font_path_disabled" } else { "font_file_disabled" }));
    }
    let key = c.font(a.parsed("ref")?)?;
    let class = c.rows(std::slice::from_ref(&key))?.get(&(key.hash_hex.clone(), key.face_index)).map(|r| r.license_class.clone()).unwrap_or_default();
    let class = if class.is_empty() { "unknown".to_string() } else { class };
    let path = share_location(c, &key)?;
    // File: mở một lần, kiểm đường thật + loại + kích thước trên fd TRƯỚC khi ghi nhật ký và trước khi đọc
    let opened = if kind == ShareKind::File { Some(open_for_share(&path, MAX_FILE_BYTES)?) } else { None };
    let size = opened.as_ref().map_or(0, |o| o.1);
    // app kiểm công tắc lần nữa + GHI nhật ký trước; không ghi được thì không gửi gì
    crate::services::ai_socket::record_share(&c.r.state.dirs.data, ShareRequest { kind, app: client.to_string(), bytes: size, license_class: Some(class.clone()) }).map_err(|e| {
        ToolError::new(match e.as_str() {
            k @ ("app_not_running" | "app_busy" | "font_path_disabled" | "font_file_disabled" | "file_too_large" | "rate_limited") => k,
            _ => "internal",
        })
    })?;
    let r = super::out::ref_of(&key);
    if kind == ShareKind::Path {
        return Ok(json!({ "ref": r, "path": path, "licenseClass": class }));
    }
    let (file, _) = opened.ok_or_else(|| ToolError::new("internal"))?;
    // đọc qua đúng fd đã kiểm, có trần: file lớn lên sau lúc stat không đọc quá MAX+1 byte
    let mut bytes = Vec::new();
    std::io::Read::read_to_end(&mut std::io::Read::take(file, MAX_FILE_BYTES + 1), &mut bytes).map_err(|_| ToolError::new("file_missing"))?;
    // phải đúng file thư viện đã ghi (không bị thay giữa chừng) và không vượt trần
    if bytes.len() as u64 > MAX_FILE_BYTES || blake3::hash(&bytes).to_hex().as_str() != key.hash_hex {
        return Err(ToolError::new("file_missing"));
    }
    use base64::Engine as _;
    Ok(json!({
        "ref": r, "bytes": bytes.len(), "licenseClass": class, "licenseNotice": LICENSE_NOTICE,
        "_file": base64::engine::general_purpose::STANDARD.encode(&bytes),
    }))
}

const SPECIMEN_SIZES: [u32; 4] = [48, 64, 96, 128];
const SPECIMEN_TEXT_MAX: usize = 80;
/// Font lớn hơn (CJK) vẫn vẽ được: chỉ ảnh đi ra, file không.
const SPECIMEN_FILE_MAX: u64 = 20 * 1024 * 1024;
const SPECIMEN_PER_MINUTE: usize = 60;
const SPECIMEN_MAX_PNG: usize = 1024 * 1024;

/// Hạn mức trong tiến trình `--mcp`: chỉ đếm lần vẽ thật.
fn specimen_slot() -> Result<(), ToolError> {
    static RECENT: std::sync::Mutex<std::collections::VecDeque<std::time::Instant>> = std::sync::Mutex::new(std::collections::VecDeque::new());
    let mut q = RECENT.lock().unwrap_or_else(|e| e.into_inner());
    let now = std::time::Instant::now();
    while q.front().is_some_and(|t| now.duration_since(*t).as_secs() >= 60) {
        q.pop_front();
    }
    if q.len() >= SPECIMEN_PER_MINUTE {
        return Err(ToolError::new("rate_limited"));
    }
    q.push_back(now);
    Ok(())
}

fn render_specimen(c: &Ctx, a: &Args, client: &str) -> Result<Value, ToolError> {
    use crate::services::ai_control::{ShareKind, ShareRequest};
    if !c.r.share_previews {
        return Err(ToolError::new("font_preview_disabled"));
    }
    let text: String = a.need("text")?;
    let text = text.trim();
    let size = a.parsed::<u32>("size")?.unwrap_or(96);
    if text.is_empty() || text.chars().count() > SPECIMEN_TEXT_MAX || text.chars().any(char::is_control) || !SPECIMEN_SIZES.contains(&size) {
        return Err(ToolError::invalid());
    }
    let key = c.font(a.parsed("ref")?)?;
    let path = share_location(c, &key)?;
    let (file, _) = open_for_share(&path, SPECIMEN_FILE_MAX)?;
    specimen_slot()?;
    let mut bytes = Vec::new();
    std::io::Read::read_to_end(&mut std::io::Read::take(file, SPECIMEN_FILE_MAX + 1), &mut bytes).map_err(|_| ToolError::new("file_missing"))?;
    if blake3::hash(&bytes).to_hex().as_str() != key.hash_hex {
        return Err(ToolError::new("file_missing"));
    }
    // font hỏng không được làm chết tiến trình
    let (text, index) = (text.to_string(), key.face_index);
    let img = std::panic::catch_unwind(move || {
        let font = fontatlas_core::FontFile::from_bytes(bytes).map_err(|_| "render_failed")?;
        let faces = font.faces().map_err(|_| "render_failed")?;
        let face = faces.iter().find(|f| f.index() == index).ok_or("render_failed")?;
        fontatlas_preview::render_specimen(face, &text, size).map_err(|e| if e.code() == "missing_glyphs" { "missing_glyphs" } else { "render_failed" })
    })
    .map_err(|_| ToolError::new("render_failed"))?
    .map_err(ToolError::new)?;
    if img.png.len() > SPECIMEN_MAX_PNG {
        return Err(ToolError::new("response_too_large"));
    }
    // như đường dẫn / file: app kiểm công tắc + ghi nhật ký TRƯỚC khi gửi; không ghi được thì không gửi
    let class = c.rows(std::slice::from_ref(&key))?.get(&(key.hash_hex.clone(), key.face_index)).map(|r| r.license_class.clone()).filter(|c| !c.is_empty()).unwrap_or_else(|| "unknown".to_string());
    crate::services::ai_socket::record_share(&c.r.state.dirs.data, ShareRequest { kind: ShareKind::Specimen, app: client.to_string(), bytes: img.png.len() as u64, license_class: Some(class) }).map_err(|e| {
        ToolError::new(match e.as_str() {
            k @ ("app_not_running" | "app_busy" | "font_preview_disabled" | "rate_limited") => k,
            _ => "internal",
        })
    })?;
    use base64::Engine as _;
    Ok(json!({
        "ref": super::out::ref_of(&key), "width": img.width, "height": img.height, "truncated": img.truncated, "text": img.text,
        "_image": base64::engine::general_purpose::STANDARD.encode(&img.png),
    }))
}

pub fn call(r: &Ready, name: &str, args: &Map<String, Value>, client: &str) -> Result<Value, ToolError> {
    // công tắc chia sẻ kiểm trước khi dựng ngữ cảnh: tool bị tắt không đọc gì thêm
    if matches!(name, "list_font_sets" | "list_tags" | "list_pairings" | "get_pairing" | "list_sources") && !r.share_cases {
        return Err(ToolError::new("ai_cases_disabled"));
    }
    let c = Ctx::new(r)?;
    let a = Args(args);
    match name {
        "search_fonts" => search_fonts(&c, &a),
        "list_facets" => list_facets(&c, &a),
        "get_fonts" => get_fonts(&c, &a),
        "get_font_path" => share_font(&c, &a, client, crate::services::ai_control::ShareKind::Path),
        "get_font_file" => share_font(&c, &a, client, crate::services::ai_control::ShareKind::File),
        "render_specimen" => render_specimen(&c, &a, client),
        "activate_fonts" => set_fonts(&c, &a, client, crate::services::ai_control::AiAction::Activate),
        "deactivate_fonts" => set_fonts(&c, &a, client, crate::services::ai_control::AiAction::Deactivate),
        "search_families" => search_families(&c, &a),
        "get_family" => get_family(&c, &a),
        "list_sources" => list_sources(&c),
        "resolve_term" => resolve_term(&c, &a),
        "get_font" => get_font(&c, &a),
        "find_similar" => find_similar(&c, &a),
        "suggest_partners" => suggest_partners(&c, &a),
        "role_fit" => role_fit(&c, &a),
        "suggest_combos" => suggest_combos(&c, &a),
        "compare_fonts" => compare_fonts(&c, &a),
        "list_active_fonts" => list_active_fonts(&c, &a),
        "get_library_health" => get_library_health(&c),
        "list_font_sets" => list_collections(&c, &a),
        "list_tags" => list_tags(&c, &a),
        "list_pairings" => list_cases(&c, &a),
        "get_pairing" => get_pairing(&c, &a),
        _ => Err(ToolError::invalid()),
    }
}

#[cfg(test)]
mod share_open_tests {
    use super::*;

    fn code(e: ToolError) -> String {
        format!("{e:?}")
    }

    #[test]
    fn open_for_share_checks_the_real_path_of_the_fd_before_reading() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        let live = root.join("Adobe/CoreSync/plugins/livetype/r");
        std::fs::create_dir_all(&live).unwrap();
        std::fs::write(live.join("x.ttf"), b"adobe bytes").unwrap();
        // symlink ở thành phần cuối: không theo
        let link = root.join("plain.ttf");
        std::os::unix::fs::symlink(live.join("x.ttf"), &link).unwrap();
        assert!(open_for_share(link.to_str().unwrap(), crate::services::ai_control::MAX_FILE_BYTES).is_err());
        // symlink ở thư mục cha (đổi sau lúc kiểm): đường chữ sạch từ khoá nhưng đường thật của fd là livetype → adobe_managed
        let dirlink = root.join("plaindir");
        std::os::unix::fs::symlink(&live, &dirlink).unwrap();
        let e = open_for_share(dirlink.join("x.ttf").to_str().unwrap(), crate::services::ai_control::MAX_FILE_BYTES).unwrap_err();
        assert!(code(e).contains("adobe_managed"));
        // FIFO: không treo, không phải file thường
        let fifo = root.join("p.fifo");
        let c = std::ffi::CString::new(fifo.to_str().unwrap()).unwrap();
        // SAFETY: đường dẫn hợp lệ, kết thúc NUL.
        assert_eq!(unsafe { libc::mkfifo(c.as_ptr(), 0o600) }, 0);
        assert!(open_for_share(fifo.to_str().unwrap(), crate::services::ai_control::MAX_FILE_BYTES).is_err());
        // file thường
        let ok = root.join("ok.ttf");
        std::fs::write(&ok, b"abc").unwrap();
        assert_eq!(open_for_share(ok.to_str().unwrap(), crate::services::ai_control::MAX_FILE_BYTES).unwrap().1, 3);
    }
}
