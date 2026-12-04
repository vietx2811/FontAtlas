mod common;
use common::*;
use fontatlas_core::FontFile;
use fontatlas_preview::*;

fn draw(font: &str, text: &str, px: f32, opts: &LineOpts) -> Result<GrayLine, PreviewError> {
    let f = file(&core_fixture(font));
    render_text(&f.faces().unwrap()[0], text, px, opts)
}

fn inked(g: &GrayLine, x: u32, y: u32) -> bool {
    g.pixels[(y * g.width + x) as usize] != 255
}

#[test]
fn the_bitmap_hugs_the_ink_and_the_baseline_is_stable() {
    let o = LineOpts::default();
    let a = draw("roboto.ttf", "HH", 64.0, &o).unwrap();
    assert_eq!(a.pixels.len(), (a.width * a.height) as usize);
    assert!((0..a.width).any(|x| inked(&a, x, 0)) && (0..a.width).any(|x| inked(&a, x, a.height - 1)));
    assert!((0..a.height).any(|y| inked(&a, 0, y)) && (0..a.height).any(|y| inked(&a, a.width - 1, y)));
    assert!((a.baseline - a.height as f32).abs() <= 1.5, "H đứng trên baseline");
    // có chữ thòng thì ảnh cao hơn, nhưng khoảng baseline→đỉnh giữ nguyên
    let b = draw("roboto.ttf", "Hp", 64.0, &o).unwrap();
    assert!(b.height > a.height);
    assert!((a.baseline - b.baseline).abs() <= 1.0);
}

#[test]
fn missing_glyphs_are_counted_never_borrowed() {
    let o = LineOpts::default();
    let g = draw("roboto.ttf", "A \u{10FFFD}\u{4E00}", 32.0, &o).unwrap();
    assert_eq!(g.missing, 2);
    assert_eq!(g.pixels, draw("roboto.ttf", "A", 32.0, &o).unwrap().pixels);
    assert!(matches!(draw("roboto.ttf", "\u{4E00}", 32.0, &o), Err(PreviewError::NoOutlines)));
}

#[test]
fn length_and_size_are_bounded() {
    let o = LineOpts::default();
    for (t, px) in [("", 32.0), ("a\nb", 32.0), (&*"a".repeat(65), 32.0), ("a", 4.0), ("a", 600.0), ("a", f32::NAN)] {
        assert!(draw("roboto.ttf", t, px, &o).is_err(), "{t:?} {px}");
    }
    assert!(draw("roboto.ttf", &"W".repeat(64), 512.0, &o).is_err(), "ảnh quá rộng");
    let bad = LineOpts { fit: Some(FitBox { width: 224, height: 224, margin: 200.0 }), ..Default::default() };
    assert!(draw("roboto.ttf", "a", 0.0, &bad).is_err());
}

#[test]
fn fitting_centres_the_ink_inside_the_box() {
    let o = LineOpts { fit: Some(FitBox { width: 224, height: 224, margin: 12.0 }), ..Default::default() };
    let g = draw("roboto.ttf", "Hamburg", 0.0, &o).unwrap();
    assert_eq!((g.width, g.height), (224, 224));
    let xs: Vec<u32> = (0..224).filter(|&x| (0..224).any(|y| inked(&g, x, y))).collect();
    assert!((11..=13).contains(xs.first().unwrap()) && (210..=213).contains(xs.last().unwrap()));
    let png = encode_gray_png(&g).unwrap();
    assert_eq!(&png[1..4], b"PNG");
}

/// `cargo test --release -p fontatlas-preview --test line -- --ignored --nocapture`
#[test]
#[ignore = "đo tốc độ, chạy bản release"]
fn thousands_of_styles_render_fast() {
    use rayon::prelude::*;
    let fonts = ["roboto.ttf", "open_sans.ttf", "playfair_display.ttf", "dancing_script_vf.ttf", "source_code_pro.ttf"];
    let o = LineOpts { fit: Some(FitBox { width: 224, height: 224, margin: 12.0 }), ..Default::default() };
    let t = std::time::Instant::now();
    (0..3261).into_par_iter().for_each(|i| {
        let f = FontFile::open(&core_fixture(fonts[i % fonts.len()])).unwrap();
        render_text(&f.faces().unwrap()[0], "Hamburgefonts", 0.0, &o).unwrap();
    });
    println!("3261 kiểu: {:?}", t.elapsed());
    assert!(t.elapsed().as_secs_f32() < 3.0);
}

