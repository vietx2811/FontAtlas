//! Khung gold anatomy2. CHỈ chạy trên fixture / Google Fonts, không dùng thư viện font thật của người dùng.
//!
//! `traits_gold export <thư-mục-font> <thư-mục-ra> [salt]` (salt khác → thứ tự phiếu khác) → predictions.csv và labels.csv (phiếu trống, xáo thứ tự, KHÔNG lộ số đo máy)
//! kèm img/NNNNN.png vẽ glyph cần nhìn cho từng dòng phiếu (cột image trống khi font không có chữ).
//! `traits_gold score <predictions.csv> <labels.csv>` → bảng theo đặc trưng.
//! `traits_gold apex-sheet <thư-mục-font> <danh-sách-file.txt> <thư-mục-ra> [salt]` → phiếu hình đỉnh A/M/V/W: ảnh crop đỉnh 512 px/em có vạch mốc (labels.csv + img/), không lộ số đo máy.
use std::collections::HashMap;
use std::error::Error;
use std::path::{Path, PathBuf};

use fontatlas_core::anatomy2::measure_traits_for;
use fontatlas_core::{FontFile, analyze_path, pairing};
use fontatlas_eval::trait_gold::{CATEGORICAL, PAGE_CELLS, apex_crop, contact_page, letter_image, sample_image, score, wilson_low};
use fontatlas_preview::encode_gray_png;

fn fonts(dir: &Path, out: &mut Vec<PathBuf>) -> std::io::Result<()> {
    for e in std::fs::read_dir(dir)? {
        let p = e?.path();
        if p.is_dir() {
            fonts(&p, out)?;
        } else if p.extension().and_then(|x| x.to_str()).is_some_and(|x| x.eq_ignore_ascii_case("ttf") || x.eq_ignore_ascii_case("otf")) {
            out.push(p);
        }
    }
    Ok(())
}

fn export(dir: &Path, out: &Path, salt: &str) -> Result<(), Box<dyn Error>> {
    let mut files = Vec::new();
    fonts(dir, &mut files)?;
    files.sort();
    std::fs::create_dir_all(out)?;
    let mut pred = csv::Writer::from_path(out.join("predictions.csv"))?;
    pred.write_record(["file", "face_index", "trait_id", "code", "num", "reason"])?;
    let mut sheet: Vec<(String, [String; 3], Option<Vec<u8>>)> = Vec::new();
    for path in files {
        let (Ok(report), Ok(file)) = (analyze_path(&path), FontFile::open(&path)) else { continue };
        let Ok(faces) = file.faces() else { continue };
        let name = path.strip_prefix(dir).unwrap_or(&path).display().to_string();
        for (face, r) in faces.iter().zip(&report.faces) {
            let class = pairing::traits_from_face(r).map(|t| t.eff()).unwrap_or(fontatlas_core::classify::Class::Uncertain);
            let index = face.index().to_string();
            for t in measure_traits_for(face.font(), class) {
                let num = t.num.map(|v| v.to_string()).unwrap_or_default();
                pred.write_record([&name, &index, t.id, t.code.unwrap_or(""), &num, t.reason.unwrap_or("")])?;
                if CATEGORICAL.contains(&t.id) {
                    let order = blake3::hash(format!("{salt}{name}|{index}|{}", t.id).as_bytes()).to_hex().to_string();
                    let png = sample_image(face, t.id).and_then(|g| encode_gray_png(&g).ok());
                    sheet.push((order, [name.clone(), index.clone(), t.id.to_string()], png));
                }
            }
        }
    }
    pred.flush()?;
    sheet.sort();
    let mut labels = csv::Writer::from_path(out.join("labels.csv"))?;
    labels.write_record(["file", "face_index", "trait_id", "label", "image"])?;
    std::fs::create_dir_all(out.join("img"))?;
    for (n, (_, [f, i, t], png)) in sheet.into_iter().enumerate() {
        let image = match png {
            Some(bytes) => {
                let image = format!("img/{:05}.png", n + 1);
                std::fs::write(out.join(&image), bytes)?;
                image
            }
            None => String::new(),
        };
        labels.write_record([f.as_str(), &i, &t, "", &image])?;
    }
    labels.flush()?;
    Ok(())
}

