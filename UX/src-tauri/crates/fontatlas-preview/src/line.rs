//! Một dòng chữ BẤT KỲ bằng đúng face được đưa vào → ảnh xám 8-bit (tìm font từ ảnh, so mẫu).
//! Dàn chữ và tô dùng chung với `render_specimen` (render.rs).
use skrifa::instance::{Location, LocationRef};
use unicode_normalization::UnicodeNormalization;

use crate::PreviewError;
use crate::render::{encode, fill, invisible, lay_out};

pub const LINE_MAX_CHARS: usize = 64;
pub const LINE_MIN_PX: f32 = 8.0;
pub const LINE_MAX_PX: f32 = 512.0;
pub const LINE_MAX_WIDTH: u32 = 8192;
pub const LINE_MAX_HEIGHT: u32 = 2048;
/// Chặn đầu vào trước NFC: một ký tự ghép viết rời dài nhất vài điểm mã.
const MAX_RAW_CHARS: usize = LINE_MAX_CHARS * 4;
/// Cỡ dàn chữ khi fit (sau đó co theo biên mực).
const FIT_LAYOUT_PX: f32 = 100.0;
const MIN_SCALE: f32 = 1e-3;

/// Co dòng chữ cho vừa khung `width`×`height` (lề `margin`) theo biên mực, căn giữa.
#[derive(Debug, Clone, Copy)]
pub struct FitBox {
    pub width: u32,
    pub height: u32,
    pub margin: f32,
}

#[derive(Debug, Clone, Default)]
pub struct LineOpts {
    /// Vị trí biến thể; mặc định = vị trí gốc của font.
    pub location: Location,
    /// Có thì bỏ qua `px_size` và trả ảnh đúng cỡ khung.
    pub fit: Option<FitBox>,
}

/// Ảnh xám: 0 = mực đen, 255 = giấy trắng.
#[derive(Debug, Clone, PartialEq)]
pub struct GrayLine {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
    /// y của baseline tính từ mép trên ảnh (có thể nằm ngoài ảnh).
    pub baseline: f32,
    /// Số ký tự (trừ khoảng trắng) font không có: để trống, không mượn font khác.
    pub missing: u32,
}

fn bad(msg: &str) -> PreviewError {
    PreviewError::BadRequest(msg.into())
}

/// NFC, bỏ ký tự không hình, chặn độ dài (trước và sau chuẩn hoá).
fn clean(text: &str) -> Result<String, PreviewError> {
    let long = || bad("chữ phải dài 1..=64 ký tự, không ký tự điều khiển");
    if text.chars().nth(MAX_RAW_CHARS).is_some() {
        return Err(long());
    }
    let text: String = text.nfc().filter(|c| !invisible(*c)).collect();
    let n = text.chars().count();
    if n == 0 || n > LINE_MAX_CHARS || text.chars().any(char::is_control) {
        return Err(long());
    }
    Ok(text)
}

/// Không fit: ảnh ôm sát mực. Không có mực nào → `NoOutlines`.
pub fn render_text(face: &fontatlas_core::Face<'_>, text: &str, px_size: f32, opts: &LineOpts) -> Result<GrayLine, PreviewError> {
    let text = clean(text)?;
    match opts.fit {
        None if !(LINE_MIN_PX..=LINE_MAX_PX).contains(&px_size) => return Err(PreviewError::BadSize(px_size as u32)),
        Some(f) if f.width == 0 || f.height == 0 || f.width > LINE_MAX_WIDTH || f.height > LINE_MAX_HEIGHT
            || !(f.margin >= 0.0 && f.margin * 2.0 < f.width.min(f.height) as f32) =>
        {
            return Err(bad("khung fit không hợp lệ"));
        }
        _ => {}
    }
    let px = if opts.fit.is_some() { FIT_LAYOUT_PX } else { px_size };
    let loc: LocationRef<'_> = (&opts.location).into();
    let layout = lay_out(face.font(), &text, px, loc, true);
    let path = layout.path().ok_or(PreviewError::NoOutlines)?;
    // biên của đường cong, không phải của điểm điều khiển
    let b = path.compute_tight_bounds().ok_or(PreviewError::NoOutlines)?;
    if !(b.width() > 0.0 && b.height() > 0.0) {
        return Err(PreviewError::NoOutlines);
    }
    let (w, h, k, dx, dy) = match opts.fit {
        None => {
            let (left, top) = (b.left().floor(), b.top().floor());
            ((b.right().ceil() - left) as u32, (b.bottom().ceil() - top) as u32, 1.0, -left, -top)
        }
        Some(f) => {
            let k = ((f.width as f32 - 2.0 * f.margin) / b.width()).min((f.height as f32 - 2.0 * f.margin) / b.height());
            if !(k.is_finite() && k >= MIN_SCALE) {
                return Err(PreviewError::NoOutlines);
            }
            let dx = (f.width as f32 - b.width() * k) / 2.0 - b.left() * k;
            let dy = (f.height as f32 - b.height() * k) / 2.0 - b.top() * k;
            (f.width, f.height, k, dx, dy)
        }
    };
    if w > LINE_MAX_WIDTH || h > LINE_MAX_HEIGHT {
        return Err(bad("ảnh quá lớn, giảm cỡ chữ hoặc độ dài"));
    }
    let pm = fill(Some(&path), w, h, tiny_skia::Transform::from_row(k, 0.0, 0.0, k, dx, dy))?;
    let pixels: Vec<u8> = pm.data().chunks_exact(4).map(|p| 255 - p[3]).collect();
    if pixels.iter().all(|&v| v == 255) {
        return Err(PreviewError::NoOutlines);
    }
    let mut out = GrayLine { width: w, height: h, pixels, baseline: dy, missing: layout.missing };
    if opts.fit.is_none() {
        crop_to_ink(&mut out);
    }
    Ok(out)
}

/// Cắt bỏ hàng/cột trắng quanh mực (ảnh phải có mực).
fn crop_to_ink(g: &mut GrayLine) {
    let w = g.width as usize;
    let (mut x0, mut x1, mut y0, mut y1) = (w, 0, usize::MAX, 0);
    for (y, row) in g.pixels.chunks_exact(w).enumerate() {
        for (x, _) in row.iter().enumerate().filter(|(_, v)| **v != 255) {
            x0 = x0.min(x);
            x1 = x1.max(x + 1);
            y0 = y0.min(y);
            y1 = y + 1;
        }
    }
    g.pixels = g.pixels.chunks_exact(w).skip(y0).take(y1 - y0).flat_map(|r| r[x0..x1].iter().copied()).collect();
    g.width = (x1 - x0) as u32;
    g.height = (y1 - y0) as u32;
    g.baseline -= y0 as f32;
}

/// PNG xám 8-bit (nền trắng).
pub fn encode_gray_png(g: &GrayLine) -> Result<Vec<u8>, PreviewError> {
    encode(&g.pixels, g.width, g.height, png::ColorType::Grayscale)
}
