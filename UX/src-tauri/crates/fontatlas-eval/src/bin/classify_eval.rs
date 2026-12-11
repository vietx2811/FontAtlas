//! classify_eval --gf <google-fonts> --tags <families.csv> [--split tune|test|all] [--out <md>]
//! classify_eval --gf <google-fonts> --taxonomy-v2 <taxonomy_v2_labels.csv> [--split tune|test|all] [--dump <csv>] [--out <md>]
//!   (bảng nhãn taxonomy v2; --gf là thư mục do docs/team/eval/taxonomy_v2/fetch_fonts.sh tải hoặc bản google/fonts đầy đủ)
//! Phân loại mặt Regular của từng họ GF bằng `fontatlas_core::classify`, so với ground truth (tag ≥ 50 + category).
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use fontatlas_core::classify::{Class, ClassifyInput, classify};
use fontatlas_eval::classify_gt::{Truth, load_tags, truth};
use rayon::prelude::*;

struct Fam {
    name: String,
    category: String,
    /// (style, weight, file) của mọi mặt trong METADATA.pb.
    faces: Vec<(String, u32, PathBuf)>,
    /// Mặt đại diện Regular (400 normal, hoặc normal đầu tiên, hoặc mặt đầu).
    regular: usize,
}

/// Nhóm style của một mặt (để báo số theo từng nhóm).
fn style_group(style: &str, weight: u32, file: &Path) -> &'static str {
    let f = file.file_name().and_then(|n| n.to_str()).unwrap_or("").to_lowercase();
    if ["condensed", "narrow", "compressed", "extended", "expanded", "wide"].iter().any(|k| f.contains(k)) {
        "width (condensed/extended)"
    } else if style == "italic" {
        "italic"
    } else if weight < 400 {
        "light/thin"
    } else if weight == 400 {
        "regular"
    } else if weight < 700 {
        "medium/semibold"
    } else if weight == 700 {
        "bold"
    } else {
        "black/heavy"
    }
}

fn field(block: &str, key: &str) -> Option<String> {
    block.lines().find_map(|l| l.trim().strip_prefix(&format!("{key}:")).map(|v| v.trim().trim_matches('"').to_string()))
}

/// Chọn file của mặt normal weight 400 (hoặc normal đầu tiên, hoặc đầu tiên).
fn read_family(dir: &Path) -> Option<Fam> {
    let pb = std::fs::read_to_string(dir.join("METADATA.pb")).ok()?;
    let name = field(&pb, "name")?;
    let category = pb.lines().find_map(|l| l.strip_prefix("category:").map(|v| v.trim().trim_matches('"').to_string()))?;
    let mut faces: Vec<(String, u32, String)> = Vec::new();
    for b in pb.split("fonts {").skip(1) {
        let b = b.split('}').next().unwrap_or("");
        let (Some(style), Some(w), Some(f)) = (field(b, "style"), field(b, "weight"), field(b, "filename")) else { continue };
        faces.push((style, w.parse().unwrap_or(400), f));
    }
    let pick = faces.iter().position(|f| f.0 == "normal" && f.1 == 400).or_else(|| faces.iter().position(|f| f.0 == "normal")).or((!faces.is_empty()).then_some(0))?;
    let faces: Vec<(String, u32, PathBuf)> = faces.into_iter().map(|(st, w, f)| (st, w, dir.join(f))).filter(|f| f.2.exists()).collect();
    let regular = faces.iter().position(|f| f.2.exists()).map(|_| pick.min(faces.len().saturating_sub(1)))?;
    (!faces.is_empty()).then_some(Fam { name, category, faces, regular })
}

