//! Dàn chữ (cmap + advance) và vẽ PNG alpha-mask.
use crate::PreviewError;

/// Co cho vừa: top/bottom là biên lớn nhất của metric và mực thật (dấu chồng có thể vượt ascent).
pub fn fit(ascent: f32, descent: f32, ink_top: f32, ink_bottom: f32, height: u32, vpad: f32) -> (f32, f32) {
    let top = ascent.max(ink_top);
    let bottom = descent.min(ink_bottom);
    let avail = height as f32 - 2.0 * vpad;
    let k = (avail / (top - bottom).max(1e-3)).min(1.0);
    (k, vpad + top * k) // baseline tính từ mép trên canvas (y hướng xuống)
}

/// Số glyph giữ lại: dừng trước glyph đầu tiên có mép phải vượt (width - hpad); không cắt giữa glyph.
pub fn truncate_at(right_edges: &[f32], k: f32, width: u32, hpad: f32) -> usize {
    let limit = width as f32 - hpad;
    right_edges.iter().take_while(|&&r| hpad + r * k <= limit).count()
}

pub fn require_fit(keep: usize) -> Result<usize, PreviewError> {
    if keep == 0 { Err(PreviewError::NothingFits) } else { Ok(keep) }
}

use read_fonts::FontRef;
use unicode_normalization::UnicodeNormalization;
use skrifa::{
    MetadataProvider,
    instance::{LocationRef, Size},
    outline::{DrawSettings, OutlinePen},
};

use crate::{CMAP_SAMPLE_CHARS, DEFAULT_SAMPLE, DEFAULT_SAMPLE_WIDE, TextSource, W_DEFAULT, canvas_size_w, check_px, check_w, normalize_text_w, pick_text};

/// Font dự phòng để vẽ XÁM ký tự mà face không có: Inter (OFL, đã đóng gói cho UI) — latin, vietnamese, latin-ext.
mod fallback {
    use std::sync::OnceLock;

    use fontatlas_core::FontFile;
    use read_fonts::FontRef;
    use skrifa::{GlyphId, MetadataProvider};

    const FILES: [&[u8]; 3] = [
        include_bytes!("../../../../public/fonts/inter-latin-wght-normal.woff2"),
        include_bytes!("../../../../public/fonts/inter-vietnamese-wght-normal.woff2"),
        include_bytes!("../../../../public/fonts/inter-latin-ext-wght-normal.woff2"),
    ];

    fn fonts() -> &'static [FontFile] {
        static CELL: OnceLock<Vec<FontFile>> = OnceLock::new();
        CELL.get_or_init(|| FILES.iter().filter_map(|b| FontFile::from_bytes(b.to_vec()).ok()).collect())
    }

    /// Font dự phòng đầu tiên có glyph cho `ch`.
    pub(super) fn find(ch: char) -> Option<(FontRef<'static>, GlyphId)> {
        fonts().iter().find_map(|f| {
            let font = FontRef::new(f.data()).ok()?;
            let gid = font.charmap().map(ch).filter(|g| g.to_u32() != 0)?;
            Some((font, gid))
        })
    }

    pub(super) fn covers(ch: char) -> bool {
        find(ch).is_some()
    }
}

/// Độ đậm (alpha 0–255) của ký tự dự phòng trong mask: FE tô một màu nên chữ thiếu hiện xám ở cả nền sáng lẫn tối.
pub const MISSING_ALPHA: u8 = 72;

/// Vị trí chữ trong ảnh theo tỉ lệ chiều cao ảnh (0 = mép trên, 1 = mép dưới): đường chân chữ và đỉnh chữ hoa.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LineMetrics {
    pub baseline: f32,
    pub cap_top: f32,
}

/// Từ khoá tEXt mang `LineMetrics` trong PNG (không đổi điểm ảnh): "baseline cap_top", 5 chữ số thập phân.
pub const METRICS_KEY: &str = "fa-metrics";