/// Giải mã PNG xám 8-bit → (w, h, điểm ảnh).
fn decode(png: &[u8]) -> (u32, u32, Vec<u8>) {
    let mut rd = png::Decoder::new(std::io::Cursor::new(png)).read_info().unwrap();
    let mut buf = vec![0; rd.output_buffer_size().unwrap()];
    let info = rd.next_frame(&mut buf).unwrap();
    assert_eq!((info.color_type, info.bit_depth), (png::ColorType::Grayscale, png::BitDepth::Eight));
    buf.truncate(info.buffer_size());
    (info.width, info.height, buf)
}

fn boxed(width: u32, height: u32, margin: f32) -> LineOpts {
    LineOpts { fit: Some(FitBox { width, height, margin }), ..Default::default() }
}

#[test]
fn the_png_holds_exactly_the_rendered_pixels() {
    let g = draw("roboto.ttf", "Ag", 48.0, &LineOpts::default()).unwrap();
    let (w, h, px) = decode(&encode_gray_png(&g).unwrap());
    assert_eq!((w, h, &px), (g.width, g.height, &g.pixels));
    assert!(px.iter().any(|&v| v < 64) && px.contains(&255));
}

#[test]
fn a_variation_location_changes_the_drawing() {
    use skrifa::MetadataProvider;
    let f = file(&core_fixture("dancing_script_vf.ttf"));
    let face = &f.faces().unwrap()[0];
    let location = face.font().axes().location([("wght", 700.0)]);
    let regular = render_text(face, "Hamburg", 64.0, &LineOpts::default()).unwrap();
    let bold = render_text(face, "Hamburg", 64.0, &LineOpts { location, ..Default::default() }).unwrap();
    let ink = |g: &GrayLine| g.pixels.iter().map(|&v| u64::from(255 - v)).sum::<u64>();
    assert!(ink(&bold) > ink(&regular) * 11 / 10, "{} {}", ink(&bold), ink(&regular));
}

#[test]
fn format_characters_neither_count_as_missing_nor_take_space() {
    let o = LineOpts::default();
    let plain = draw("roboto.ttf", "AV", 48.0, &o).unwrap();
    let g = draw("roboto.ttf", "\u{FEFF}A\u{200D}\u{200C}\u{FE0F}\u{00AD}\u{200E}V\u{E0100}", 48.0, &o).unwrap();
    assert_eq!((g.missing, &g.pixels), (0, &plain.pixels));
}

#[test]
fn length_is_checked_before_and_after_normalisation() {
    let o = LineOpts::default();
    // 64 ký tự tiếng Việt viết rời vẫn là 64 ký tự sau NFC
    assert!(draw("roboto.ttf", &"a\u{0301}".repeat(64), 16.0, &o).is_ok());
    for t in ["a".repeat(100_000), "\u{200D}".repeat(100_000)] {
        assert!(matches!(draw("roboto.ttf", &t, 16.0, &o), Err(PreviewError::BadRequest(_))));
    }
}

#[test]
fn fit_never_returns_a_blank_or_degenerate_box() {
    // không có mực
    assert!(matches!(draw("roboto.ttf", "   ", 0.0, &boxed(100, 100, 4.0)), Err(PreviewError::NoOutlines)));
    // khung còn lại quá nhỏ: co về gần 0 hoặc trắng toàn bộ
    let long = "W".repeat(64);
    assert!(draw("roboto.ttf", &long, 0.0, &boxed(100, 100, 49.9999)).is_err());
    for m in [f32::NAN, f32::INFINITY, -1.0, 50.0] {
        assert!(draw("roboto.ttf", "a", 0.0, &boxed(100, 100, m)).is_err(), "{m}");
    }
    assert!(draw("roboto.ttf", "a", 0.0, &boxed(0, 100, 0.0)).is_err());
    assert!(draw("roboto.ttf", "a", 0.0, &boxed(100, 100_000, 0.0)).is_err());
}

#[test]
fn fit_uses_the_curve_bounds_not_the_control_points() {
    // "O" toàn đường cong: mực phải chạm đúng lề trên và dưới
    let g = draw("playfair_display.ttf", "O", 0.0, &boxed(400, 400, 20.0)).unwrap();
    let rows: Vec<u32> = (0..400).filter(|&y| (0..400).any(|x| inked(&g, x, y))).collect();
    assert!((19..=21).contains(rows.first().unwrap()) && (378..=380).contains(rows.last().unwrap()), "{:?} {:?}", rows.first(), rows.last());
}
