mod common;
use common::*;
use fontatlas_core::FontFile;
use fontatlas_preview::MISSING_ALPHA;
use fontatlas_preview::*;

/// Giải mã PNG GrayscaleAlpha → (w, h, kênh alpha).
fn alpha(r: &Rendered) -> (u32, u32, Vec<u8>) {
    let dec = png::Decoder::new(std::io::Cursor::new(&r.png));
    let mut rd = dec.read_info().unwrap();
    let mut buf = vec![0; rd.output_buffer_size().unwrap()];
    let info = rd.next_frame(&mut buf).unwrap();
    assert_eq!(info.color_type, png::ColorType::GrayscaleAlpha);
    assert_eq!(info.bit_depth, png::BitDepth::Eight);
    (info.width, info.height, buf[..info.buffer_size()].chunks(2).map(|p| p[1]).collect())
}
fn render(path: &std::path::Path, idx: u32, text: &str, px: u32) -> Rendered {
    let f = file(path);
    let faces = f.faces().unwrap();
    render_face(&faces[idx as usize], text, px).unwrap()
}

#[test]
fn png_has_bucket_size_and_ink() {
    for px in PX_BUCKETS {
        let r = render(&core_fixture("open_sans.ttf"), 0, DEFAULT_SAMPLE, px);
        let (w, h, a) = alpha(&r);
        assert_eq!((w, h), canvas_size(px));
        assert_eq!((r.width, r.height), (w, h));
        assert!(a.iter().any(|&v| v > 128), "phải có mực ở px {px}");
        assert_eq!(r.source, TextSource::Requested);
    }
}

#[test]
fn stacked_marks_are_not_clipped() {
    let r = render(&core_fixture("open_sans.ttf"), 0, "ỖẪẬ Ấp", 48);
    let (w, h, a) = alpha(&r);
    let row = |y: u32| &a[(y * w) as usize..((y + 1) * w) as usize];
    for y in [0, 1, h - 2, h - 1] {
        assert!(row(y).iter().all(|&v| v == 0), "hàng {y} phải trống (không cắt mép)");
    }
    assert!(a.iter().any(|&v| v > 128));
}

#[test]
fn ttc_face_one_matches_standalone() {
    let ttc = render(&fixture("pair.ttc"), 1, DEFAULT_SAMPLE, 48);
    let solo = render(&core_fixture("playfair_display.ttf"), 0, DEFAULT_SAMPLE, 48);
    let face0 = render(&fixture("pair.ttc"), 0, DEFAULT_SAMPLE, 48);
    assert_eq!(alpha(&ttc).2, alpha(&solo).2, "face 1 trong TTC phải vẽ đúng Playfair");
    assert_ne!(alpha(&ttc).2, alpha(&face0).2, "face 0 và face 1 phải khác nhau");
}

#[test]
fn missing_glyphs_fall_back_not_blank() {
    let r = render(&core_fixture("open_sans.ttf"), 0, "漢字かな", 48);
    assert_eq!((r.source, r.text.as_str()), (TextSource::LatinFallback, LATIN_FALLBACK));
    assert!(alpha(&r).2.iter().any(|&v| v > 128));
}

#[test]
fn few_missing_glyphs_are_drawn_gray_not_blank() {
    // DM Serif Display không có ữ: giữ chữ yêu cầu, ữ vẽ xám (alpha MISSING_ALPHA), phần còn lại đặc.
    let r = render(&core_fixture("dm_serif_display.ttf"), 0, "Chữ", 64);
    assert_eq!((r.source, r.text.as_str()), (TextSource::Requested, "Chữ"));
    let (_, _, a) = alpha(&r);
    let gray = a.iter().filter(|&&v| v == MISSING_ALPHA).count();
    assert!(gray > 40, "phải có pixel xám cho ữ: {gray}");
    assert!(a.iter().any(|&v| v > 200), "chữ có sẵn vẫn đặc");
    // Cùng chữ mà font có đủ glyph thì không có vùng xám.
    let full = render(&core_fixture("roboto.ttf"), 0, "Chữ", 64);
    let (_, _, b) = alpha(&full);
    assert_eq!(b.iter().filter(|&&v| v == MISSING_ALPHA).count(), 0);
}

#[test]
fn mostly_missing_text_still_falls_back_to_latin() {
    // Quá nửa ký tự thiếu → vẫn đổi sang chữ Latin như trước, không vẽ xám.
    let r = render(&core_fixture("open_sans.ttf"), 0, "漢字ab", 48);
    assert_eq!(r.source, TextSource::LatinFallback);
}