/// Đọc `LineMetrics` từ tEXt của PNG do `render_face` tạo; ảnh cũ (cache trước khi có chunk) → None.
pub fn png_metrics(png: &[u8]) -> Option<LineMetrics> {
    let mut i = 8; // sau chữ ký PNG
    while i + 8 <= png.len() {
        let len = u32::from_be_bytes(png[i..i + 4].try_into().ok()?) as usize;
        let kind = &png[i + 4..i + 8];
        if kind == b"IDAT" {
            return None; // tEXt nằm trước IDAT
        }
        let data = png.get(i + 8..i + 8 + len)?;
        if kind == b"tEXt" {
            let (key, val) = data.split_at(data.iter().position(|&b| b == 0)?);
            if key == METRICS_KEY.as_bytes() {
                let mut it = std::str::from_utf8(&val[1..]).ok()?.split(' ');
                let (b, c) = (it.next()?.parse().ok()?, it.next()?.parse().ok()?);
                return Some(LineMetrics { baseline: b, cap_top: c });
            }
        }
        i += 12 + len;
    }
    None
}

/// Đỉnh cao nhất của đường viền glyph (toạ độ font, y lên) — dùng đo chiều cao chữ hoa 'H'.
struct TopPen(f32);
impl OutlinePen for TopPen {
    fn move_to(&mut self, _x: f32, y: f32) { self.0 = self.0.max(y); }
    fn line_to(&mut self, _x: f32, y: f32) { self.0 = self.0.max(y); }
    fn quad_to(&mut self, _cx: f32, cy: f32, _x: f32, y: f32) { self.0 = self.0.max(cy).max(y); }
    fn curve_to(&mut self, _a: f32, ay: f32, _b: f32, by: f32, _x: f32, y: f32) { self.0 = self.0.max(ay).max(by).max(y); }
    fn close(&mut self) {}
}

/// Chiều cao chữ hoa ở cỡ `px`: đỉnh glyph 'H'; thiếu 'H' → OS/2 sCapHeight; không có nữa → ascent.
fn cap_height(font: &FontRef<'_>, px: f32, loc: LocationRef<'_>, ascent: f32, os2_cap: Option<f32>) -> f32 {
    let size = Size::new(px);
    let h = font.charmap().map('H').filter(|g| g.to_u32() != 0).and_then(|g| font.outline_glyphs().get(g));
    if let Some(o) = h {
        let mut pen = TopPen(f32::MIN);
        if o.draw(DrawSettings::unhinted(size, loc), &mut pen).is_ok() && pen.0 > 0.0 {
            return pen.0;
        }
    }
    os2_cap.filter(|&c| c > 0.0).unwrap_or(ascent)
}

/// Ảnh preview đã mã hoá.
#[derive(Debug, Clone)]
pub struct Rendered {
    pub png: Vec<u8>,
    pub width: u32,
    pub height: u32,
    pub source: TextSource,
    pub text: String,
    pub truncated: bool,
    /// Vị trí chữ (chỉ `render_face`; `render_specimen` = None). Cũng nằm trong tEXt của PNG.
    pub metrics: Option<LineMetrics>,
}

#[derive(Clone, Copy)]
enum Seg {
    Move(f32, f32),
    Line(f32, f32),
    Quad(f32, f32, f32, f32),
    Cubic(f32, f32, f32, f32, f32, f32),
    Close,
}

/// Bộ thu outline: cộng dịch x, ghi biên mực từ mọi điểm (kể cả điểm điều khiển).
struct Recorder {
    dx: f32,
    segs: Vec<Seg>,
    top: f32,
    bottom: f32,
}
impl Recorder {
    fn pt(&mut self, x: f32, y: f32) -> (f32, f32) {
        self.top = self.top.max(y);
        self.bottom = self.bottom.min(y);
        (x + self.dx, y)
    }
}
impl OutlinePen for Recorder {
    fn move_to(&mut self, x: f32, y: f32) {
        let (x, y) = self.pt(x, y);
        self.segs.push(Seg::Move(x, y));
    }
    fn line_to(&mut self, x: f32, y: f32) {
        let (x, y) = self.pt(x, y);
        self.segs.push(Seg::Line(x, y));
    }
    fn quad_to(&mut self, cx: f32, cy: f32, x: f32, y: f32) {
        let (cx, cy) = self.pt(cx, cy);
        let (x, y) = self.pt(x, y);
        self.segs.push(Seg::Quad(cx, cy, x, y));
    }
    fn curve_to(&mut self, a: f32, b: f32, c: f32, d: f32, x: f32, y: f32) {
        let (a, b) = self.pt(a, b);
        let (c, d) = self.pt(c, d);
        let (x, y) = self.pt(x, y);
        self.segs.push(Seg::Cubic(a, b, c, d, x, y));
    }
    fn close(&mut self) {
        self.segs.push(Seg::Close);
    }
}