/// Phiếu hình đỉnh: mỗi file (face 0) × A, M, V, W một ảnh crop. `list`: mỗi dòng một tên file trong `dir`.
fn apex_sheet(dir: &Path, list: &Path, out: &Path, salt: &str) -> Result<(), Box<dyn Error>> {
    let names: Vec<String> = std::fs::read_to_string(list)?.lines().map(str::trim).filter(|l| !l.is_empty()).map(String::from).collect();
    let mut sheet: Vec<(String, [String; 3], Option<Vec<u8>>)> = Vec::new();
    for name in names {
        let Ok(file) = FontFile::open(&dir.join(&name)) else { continue };
        let Ok(faces) = file.faces() else { continue };
        let Some(face) = faces.first() else { continue };
        for (id, ch, top) in [("apex_a", 'A', true), ("apex_m", 'M', true), ("apex_v", 'V', false), ("apex_w", 'W', false)] {
            let order = blake3::hash(format!("{salt}{name}|0|{id}").as_bytes()).to_hex().to_string();
            let png = apex_crop(face, ch, top).and_then(|g| encode_gray_png(&g).ok());
            sheet.push((order, [name.clone(), "0".into(), id.into()], png));
        }
    }
    sheet.sort();
    std::fs::create_dir_all(out.join("img"))?;
    let mut labels = csv::Writer::from_path(out.join("labels.csv"))?;
    labels.write_record(["file", "face_index", "trait_id", "label", "image"])?;
    for (n, (_, [f, i, t], png)) in sheet.into_iter().enumerate() {
        let image = match png {
            Some(bytes) => {
                let image = format!("img/{:05}.png", n + 1);
                std::fs::write(out.join(&image), bytes)?;
                image
            }
            None => String::new(),
        };
        labels.write_record([f.as_str(), &i, &t, "", &image])?;
    }
    labels.flush()?;
    Ok(())
}

const STOREY: &[(&str, char)] = &[("a_storey", 'a'), ("g_storey", 'g')];
const TAILS: &[(&str, char)] = &[("q_tail", 'Q'), ("r_leg", 'R'), ("y_tail", 'y')];