fn main() {
    let mut a = std::env::args().skip(1);
    let (mut gf, mut tags, mut split, mut out, mut dump) = (None, None, "all".to_string(), None, None);
    let mut taxonomy_v2: Option<String> = None;
    let mut all_faces = false;
    let mut time_n = 0usize;
    while let Some(k) = a.next() {
        match k.as_str() {
            "--gf" => gf = a.next(),
            "--tags" => tags = a.next(),
            "--split" => split = a.next().unwrap_or_default(),
            "--out" => out = a.next(),
            "--dump" => dump = a.next(),
            "--taxonomy-v2" => taxonomy_v2 = a.next(),
            "--faces" => all_faces = a.next().as_deref() == Some("all"),
            "--time" => time_n = a.next().and_then(|v| v.parse().ok()).unwrap_or(0),
            _ => {}
        }
    }
    if let (Some(labels), Some(gf)) = (&taxonomy_v2, &gf) {
        run_taxonomy_v2(Path::new(labels), Path::new(gf), &split, dump.as_deref(), out.as_deref());
        return;
    }
    let (Some(gf), Some(tags)) = (gf, tags) else {
        eprintln!("dùng: classify_eval --gf <google-fonts> --tags <families.csv> [--split tune|test|all] [--out md]");
        std::process::exit(2);
    };
    let tagmap = load_tags(&std::fs::read_to_string(&tags).expect("đọc families.csv"));
    let mut fams = Vec::new();
    for lic in ["ofl", "apache", "ufl"] {
        if let Ok(rd) = std::fs::read_dir(Path::new(&gf).join(lic)) {
            fams.extend(rd.flatten().filter_map(|e| read_family(&e.path())));
        }
    }
    fams.retain(|f| split == "all" || fontatlas_embed::family_split(&f.name) == split);
    if time_n > 0 {
        time_overhead(&fams, time_n);
        return;
    }
    // mỗi phần tử = một mặt cần phân loại: (họ, tên nhóm style, file)
    let jobs: Vec<(&Fam, &'static str, &Path)> = fams
        .iter()
        .flat_map(|f| {
            if all_faces {
                f.faces.iter().map(|(st, w, p)| (f, style_group(st, *w, p), p.as_path())).collect::<Vec<_>>()
            } else {
                let (st, w, p) = &f.faces[f.regular];
                vec![(f, style_group(st, *w, p), p.as_path())]
            }
        })
        .collect();
    let results: Vec<(String, Truth, fontatlas_core::classify::Classification, ClassifyInput, &'static str)> = jobs
        .par_iter()
        .filter_map(|(f, grp, file)| {
            let gt = truth(&f.category, tagmap.get(&f.name).map(Vec::as_slice).unwrap_or(&[]))?;
            let r = fontatlas_core::analyze_path(file).ok()?;
            let face = r.faces.first()?;
            let inp = ClassifyInput::from_json(&serde_json::to_value(&face.metadata).ok()?, &serde_json::to_value(&face.anatomy).ok()?);
            let mut row = format!("{},{},{}", f.name.replace(',', " "), gt.primary.label(), gt.sub.iter().next().copied().unwrap_or(""));
            let m = &inp.m;
            for x in [m.serif_foot, m.contrast, m.stress_abs, m.slant_abs, m.aperture, m.width, m.width_cv, m.spacing, m.stem, m.x_height_em, m.a_storeys, m.g_storeys, m.connect, m.bounce, m.terminal, m.aperture_e, m.counter, m.serif_flare, m.serif_head, m.contrast_h] {
                row.push_str(&format!(",{}", x.map_or(String::new(), |v| format!("{v:.4}"))));
            }
            let md = serde_json::to_value(&face.metadata).ok()?;
            row.push_str(&format!(",{},{},{},{}", md["panose"][0], md["family_class"][0], md["is_fixed_pitch"], gt.accept.iter().map(|c| c.label()).collect::<Vec<_>>().join("|")));
            let c = classify(&inp);
            let sc = |k: Class| c.signals.iter().filter(|s| s.vote == Some(k)).map(|s| s.weight).sum::<f32>();
            let ev: f32 = c.signals.iter().filter(|s| s.vote.is_none()).map(|s| s.weight).sum();
            row.push_str(&format!(",{},{},{:.3},{:.2},{:.2},{:.2},{:.2},{:.2},{},{}", c.class.label(), c.subclass.clone().unwrap_or_default(), c.confidence, sc(Class::Serif), sc(Class::Sans), sc(Class::Script), ev, sc(Class::Mono), fontatlas_embed::family_split(&f.name), gt.sub.iter().next().copied().unwrap_or("")));
            Some((row, gt, c, inp, *grp))
        })
        .collect();
    if let Some(d) = &dump {
        let mut rows: Vec<&str> = results.iter().map(|r| r.0.as_str()).collect();
        rows.sort();
        std::fs::write(d, format!("name,gt,gtsub,serif_foot,contrast,stress,slant,aperture,width,width_cv,spacing,stem,xh,a_st,g_st,connect,bounce,terminal,aperture_e,counter,flare,head,ch,panose0,sfc,fixed,accept,pred,predsub,conf,s_serif,s_sans,s_script,s_display,s_mono,split,gtsub2\n{}\n", rows.join("\n"))).expect("ghi dump");
    }
    let mut md = String::new();
    // họ DISPLAY không có tag hình dáng: chỉ dùng cho bảng usage/traits, không vào bảng class
    let all_results = results;
    let results: Vec<_> = all_results.iter().filter(|r| !r.1.shape_unknown).cloned().collect();
    let n = results.len();
    let (mut ok, mut unc, mut wrong) = (0, 0, 0);
    let mut cm: BTreeMap<(&str, &str), usize> = BTreeMap::new();
    let mut wrong_list = Vec::new();
    for (name, gt, c, _, _) in &results {
        let pred = c.class;
        *cm.entry((gt.primary.label(), pred.label())).or_default() += 1;
        if pred == Class::Uncertain {
            unc += 1;
        } else if gt.accept.contains(&pred) {
            ok += 1;
        } else {
            wrong += 1;
            wrong_list.push(format!("{name}: GT {:?} → {}", gt.primary.label(), pred.label()));
        }
    }
    let pct = |x: usize, d: usize| if d == 0 { 0.0 } else { 100.0 * x as f64 / d as f64 };
    md.push_str(&format!(
        "## Class — tập `{split}` ({n} họ có đáp án)\n\n| đúng | Uncertain | sai | đúng/tổng | đúng/đã gán |\n|---|---|---|---|---|\n| {ok} | {unc} | {wrong} | {:.1}% | {:.1}% |\n\n",
        pct(ok, n),
        pct(ok, ok + wrong)
    ));
    let preds = ["Serif", "Sans", "Mono", "Script", "Blackletter", "Symbol", "Uncertain"];
    md.push_str("Hàng = đáp án (primary), cột = dự đoán.\n\n| GT \\ dự đoán |");
    for p in preds {
        md.push_str(&format!(" {p} |"));
    }
    md.push_str("\n|---|");
    md.push_str(&"---|".repeat(preds.len()));
    md.push('\n');
    for g in ["Serif", "Sans", "Mono", "Script", "Blackletter"] {
        md.push_str(&format!("| {g} |"));
        for p in preds {
            md.push_str(&format!(" {} |", cm.get(&(g, p)).copied().unwrap_or(0)));
        }
        md.push('\n');
    }
    // "Có lẽ là": Uncertain nhưng candidate ≥ LIKELY_MIN — đo riêng, không tính vào precision đã gán
    {
        let lk: Vec<_> = results.iter().filter(|(_, _, c, _, _)| c.likely().is_some()).collect();
        let good = lk.iter().filter(|(_, gt, c, _, _)| gt.accept.contains(&c.likely().unwrap())).count();
        let mut by: BTreeMap<&str, (usize, usize)> = BTreeMap::new();
        for (_, gt, c, _, _) in &lk {
            let l = c.likely().unwrap();
            let e = by.entry(l.label()).or_default();
            e.0 += 1;
            e.1 += gt.accept.contains(&l) as usize;
        }
        md.push_str(&format!("\n## \"Có lẽ là\" (Uncertain, candidate ≥ {:.2}): {} họ, đúng {} ({:.1}%)\n\n| lớp | số họ | đúng |\n|---|---|---|\n", fontatlas_core::classify::LIKELY_MIN, lk.len(), good, pct(good, lk.len())));
        for (k, (n, g)) in &by {
            md.push_str(&format!("| {k} | {n} | {g} |\n"));
        }
        md.push_str("\n| ngưỡng độ chắc của candidate | số họ Uncertain | đúng | precision | Sans đúng/tổng | Script đúng/tổng | Serif đúng/tổng |\n|---|---|---|---|---|---|---|\n");
        for th in [0.70f32, 0.75, 0.80, 0.85, 0.88] {
            let sel: Vec<_> = results.iter().filter(|(_, _, c, _, _)| c.class == Class::Uncertain && c.candidate.is_some() && c.confidence >= th).collect();
            let ok = |c: &fontatlas_core::classify::Classification, gt: &Truth| gt.accept.contains(&c.candidate.unwrap());
            let per = |k: Class| {
                let x: Vec<_> = sel.iter().filter(|(_, _, c, _, _)| c.candidate == Some(k)).collect();
                format!("{}/{}", x.iter().filter(|(_, gt, c, _, _)| ok(c, gt)).count(), x.len())
            };
            let g = sel.iter().filter(|(_, gt, c, _, _)| ok(c, gt)).count();
            md.push_str(&format!("| {th:.2} | {} | {g} | {:.1}% | {} | {} | {} |\n", sel.len(), pct(g, sel.len()), per(Class::Sans), per(Class::Script), per(Class::Serif)));
        }
        md.push('\n');
    }
    // precision / coverage theo ngưỡng confidence (đoán thô = class hoặc candidate)
    let raw = |c: &fontatlas_core::classify::Classification| c.candidate.unwrap_or(c.class);
    let curve = |title: &str, pick: &dyn Fn(&Truth) -> bool| -> String {
        let rows: Vec<_> = results.iter().filter(|r| pick(&r.1)).collect();
        let total = rows.len();
        let mut o = format!("\n## {title} ({total} họ)\n\n| ngưỡng confidence | đã gán | độ phủ | đúng | precision (đúng/đã gán) |\n|---|---|---|---|---|\n");
        for th in [0.0f32, 0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.88, 0.9, 0.93, 0.95] {
            let sel: Vec<_> = rows.iter().filter(|(_, _, c, _, _)| raw(c) != Class::Uncertain && c.confidence >= th).collect();
            let good = sel.iter().filter(|(_, gt, c, _, _)| gt.accept.contains(&raw(c))).count();
            o.push_str(&format!("| {th:.2} | {} | {:.1}% | {} | {:.1}% |\n", sel.len(), pct(sel.len(), total), good, pct(good, sel.len())));
        }
        // class cuối cùng (tại CONF_MIN, gồm Mono/Symbol/Blackletter bỏ qua hiệu chỉnh) — khớp bảng Class phía trên
        let fin: Vec<_> = rows.iter().filter(|(_, _, c, _, _)| c.class != Class::Uncertain).collect();
        let fgood = fin.iter().filter(|(_, gt, c, _, _)| gt.accept.contains(&c.class)).count();
        o.push_str(&format!("| class cuối (CONF_MIN) | {} | {:.1}% | {} | {:.1}% |\n", fin.len(), pct(fin.len(), total), fgood, pct(fgood, fin.len())));
        o
    };
    // theo nhóm style (class cuối cùng, tại CONF_MIN): chỉ ra lệch giữa Regular và Bold/Italic/Condensed
    {
        let mut by: BTreeMap<&str, (usize, usize, usize, usize)> = BTreeMap::new(); // n, đúng, sai, uncertain
        for (_, gt, c, _, grp) in &results {
            let e = by.entry(grp).or_default();
            e.0 += 1;
            if c.class == Class::Uncertain {
                e.3 += 1;
            } else if gt.accept.contains(&c.class) {
                e.1 += 1;
            } else {
                e.2 += 1;
            }
        }
        md.push_str("\n## Theo nhóm style (class cuối, tại CONF_MIN)\n\n| nhóm | số mặt | đúng | sai | Uncertain | sai/đã gán | độ phủ |\n|---|---|---|---|---|---|---|\n");
        for (g, (n, ok, bad, unc)) in &by {
            md.push_str(&format!("| {g} | {n} | {ok} | {bad} | {unc} | {:.1}% | {:.1}% |\n", pct(*bad, ok + bad), pct(ok + bad, *n)));
        }
    }
    use Class::{Mono, Sans, Serif};
    md.push_str(&curve("Precision/coverage — toàn bộ", &|_| true));
    md.push_str(&curve("Precision/coverage — chỉ nhóm văn bản (đáp án Serif/Sans/Mono)", &|g| matches!(g.primary, Serif | Sans | Mono)));
    // traits: recall/precision so với tag GF; usage Display so với category DISPLAY
    {
        md.push_str("\n## Traits (tag hình thái) — so với tag GF\n\n| trait | họ GF có tag | đoán đúng (recall) | đoán dương tổng | trong đó có tag GF (precision) |\n|---|---|---|---|---|\n");
        for t in ["stencil", "inline_outline", "rounded", "fat_face", "pixel", "decorative"] {
            let pos = all_results.iter().filter(|r| r.1.traits.contains(t)).count();
            let hit = all_results.iter().filter(|r| r.1.traits.contains(t) && r.2.traits.iter().any(|x| x == t)).count();
            let pred = all_results.iter().filter(|r| r.2.traits.iter().any(|x| x == t)).count();
            let pp = all_results.iter().filter(|r| r.2.traits.iter().any(|x| x == t) && r.1.traits.contains(t)).count();
            md.push_str(&format!("| {t} | {pos} | {hit} ({:.0}%) | {pred} | {pp} ({:.0}%) |\n", pct(hit, pos), pct(pp, pred)));
        }
        let du = |r: &(String, Truth, fontatlas_core::classify::Classification, ClassifyInput, &'static str)| r.2.usage.contains(&fontatlas_core::classify::Usage::Display);
        let gp = all_results.iter().filter(|r| r.1.display_purpose).count();
        let tp = all_results.iter().filter(|r| r.1.display_purpose && du(r)).count();
        let pp = all_results.iter().filter(|r| du(r)).count();
        md.push_str(&format!(
            "\n## Tag usage Display — so với category DISPLAY của GF\n\n| họ DISPLAY | được gắn usage Display (recall) | tổng được gắn | trong đó là DISPLAY (precision) |\n|---|---|---|---|\n| {gp} | {tp} ({:.0}%) | {pp} | {tp} ({:.0}%) |\n\nGhi chú: category DISPLAY của GF là mục đích dùng nên precision thấp là bình thường (font Sans/Serif đậm, cỡ lớn cũng hợp Display).\n",
            pct(tp, gp),
            pct(tp, pp)
        ));
        let su = all_results.iter().filter(|r| r.1.shape_unknown).count();
        md.push_str(&format!("\nHọ DISPLAY không có tag hình dáng (loại khỏi bảng class): {su}.\n"));
    }
    // subclass
    let (mut sn, mut sok, mut sunc, mut swrong) = (0, 0, 0, 0);
    let mut scm: BTreeMap<(String, String), usize> = BTreeMap::new();
    for (_, gt, c, inp, _) in &results {
        // subclass đo riêng khỏi ngưỡng class: dùng class đoán thô (candidate) nếu đã bị hạ về Uncertain
        let rc = c.candidate.unwrap_or(c.class);
        if gt.sub.is_empty() || !gt.accept.contains(&rc) {
            continue;
        }
        sn += 1;
        let sub = c.subclass.clone().or_else(|| fontatlas_core::classify::subclass_for(inp, rc));
        let pred = sub.clone().unwrap_or_else(|| "uncertain".into());
        let truth = gt.sub.iter().next().copied().unwrap_or("").to_string();
        *scm.entry((truth.clone(), pred.clone())).or_default() += 1;
        if sub.is_none() {
            sunc += 1;
        } else if gt.sub.contains(pred.as_str()) {
            sok += 1;
        } else {
            swrong += 1;
        }
    }
    md.push_str(&format!(
        "\n## Subclass — họ đã đúng class và có nhãn con duy nhất ({sn})\n\n| đúng | uncertain | sai | đúng/tổng | đúng/đã gán |\n|---|---|---|---|---|\n| {sok} | {sunc} | {swrong} | {:.1}% | {:.1}% |\n\n| GT subclass | dự đoán | số họ |\n|---|---|---|\n",
        pct(sok, sn),
        pct(sok, sok + swrong)
    ));
    for ((g, p), c) in &scm {
        md.push_str(&format!("| {g} | {p} | {c} |\n"));
    }
    md.push_str("\n### Sai class (tối đa 40)\n\n");
    wrong_list.sort();
    for l in wrong_list.iter().take(40) {
        md.push_str(&format!("- {l}\n"));
    }
    print!("{md}");
    if let Some(o) = out {
        std::fs::write(o, md).expect("ghi báo cáo");
    }
}

/// Dự đoán của classifier HIỆN TẠI quy về taxonomy v2 (ánh xạ 7 class cũ → mới).
/// Khi classifier taxonomy v2 xong, chỉ cần thay thân hàm này bằng kết quả trực tiếp của nó.
fn predict_v2(file: &Path) -> Option<fontatlas_eval::taxonomy_v2::Pred> {
    let r = fontatlas_core::analyze_path(file).ok()?;
    let face = r.faces.first()?;
    let inp = ClassifyInput::from_json(&serde_json::to_value(&face.metadata).ok()?, &serde_json::to_value(&face.anatomy).ok()?);
    let c = fontatlas_core::classify::classify_v2(&inp);
    Some(fontatlas_eval::taxonomy_v2::Pred { class: c.class.snake().to_string(), subclass: c.subclass.clone() })
}

/// Eval taxonomy v2: mặt Regular của từng họ trong bảng nhãn → ma trận nhầm lẫn class + subclass theo split.
fn run_taxonomy_v2(labels: &Path, gf: &Path, split: &str, dump: Option<&str>, out: Option<&str>) {
    use fontatlas_eval::taxonomy_v2::{Pred, Truth as T2, load_labels, report, truths};
    let truths = truths(&load_labels(labels).expect("đọc bảng nhãn")).expect("bảng nhãn");
    let mut missing = Vec::new();
    let mut jobs: Vec<(T2, PathBuf)> = Vec::new();
    for t in truths {
        match read_family(&gf.join("ofl").join(&t.gf_dir)) {
            Some(f) if f.name == t.family => jobs.push((t, f.faces[f.regular].2.clone())),
            Some(f) => missing.push(format!("{}: thư mục {} là họ {:?}", t.family, t.gf_dir, f.name)),
            None => missing.push(format!("{}: không đọc được ofl/{}", t.family, t.gf_dir)),
        }
    }
    let results: Vec<(T2, Option<Pred>)> = jobs.into_par_iter().map(|(t, p)| (t, predict_v2(&p))).collect();
    let failed: Vec<String> = results.iter().filter(|r| r.1.is_none()).map(|r| r.0.family.clone()).collect();
    let rows: Vec<(T2, Pred)> = results.into_iter().filter_map(|(t, p)| p.map(|p| (t, p))).collect();
    let mut md = format!(
        "## Taxonomy v2 — baseline classifier hiện tại (ánh xạ class cũ → mới)\n\n{} họ có kết quả, {} thiếu font/METADATA, {} không phân tích được.\n",
        rows.len(),
        missing.len(),
        failed.len()
    );
    for m in missing.iter().chain(failed.iter()).take(20) {
        md.push_str(&format!("- {m}\n"));
    }
    let splits: Vec<&str> = if split == "all" { vec!["test", "tune", "all"] } else { vec![split] };
    for s in splits {
        let sel: Vec<(T2, Pred)> = rows.iter().filter(|r| s == "all" || fontatlas_embed::family_split(&r.0.family) == s).cloned().collect();
        md.push_str(&format!("\n## Split `{s}` ({} họ)\n\n{}", sel.len(), report(&sel)));
    }
    if let Some(d) = dump {
        let mut lines: Vec<String> = rows
            .iter()
            .map(|(t, p)| {
                let subs: Vec<&str> = t.subs.iter().map(|x| x.0.as_str()).collect();
                format!(
                    "{},{},{},{:?},{},{},{}",
                    t.family.replace(',', " "),
                    t.class,
                    subs.join("|"),
                    t.quality,
                    p.class,
                    p.subclass.clone().unwrap_or_default(),
                    fontatlas_embed::family_split(&t.family)
                )
            })
            .collect();
        lines.sort();
        std::fs::write(d, format!("family,class,subs,quality,pred_class,pred_sub,split\n{}\n", lines.join("\n"))).expect("ghi dump");
    }
    print!("{md}");
    if let Some(o) = out {
        std::fs::write(o, md).expect("ghi báo cáo");
    }
}

/// Đo thời gian: toàn bộ `analyze_path` vs riêng `connect`/`bounce` trên `n` font tĩnh đầu tiên.
fn time_overhead(fams: &[Fam], n: usize) {
    use fontatlas_core::{FontFile, axes::detail, geom::GlyphCtx, standard_location};
    let files: Vec<&PathBuf> = fams.iter().map(|f| &f.faces[f.regular].2).take(n).collect();
    let t0 = std::time::Instant::now();
    let mut ok = 0;
    for f in &files {
        ok += fontatlas_core::analyze_path(f).is_ok() as usize;
    }
    let total = t0.elapsed();
    let t1 = std::time::Instant::now();
    for f in &files {
        let Ok(file) = FontFile::open(f) else { continue };
        let Ok(faces) = file.faces() else { continue };
        let Some(face) = faces.first() else { continue };
        let font = face.font().clone();
        let ctx = GlyphCtx::new(font.clone(), standard_location(&font));
        let _ = (detail::connect_lc(&ctx, 500.0), detail::bounce_lc(&ctx, 500.0));
    }
    let extra = t1.elapsed();
    println!("{} font ({} phân tích được): analyze_path tổng {:.2}s ({:.1} ms/font); connect+bounce riêng {:.2}s ({:.1} ms/font, ~{:.1}% tổng)", files.len(), ok, total.as_secs_f64(), 1000.0 * total.as_secs_f64() / files.len() as f64, extra.as_secs_f64(), 1000.0 * extra.as_secs_f64() / files.len() as f64, 100.0 * extra.as_secs_f64() / total.as_secs_f64());
}