/// Mẫu từ cmap: ký tự in được đầu tiên theo thứ tự codepoint (bỏ control, khoảng trắng, PUA).
pub fn cmap_sample(font: &FontRef<'_>) -> String {
    font.charmap()
        .mappings()
        .filter_map(|(cp, _)| char::from_u32(cp))
        .filter(|&c| c >= '\u{21}' && !c.is_control() && !c.is_whitespace() && !('\u{E000}'..='\u{F8FF}').contains(&c))
        .take(CMAP_SAMPLE_CHARS)
        .collect()
}

pub fn render_face(face: &fontatlas_core::Face<'_>, text: &str, px: u32) -> Result<Rendered, PreviewError> {
    render_face_w(face, text, px, W_DEFAULT)
}

/// Như `render_face` nhưng canvas rộng theo bậc `wb` (`W_BUCKETS`, phần mười của 13·px); cao không đổi.
pub fn render_face_w(face: &fontatlas_core::Face<'_>, text: &str, px: u32, wb: u32) -> Result<Rendered, PreviewError> {
    check_px(px)?;
    check_w(wb)?;
    let (w, h) = canvas_size_w(px, wb);
    let font = face.font();
    let cmap = font.charmap();
    let mut requested = normalize_text_w(text, wb);
    let has = |c: char| cmap.map(c).filter(|g| g.to_u32() != 0).is_some();
    // Chữ mặc định ở bậc rộng: kéo dài để phủ tới mép, nhưng chỉ khi font vẽ được trọn đoạn kéo dài.
    if wb > W_DEFAULT && requested == DEFAULT_SAMPLE && DEFAULT_SAMPLE_WIDE.chars().filter(|c| !c.is_whitespace()).all(has) {
        requested = DEFAULT_SAMPLE_WIDE.to_string();
    }
    // Chữ thiếu ít (≤ nửa số ký tự) mà font dự phòng vẽ được → giữ nguyên chữ yêu cầu, ký tự thiếu vẽ xám.
    let (total, missing): (usize, Vec<char>) = {
        let letters: Vec<char> = requested.chars().filter(|c| !c.is_whitespace()).collect();
        (letters.len(), letters.into_iter().filter(|&c| !has(c)).collect())
    };
    let partial = !missing.is_empty() && missing.len() * 2 <= total && missing.iter().all(|&c| fallback::covers(c));
    let (text, source) = if partial { (requested, TextSource::Requested) } else { pick_text(&requested, has, || cmap_sample(font)) };
    if source == TextSource::Nothing {
        return Err(PreviewError::NoOutlines);
    }
    let (pm, text, truncated, lm) = draw(font, text, px, w, h, true)?;
    // GrayscaleAlpha: gray = 0, alpha = độ phủ → FE tô màu bằng mask-image.
    let ga: Vec<u8> = pm.data().chunks_exact(4).flat_map(|p| [0u8, p[3]]).collect();
    let meta = format!("{:.5} {:.5}", lm.baseline, lm.cap_top);
    let png = encode_meta(&ga, w, h, png::ColorType::GrayscaleAlpha, Some((METRICS_KEY, &meta)))?;
    Ok(Rendered { png, width: w, height: h, source, text, truncated, metrics: Some(lm) })
}

/// Ảnh mẫu cho người/AI xem trực tiếp: đen trên trắng, đúng chữ được yêu cầu (thiếu ký tự thì lỗi, không thay chữ).
pub fn render_specimen(face: &fontatlas_core::Face<'_>, text: &str, px: u32) -> Result<Rendered, PreviewError> {
    if !(16..=128).contains(&px) {
        return Err(PreviewError::BadSize(px));
    }
    let (w, h) = ((13 * px).min(1600), crate::canvas_size(px).1);
    let font = face.font();
    let cmap = font.charmap();
    // ký tự định dạng / bộ chọn biến thể mà font không có trong cmap: bỏ, không tính là thiếu chữ
    let text: String = text.nfc().filter(|c| !invisible(*c) || cmap.map(*c).is_some()).collect();
    if text.trim().is_empty() || text.chars().any(|c| !c.is_whitespace() && cmap.map(c).is_none()) {
        return Err(PreviewError::MissingGlyphs);
    }
    let (pm, text, truncated, _) = draw(font, text, px, w, h, false)?;
    let gray: Vec<u8> = pm.data().chunks_exact(4).map(|p| 255 - p[3]).collect();
    let png = encode(&gray, w, h, png::ColorType::Grayscale)?;
    Ok(Rendered { png, width: w, height: h, source: TextSource::Requested, text, truncated, metrics: None })
}