/// Phiếu chấm một-chữ-một-đặc-trưng cho các file trong `list` (face 0): predictions.csv (số máy, KHÔNG đưa người chấm) +
/// labels.csv + img/ + pages/. Đặc trưng chưa có bộ dò vẫn ra phiếu (dự đoán trống).
fn letter_sheet(letters: &[(&str, char)], dir: &Path, list: &Path, out: &Path, salt: &str) -> Result<(), Box<dyn Error>> {
    std::fs::create_dir_all(out.join("img"))?;
    let mut pred = csv::Writer::from_path(out.join("predictions.csv"))?;
    pred.write_record(["file", "face_index", "trait_id", "code", "num", "reason"])?;
    let mut sheet: Vec<(String, [String; 2], Option<fontatlas_preview::GrayLine>)> = Vec::new();
    for name in std::fs::read_to_string(list)?.lines().map(str::trim).filter(|l| !l.is_empty()) {
        let path = dir.join(name);
        let (Ok(report), Ok(file)) = (analyze_path(&path), FontFile::open(&path)) else { continue };
        let Ok(faces) = file.faces() else { continue };
        let (Some(face), Some(r)) = (faces.first(), report.faces.first()) else { continue };
        let class = pairing::traits_from_face(r).map(|t| t.eff()).unwrap_or(fontatlas_core::classify::Class::Uncertain);
        let measured = measure_traits_for(face.font(), class);
        for &(id, ch) in letters {
            let t = measured.iter().find(|t| t.id == id);
            pred.write_record([name, "0", id, t.and_then(|t| t.code).unwrap_or(""), "", t.and_then(|t| t.reason).unwrap_or("")])?;
            let order = blake3::hash(format!("{salt}{name}|0|{id}").as_bytes()).to_hex().to_string();
            sheet.push((order, [name.to_string(), id.to_string()], letter_image(face, ch)));
        }
    }
    pred.flush()?;
    sheet.sort_by(|a, b| a.0.cmp(&b.0));
    let mut labels = csv::Writer::from_path(out.join("labels.csv"))?;
    labels.write_record(["file", "face_index", "trait_id", "label", "image"])?;
    for (n, (_, [f, t], g)) in sheet.iter().enumerate() {
        let image = match g {
            Some(g) => {
                let image = format!("img/{:05}.png", n + 1);
                std::fs::write(out.join(&image), encode_gray_png(g)?)?;
                image
            }
            None => String::new(),
        };
        labels.write_record([f.as_str(), "0", t, "", &image])?;
    }
    // trang ghép đánh số dòng (số vẽ bằng font fixture): người chấm xem ít ảnh hơn mà vẫn từng chữ một ô
    std::fs::create_dir_all(out.join("pages"))?;
    let digits = FontFile::open(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../fontatlas-core/tests/fixtures/roboto.ttf"))?;
    let digits = digits.faces()?;
    let numbers: Vec<_> = (1..=sheet.len())
        .map(|n| fontatlas_preview::render_text(&digits[0], &format!("#{n}"), 32.0, &Default::default()).ok())
        .collect();
    let cells: Vec<_> = sheet.iter().zip(&numbers).filter_map(|((_, _, g), n)| Some((g.as_ref()?, n.as_ref()))).collect();
    for (p, page) in cells.chunks(PAGE_CELLS).enumerate() {
        std::fs::write(out.join(format!("pages/{:02}.png", p + 1)), encode_gray_png(&contact_page(page))?)?;
    }
    labels.flush()?;
    Ok(())
}

/// Hồ sơ bề rộng đỉnh để chỉnh ngưỡng: file,letter,w0..w8 (÷ thân H). `list`: mỗi dòng một tên file.
fn apex_profile(dir: &Path, list: &Path) -> Result<(), Box<dyn Error>> {
    let mut w = csv::Writer::from_writer(std::io::stdout());
    let mut head = vec!["file".to_string(), "letter".to_string()];
    head.extend(fontatlas_core::anatomy2::APEX_DEPTHS.iter().map(|d| format!("w{}", (d * 10000.0).round())));
    head.extend(["flat_ext", "depth_half"].map(String::from));
    w.write_record(&head)?;
    for name in std::fs::read_to_string(list)?.lines().map(str::trim).filter(|l| !l.is_empty()) {
        let Ok(file) = FontFile::open(&dir.join(name)) else { continue };
        let Ok(faces) = file.faces() else { continue };
        let Some(face) = faces.first() else { continue };
        for l in ['A', 'M', 'V', 'W'] {
            let mut rec = vec![name.to_string(), l.to_string()];
            match fontatlas_core::anatomy2::apex_features(face.font(), l) {
                Some(f) => {
                    rec.extend(f.widths.iter().map(|x| format!("{x:.4}")));
                    rec.push(format!("{:.4}", f.flat_extent));
                    rec.push(f.depth_half.map(|d| format!("{d:.4}")).unwrap_or_default());
                }
                None => rec.extend(std::iter::repeat_n(String::new(), head.len() - 2)),
            }
            w.write_record(&rec)?;
        }
    }
    w.flush()?;
    Ok(())
}

fn report(pred: &Path, labels: &Path) -> Result<(), Box<dyn Error>> {
    let mut predicted: HashMap<(String, String, String), Option<String>> = HashMap::new();
    for r in csv::Reader::from_path(pred)?.records() {
        let r = r?;
        predicted.insert((r[0].into(), r[1].into(), r[2].into()), Some(r[3].to_string()).filter(|c| !c.is_empty()));
    }
    let mut rows = Vec::new();
    for r in csv::Reader::from_path(labels)?.records() {
        let r = r?;
        let key = (r[0].to_string(), r[1].to_string(), r[2].to_string());
        let p = predicted.get(&key).ok_or_else(|| format!("nhãn không khớp dòng dự đoán nào: {key:?}"))?.clone();
        rows.push((key.2, p, r[3].trim().to_string()));
    }
    println!("trait\tapplicable\tanswered%\taccuracy%\twilson_low%\tmin_recall%\tship\tper_class(đúng/mẫu)");
    for (id, s) in score(rows.iter().map(|(t, p, l)| (t.as_str(), p.as_deref(), l.as_str()))) {
        let classes: Vec<String> = s.per_class.iter().map(|(c, (ok, n))| format!("{c} {ok}/{n}")).collect();
        println!(
            "{id}\t{}\t{:.0}\t{:.0}\t{:.0}\t{:.0}\t{}\t{}",
            s.applicable,
            100.0 * s.answered_rate(),
            100.0 * s.accuracy(),
            100.0 * wilson_low(s.correct, s.answered),
            100.0 * s.min_recall(),
            if s.ships() { "yes" } else { "no" },
            classes.join(", ")
        );
    }
    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let a: Vec<PathBuf> = std::env::args_os().skip(1).map(PathBuf::from).collect();
    match (a.first().and_then(|x| x.to_str()), a.get(1), a.get(2)) {
        (Some("export"), Some(dir), Some(out)) => export(dir, out, a.get(3).and_then(|x| x.to_str()).unwrap_or("")),
        (Some("score"), Some(p), Some(l)) => report(p, l),
        (Some("apex-profile"), Some(dir), Some(list)) => apex_profile(dir, list),
        (Some("apex-sheet"), Some(dir), Some(list)) if a.len() >= 4 => apex_sheet(dir, list, &a[3], a.get(4).and_then(|x| x.to_str()).unwrap_or("")),
        (Some(cmd @ ("storey-sheet" | "tail-sheet")), Some(dir), Some(list)) if a.len() >= 4 => {
            let letters = if cmd == "storey-sheet" { STOREY } else { TAILS };
            letter_sheet(letters, dir, list, &a[3], a.get(4).and_then(|x| x.to_str()).unwrap_or(""))
        }
        _ => Err("dùng: traits_gold storey-sheet|tail-sheet <fonts> <list.txt> <out> [salt] | export <fonts> <out> [salt] | score <predictions.csv> <labels.csv> | apex-sheet <fonts> <list.txt> <out> [salt] | apex-profile <fonts> <list.txt>".into()),
    }
}
