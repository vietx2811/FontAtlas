//! fontatlas-preview: vẽ preview PNG alpha-mask cho lưới thư viện.
//!
//! Giới hạn (có chủ đích, spec mục 7.1):
//! - Không shaping: chỉ cmap + advance; không kerning, không GSUB/GPOS, không bidi,
//!   không nối chữ Ả Rập/Ấn. Dấu tiếng Việt chỉ đúng với ký tự dựng sẵn (NFC).
//! - Font variable được vẽ ở instance mặc định.
//! - Font bitmap/màu (sbix, CBDT) không có outline → `no_outlines`.
mod cache;
pub mod coverage;
mod error;
mod http;
mod line;
mod service;
pub mod render;
mod text;

pub use cache::{Budgets, CacheKey, Pool, PreviewCache, cache_key, cache_key_w, pool_for};
pub use error::PreviewError;
pub use http::{CorsPolicy, FONT_SCHEME, PREVIEW_SCHEME, PreviewHttp, handle_font_uri, handle_preview_uri, parse_font_uri, parse_preview_uri};
pub use service::{FaceLocator, PreviewRequest, PreviewService};
pub use coverage::{lang_coverage_of, missing_graphemes, missing_set, supported_langs};
pub use line::{FitBox, GrayLine, LINE_MAX_CHARS, LINE_MAX_HEIGHT, LINE_MAX_PX, LINE_MAX_WIDTH, LINE_MIN_PX, LineOpts, encode_gray_png, render_text};
pub use render::{MISSING_ALPHA, Rendered, cmap_sample, LineMetrics, METRICS_KEY, png_metrics, render_face, render_face_w, render_specimen};
pub use text::{TextSource, canvas_size, canvas_size_w, check_px, check_w, normalize_text, normalize_text_w, pick_text};

/// Tăng khi đổi cách vẽ: khoá cache và URL (`r=`) đổi theo.
pub const RENDERER_VERSION: &str = "preview-0.2.0";
pub const PX_BUCKETS: [u32; 4] = [32, 48, 64, 96];
pub const DEFAULT_PX: u32 = 48;
/// Bậc bề rộng ảnh theo phần mười của 13·px (1x, 1,5x, 2x, 3x). 10 = như cũ; chỉ Danh sách xin bậc lớn hơn.
pub const W_BUCKETS: [u32; 4] = [10, 15, 20, 30];
pub const W_DEFAULT: u32 = 10;
pub const DEFAULT_SAMPLE: &str = "Hamburgefonts Ăn phở";
/// Chữ mặc định ở bậc bề rộng > 1x: nối thêm để phủ tới mép phải (không lặp lại đoạn đầu; có dấu tiếng Việt và số).
/// Chỉ dùng khi font có đủ mọi ký tự; không thì giữ chữ mặc định gốc. Cắt theo glyph ở mép canvas.
pub const DEFAULT_SAMPLE_WIDE: &str = "Hamburgefonts Ăn phở — Sphinx of black quartz, judge my vow. Quả bưởi chín thơm lừng, nét chữ mềm mại 0123456789";
pub const LATIN_FALLBACK: &str = "Hamburgefonts";
pub const MAX_TEXT_CHARS: usize = 64;
/// Trần ký tự ở bậc bề rộng > 1x (canvas dài hơn nên chữ dài hơn mới phủ tới mép). Bậc 1x giữ 64.
pub const MAX_TEXT_CHARS_WIDE: usize = 110;
pub const CMAP_SAMPLE_CHARS: usize = 12;