/// Ký tự định dạng (Cf) và bộ chọn biến thể: không có hình.
pub(crate) fn invisible(c: char) -> bool {
    matches!(c, '\u{00AD}' | '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{2064}' | '\u{2066}'..='\u{2069}'
        | '\u{FEFF}' | '\u{FE00}'..='\u{FE0F}' | '\u{E0000}'..='\u{E007F}' | '\u{E0100}'..='\u{E01EF}')
}

pub(crate) fn encode(data: &[u8], w: u32, h: u32, color: png::ColorType) -> Result<Vec<u8>, PreviewError> {
    encode_meta(data, w, h, color, None)
}

fn encode_meta(data: &[u8], w: u32, h: u32, color: png::ColorType, text: Option<(&str, &str)>) -> Result<Vec<u8>, PreviewError> {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, w, h);
        if let Some((k, v)) = text {
            enc.add_text_chunk(k.to_string(), v.to_string()).map_err(|e| PreviewError::Encode(e.to_string()))?;
        }
        enc.set_color(color);
        enc.set_depth(png::BitDepth::Eight);
        enc.set_compression(png::Compression::Fast);
        let mut wr = enc.write_header().map_err(|e| PreviewError::Encode(e.to_string()))?;
        wr.write_image_data(data).map_err(|e| PreviewError::Encode(e.to_string()))?;
    }
    Ok(out)
}

/// Một dòng đã dàn (toạ độ font: baseline y = 0, y hướng lên).
pub(crate) struct Layout {
    rec: Recorder,
    /// Vị trí kết thúc segs của từng glyph.
    ends: Vec<usize>,
    right_edges: Vec<f32>,
    /// Số ký tự (trừ khoảng trắng) font không có.
    pub(crate) missing: u32,
    /// Khoảng đoạn (chỉ số trong `segs`) của glyph dự phòng (vẽ xám), không chồng nhau, theo thứ tự.
    gray: Vec<(usize, usize)>,
}

/// cmap + advance. `gap`: ký tự thiếu chiếm advance của .notdef (để trống); không thì bỏ hẳn.
pub(crate) fn lay_out(font: &FontRef<'_>, text: &str, px: f32, loc: LocationRef<'_>, gap: bool) -> Layout {
    lay_out_with(font, text, px, loc, gap, false)
}

/// Như `lay_out`; `gray`: ký tự thiếu vẽ bằng font dự phòng (nếu có glyph) và ghi vào `Layout::gray`.
fn lay_out_with(font: &FontRef<'_>, text: &str, px: f32, loc: LocationRef<'_>, gap: bool, gray: bool) -> Layout {
    let size = Size::new(px);
    let cmap = font.charmap();
    let outlines = font.outline_glyphs();
    let gm = font.glyph_metrics(size, loc);
    let mut l = Layout { rec: Recorder { dx: 0.0, segs: Vec::new(), top: f32::MIN, bottom: f32::MAX }, ends: Vec::new(), right_edges: Vec::new(), missing: 0, gray: Vec::new() };
    for ch in text.chars() {
        let gid = match cmap.map(ch).filter(|g| g.to_u32() != 0) {
            Some(g) => {
                if let Some(o) = outlines.get(g) {
                    // Glyph lỗi outline thì bỏ phần vẽ, vẫn giữ advance.
                    let _ = o.draw(DrawSettings::unhinted(size, loc), &mut l.rec);
                }
                g
            }
            None => {
                l.missing += u32::from(!ch.is_whitespace());
                if gray && !ch.is_whitespace() {
                    if let Some((fb, gid)) = fallback::find(ch) {
                        let start = l.rec.segs.len();
                        if let Some(o) = fb.outline_glyphs().get(gid) {
                            let _ = o.draw(DrawSettings::unhinted(size, LocationRef::default()), &mut l.rec);
                        }
                        if l.rec.segs.len() > start {
                            l.gray.push((start, l.rec.segs.len()));
                        }
                        l.rec.dx += fb.glyph_metrics(size, LocationRef::default()).advance_width(gid).unwrap_or(px * 0.5);
                        l.ends.push(l.rec.segs.len());
                        l.right_edges.push(l.rec.dx);
                        continue;
                    }
                }
                if !gap {
                    continue;
                }
                Default::default()
            }
        };
        l.rec.dx += gm.advance_width(gid).unwrap_or(px * 0.5);
        l.ends.push(l.rec.segs.len());
        l.right_edges.push(l.rec.dx);
    }
    l
}