#[test]
fn cmap_sample_skips_controls_spaces_and_pua() {
    let f = file(&core_fixture("roboto.ttf"));
    let faces = f.faces().unwrap();
    let s = cmap_sample(faces[0].font());
    assert_eq!(s.chars().count(), CMAP_SAMPLE_CHARS);
    assert!(s.chars().all(|c| !c.is_control() && !c.is_whitespace() && !('\u{E000}'..='\u{F8FF}').contains(&c)), "{s:?}");
}

#[test]
fn long_text_is_truncated_without_partial_glyph() {
    let r = render(&core_fixture("roboto.ttf"), 0, &"W".repeat(60), 48);
    assert!(r.truncated);
    let (w, _, a) = alpha(&r);
    assert!(a.chunks(w as usize).all(|row| row[w as usize - 1] == 0), "vùng đệm phải không có mực");
}

#[test]
fn no_outline_font_is_no_outlines() {
    let raw = std::fs::read(core_fixture("roboto.ttf")).unwrap();
    let raw = rename_table(rename_table(raw, b"glyf", b"glyX"), b"loca", b"locX");
    let f = FontFile::from_bytes(raw).unwrap();
    let faces = f.faces().unwrap();
    let e = render_face(&faces[0], DEFAULT_SAMPLE, 48).unwrap_err();
    assert_eq!((e.code(), e.http_status()), ("no_outlines", 422));
}

#[test]
fn bad_size_rejected_before_render() {
    let f = file(&core_fixture("roboto.ttf"));
    let faces = f.faces().unwrap();
    assert_eq!(render_face(&faces[0], "A", 50).unwrap_err().code(), "bad_size");
}

#[test]
#[ignore = "hiệu năng: cargo test -p fontatlas-preview --release --test render -- --ignored --nocapture"]
fn render_under_1ms_per_face() {
    let files: Vec<FontFile> = ["roboto.ttf", "open_sans.ttf", "playfair_display.ttf", "libre_baskerville.ttf", "source_code_pro.ttf"]
        .iter().map(|n| file(&core_fixture(n))).collect();
    let faces: Vec<_> = files.iter().map(|f| f.faces().unwrap().remove(0)).collect();
    let n = 200;
    let t = std::time::Instant::now();
    for _ in 0..n {
        for f in &faces { render_face(f, DEFAULT_SAMPLE, 48).unwrap(); }
    }
    let per = t.elapsed().as_secs_f64() * 1e3 / (n * faces.len()) as f64;
    eprintln!("render_face: {per:.3} ms/face (đơn luồng)");
    assert!(per <= 1.0, "spec 7.1: ~0,67 ms, ngưỡng 1 ms");
}

#[test]
fn width_bucket_widens_canvas_keeps_height_and_ink_in_place() {
    let f = file(&core_fixture("open_sans.ttf"));
    let faces = f.faces().unwrap();
    let base = render_face(&faces[0], "Hamburgefonts " , 48).unwrap();
    let long = "Hamburgefonts Ăn phở Hamburgefonts Ăn phở Hamburgefonts Ăn phở";
    let mut last_inked = 0;
    for w in W_BUCKETS {
        let r = render_face_w(&faces[0], long, 48, w).unwrap();
        assert_eq!((r.width, r.height), canvas_size_w(48, w));
        assert_eq!(r.height, base.height);
        let (cw, ch, a) = alpha(&r);
        let right = (0..cw).rev().find(|&x| (0..ch).any(|y| a[(y * cw + x) as usize] > 128)).unwrap();
        assert!(right > last_inked, "bậc w={w}: chữ phải dài thêm (right {right} <= {last_inked})");
        last_inked = right;
        assert!(right < cw, "không tràn canvas");
    }
    assert_eq!(render_face_w(&faces[0], "A", 48, 25).unwrap_err().code(), "bad_request");
}