impl Layout {
    /// Đường vẽ của `end` đoạn đầu, đã biến đổi toạ độ; chỉ phần glyph dự phòng (`gray`) hoặc chỉ phần còn lại. `None` khi không có gì để vẽ.
    fn path_part(&self, end: usize, gray: bool, tf: impl Fn(f32, f32) -> (f32, f32)) -> Option<tiny_skia::Path> {
        let in_gray = |i: usize| self.gray.iter().any(|&(a, b)| (a..b).contains(&i));
        let mut pb = tiny_skia::PathBuilder::new();
        for (i, s) in self.rec.segs[..end].iter().enumerate() {
            if in_gray(i) != gray {
                continue;
            }
            match *s {
                Seg::Move(x, y) => { let (x, y) = tf(x, y); pb.move_to(x, y) }
                Seg::Line(x, y) => { let (x, y) = tf(x, y); pb.line_to(x, y) }
                Seg::Quad(a, b, x, y) => {
                    let ((a, b), (x, y)) = (tf(a, b), tf(x, y));
                    pb.quad_to(a, b, x, y)
                }
                Seg::Cubic(a, b, c, d, x, y) => {
                    let ((a, b), (c, d), (x, y)) = (tf(a, b), tf(c, d), tf(x, y));
                    pb.cubic_to(a, b, c, d, x, y)
                }
                Seg::Close => pb.close(),
            }
        }
        pb.finish()
    }

    fn path_until(&self, end: usize, tf: impl Fn(f32, f32) -> (f32, f32)) -> Option<tiny_skia::Path> {
        self.path_part(end, false, tf)
    }

    /// Cả dòng, toạ độ ảnh (lật y, baseline y = 0).
    pub(crate) fn path(&self) -> Option<tiny_skia::Path> {
        self.path_until(self.rec.segs.len(), |x, y| (x, -y))
    }
}

/// Tô đen đường vẽ lên pixmap trong suốt mới.
pub(crate) fn fill(path: Option<&tiny_skia::Path>, w: u32, h: u32, transform: tiny_skia::Transform) -> Result<tiny_skia::Pixmap, PreviewError> {
    let mut pm = tiny_skia::Pixmap::new(w, h).ok_or_else(|| PreviewError::Encode("pixmap".into()))?;
    if let Some(path) = path {
        let mut paint = tiny_skia::Paint::default();
        paint.set_color_rgba8(0, 0, 0, 255);
        paint.anti_alias = true;
        pm.fill_path(path, &paint, tiny_skia::FillRule::Winding, transform, None);
    }
    Ok(pm)
}

fn draw(font: &FontRef<'_>, text: String, px: u32, w: u32, h: u32, gray: bool) -> Result<(tiny_skia::Pixmap, String, bool, LineMetrics), PreviewError> {
    let hpad = px as f32 / 8.0;
    let vpad = (h as f32 / 28.0).max(2.0);
    let loc = LocationRef::default();
    let l = lay_out_with(font, &text, px as f32, loc, false, gray);
    if l.rec.segs.is_empty() {
        return Err(PreviewError::NoOutlines);
    }

    let m = font.metrics(Size::new(px as f32), loc);
    let (k, base) = fit(m.ascent, m.descent, l.rec.top, l.rec.bottom, h, vpad);
    let cap = cap_height(font, px as f32, loc, m.ascent, m.cap_height);
    let lm = LineMetrics { baseline: (base / h as f32).clamp(0.0, 1.0), cap_top: ((base - cap * k) / h as f32).clamp(0.0, 1.0) };
    let keep = require_fit(truncate_at(&l.right_edges, k, w, hpad))?;
    let truncated = keep < l.right_edges.len();

    let tf = |x: f32, y: f32| (hpad + x * k, base - y * k);
    let end = l.ends[keep - 1];
    let mut pm = fill(l.path_until(end, tf).as_ref(), w, h, tiny_skia::Transform::identity())?;
    if let Some(path) = l.path_part(end, true, tf) {
        let mut paint = tiny_skia::Paint::default();
        paint.set_color_rgba8(0, 0, 0, MISSING_ALPHA);
        paint.anti_alias = true;
        pm.fill_path(&path, &paint, tiny_skia::FillRule::Winding, tiny_skia::Transform::identity(), None);
    }
    Ok((pm, text, truncated, lm))
}