#[test]
fn default_sample_extends_only_when_wide_and_only_for_the_default_text() {
    let f = file(&core_fixture("open_sans.ttf"));
    let faces = f.faces().unwrap();
    let right = |r: &Rendered| {
        let (cw, ch, a) = alpha(r);
        (0..cw).rev().find(|&x| (0..ch).any(|y| a[(y * cw + x) as usize] > 128)).unwrap()
    };
    let r10 = render_face_w(&faces[0], DEFAULT_SAMPLE, 48, 10).unwrap();
    assert_eq!(r10.text, DEFAULT_SAMPLE, "bậc 1x giữ chữ mặc định như cũ");
    assert_eq!(r10.png, render_face(&faces[0], DEFAULT_SAMPLE, 48).unwrap().png);
    let mut prev = right(&r10);
    for w in [15, 20, 30] {
        let r = render_face_w(&faces[0], DEFAULT_SAMPLE, 48, w).unwrap();
        assert!(r.text.starts_with(DEFAULT_SAMPLE) && r.text.chars().count() > DEFAULT_SAMPLE.chars().count(), "w={w}: chữ kéo dài");
        let (cw, _) = canvas_size_w(48, w);
        let x = right(&r);
        assert!(x > prev, "w={w}: chữ dài hơn bậc trước ({x} <= {prev})");
        // phủ tới mép: còn trống không quá ~ nửa chiều cao chữ (một glyph rộng nhất) so với mép phải
        assert!(cw - x < 48 * 2, "w={w}: chữ phải gần mép phải (còn trống {} px)", cw - x);
        prev = x;
    }
    // chữ người gõ không bị kéo dài, kể cả đúng bằng chữ mặc định + khoảng trắng ngoài (đã chuẩn hoá) vẫn là mặc định; chữ khác thì giữ nguyên
    let typed = render_face_w(&faces[0], "Ăn phở", 48, 30).unwrap();
    assert_eq!(typed.text, "Ăn phở");
}

#[test]
fn long_typed_text_reaches_the_right_edge_at_the_widest_bucket() {
    let f = file(&core_fixture("open_sans.ttf"));
    let faces = f.faces().unwrap();
    let para = "Typography gives language a visible form. Chữ rõ ràng giúp người đọc đi xa hơn.";
    assert!(para.chars().count() > MAX_TEXT_CHARS);
    let r = render_face_w(&faces[0], para, 48, 30).unwrap();
    assert!(r.text.chars().count() > MAX_TEXT_CHARS, "bậc rộng không cắt ở 64 ký tự");
    let (cw, ch, a) = alpha(&r);
    let x = (0..cw).rev().find(|&x| (0..ch).any(|y| a[(y * cw + x) as usize] > 128)).unwrap();
    assert!(cw - x < 48 * 2, "chữ gõ dài phải chạm gần mép phải (còn trống {} px)", cw - x);
    // bậc 1x vẫn cắt ở 64 ký tự như cũ
    assert!(render_face_w(&faces[0], para, 48, 10).unwrap().text.chars().count() <= MAX_TEXT_CHARS);
}

#[test]
fn line_metrics_match_the_drawn_cap_top_and_baseline() {
    let f = file(&core_fixture("open_sans.ttf"));
    let faces = f.faces().unwrap();
    for px in PX_BUCKETS {
        for w in [10, 30] {
            let r = render_face_w(&faces[0], "HEH", px, w).unwrap();
            let m = r.metrics.unwrap();
            assert_eq!(png_metrics(&r.png), Some(LineMetrics { baseline: (m.baseline * 1e5).round() / 1e5, cap_top: (m.cap_top * 1e5).round() / 1e5 }));
            assert!(0.0 < m.cap_top && m.cap_top < m.baseline && m.baseline < 1.0, "px {px}: {m:?}");
            let (cw, ch, a) = alpha(&r);
            let rows: Vec<u32> = (0..ch).filter(|&y| (0..cw).any(|x| a[(y * cw + x) as usize] > 128)).collect();
            let (top, bottom) = (*rows.first().unwrap() as f32, *rows.last().unwrap() as f32 + 1.0);
            let h = ch as f32;
            assert!((top - m.cap_top * h).abs() <= 1.5, "px {px} w {w}: đỉnh H vẽ ở {top}, số đo {}", m.cap_top * h);
            assert!((bottom - m.baseline * h).abs() <= 1.5, "px {px} w {w}: chân H vẽ ở {bottom}, số đo {}", m.baseline * h);
        }
    }
    // chữ có dấu chồng làm co k: số đo vẫn bám theo mực thật của H
    let r = render_face_w(&faces[0], "ỖẪẬ H", 48, 10).unwrap();
    assert!(r.metrics.unwrap().cap_top > 0.0);
    // render_specimen không có số đo
    assert!(render_specimen(&faces[0], "Hamburg", 32).unwrap().metrics.is_none());
}
