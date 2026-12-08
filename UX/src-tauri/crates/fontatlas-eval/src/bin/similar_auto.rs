//! Chấm Similar tự động (thay chấm mù đợt 2): so Similar hiện tại với Similar 3 tầng trên chuẩn có sẵn.
//!   similar_auto --fonts <thư-mục 1 file/họ> --gf <google-fonts> --tags <families.csv> --embed-cache <JSON> [--k 10]
//!
//! Chuẩn (ground truth), mỗi họ ứng viên trong top-k của một họ gốc:
//!   - siêu họ: `Index::same_superfamily` trên bản Regular (vd. Alumni Sans ↔ Alumni Sans SC)
//!   - thể loại tinh: cùng một thẻ thể loại Google Fonts điểm ≥ 50 (/Sans/Humanist, /Serif/Transitional…)
//!   - nhóm lớn: cùng `category` trong METADATA.pb (SANS_SERIF, SERIF, DISPLAY, HANDWRITING, MONOSPACE)
//!   - cùng nhà thiết kế (`designer` trong METADATA.pb)
//!   - cảm giác: cos giữa vector thẻ /Expressive/* (13 chiều, điểm 0–100) — độc lập với số đo hình học
//!
//! Độ liên quan bậc cho nDCG: 3 siêu họ · 2 cùng thể loại tinh · 1 cùng nhóm lớn · 0.
//! Cache embedding: định dạng của `eval` (key "hash:index").
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

use fontatlas_eval::Corpus;
use fontatlas_index::{
    ExactEmbeddings, FaceKey, FaceProfile, GroupWeights, Index, ReferenceTable, SimilarMode,
    SimilarOptions, SuperfamilyTable,
};

fn arg(name: &str) -> Option<String> {
    let a: Vec<String> = std::env::args().collect();
    a.iter().position(|x| x == name).and_then(|i| a.get(i + 1)).cloned()
}

struct MemExact(HashMap<FaceKey, Vec<f32>>);
impl ExactEmbeddings for MemExact {
    fn fetch(&self, k: &[FaceKey]) -> Vec<Option<Vec<f32>>> {
        k.iter().map(|x| self.0.get(x).cloned()).collect()
    }
}

#[derive(Default, Clone)]
struct Meta {
    name: String,
    category: String,
    designer: String,
    genres: HashSet<String>,
    expressive: BTreeMap<String, f32>,
}

fn field(s: &str, key: &str) -> Option<String> {
    s.lines().find_map(|l| {
        l.trim()
            .strip_prefix(key)
            .map(|v| v.trim().trim_matches('"').to_string())
    })
}

const GENRE_ROOTS: [&str; 7] = ["/Sans/", "/Serif/", "/Slab/", "/Script/", "/Display/", "/Monospace/", "/Symbols/"];

/// Đánh giá một danh sách top-k họ so với họ gốc.
#[derive(Default, Clone, Copy)]
struct Score {
    ndcg: f64,
    p_super: f64,
    p_genre: f64,
    p_cat: f64,
    p_designer: f64,
    expr: f64,
    /// nDCG không tính siêu họ (siêu họ coi như 0 → đo "tìm được họ KHÁC cùng thể loại").
    ndcg_nosf: f64,
}

fn cos(a: &BTreeMap<String, f32>, b: &BTreeMap<String, f32>) -> Option<f64> {
    if a.is_empty() || b.is_empty() {
        return None;
    }
    let keys: HashSet<&String> = a.keys().chain(b.keys()).collect();
    let (mut d, mut na, mut nb) = (0.0f64, 0.0f64, 0.0f64);
    for k in keys {
        let x = *a.get(k).unwrap_or(&0.0) as f64;
        let y = *b.get(k).unwrap_or(&0.0) as f64;
        d += x * y;
        na += x * x;
        nb += y * y;
    }
    (na > 0.0 && nb > 0.0).then(|| d / (na.sqrt() * nb.sqrt()))
}

fn mean(v: &[f64]) -> f64 {
    if v.is_empty() { f64::NAN } else { v.iter().sum::<f64>() / v.len() as f64 }
}

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
}

/// Khoảng tin cậy 95 % (bootstrap theo truy vấn) cho hiệu trung bình b − a.
fn boot(a: &[f64], b: &[f64]) -> (f64, f64, f64) {
    let d: Vec<f64> = a.iter().zip(b).map(|(x, y)| y - x).collect();
    let mut rng = Rng(0x5eed_2026_1208);
    let mut ms: Vec<f64> = (0..2000)
        .map(|_| {
            let s: f64 = (0..d.len()).map(|_| d[(rng.next() % d.len() as u64) as usize]).sum();
            s / d.len() as f64
        })
        .collect();
    ms.sort_by(|x, y| x.total_cmp(y));
    (mean(&d), ms[50], ms[1949])
}

fn main() {
    let (Some(fonts), Some(gf), Some(tags), Some(cache)) =
        (arg("--fonts"), arg("--gf"), arg("--tags"), arg("--embed-cache"))
    else {
        eprintln!("cần --fonts --gf --tags --embed-cache");
        std::process::exit(2);
    };
    let k: usize = arg("--k").and_then(|s| s.parse().ok()).unwrap_or(10);
    let corpus = Corpus::load(&[PathBuf::from(&fonts)], true);
    eprintln!("corpus: {} face", corpus.profiles.len());

    // Embedding từ cache của eval.
    let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&cache).expect("cache")).expect("cache json");
    let by: HashMap<String, FaceKey> = corpus.profiles.iter().map(|p| (format!("{}:{}", p.key.hash, p.key.index), p.key.clone())).collect();
    let embs: HashMap<FaceKey, Vec<f32>> = v["vectors"]
        .as_object()
        .into_iter()
        .flatten()
        .filter_map(|(kk, x)| Some((by.get(kk)?.clone(), serde_json::from_value(x.clone()).ok()?)))
        .collect();
    eprintln!("embedding: {}", embs.len());
    let profiles: Vec<FaceProfile> = corpus
        .profiles
        .iter()
        .cloned()
        .map(|mut p| {
            p.embedding = embs.get(&p.key).cloned();
            p
        })
        .collect();
    let mut ix = Index::new(profiles, ReferenceTable::bundled(), SuperfamilyTable::bundled());
    ix.set_exact_source(Box::new(MemExact(embs)));

    // Meta theo thư mục GF.
    let mut fam_meta: HashMap<String, Meta> = HashMap::new(); // FaceProfile.family → Meta
    for p in &corpus.profiles {
        if fam_meta.contains_key(&p.family) {
            continue;
        }
        let Some(dir) = corpus.origin(&p.key).and_then(|o| o.path.parent().map(Path::to_path_buf)) else { continue };
        let d = dir.file_name().unwrap().to_string_lossy().into_owned();
        let s = std::fs::read_to_string(Path::new(&gf).join("ofl").join(&d).join("METADATA.pb")).unwrap_or_default();
        let name = field(&s, "name:").unwrap_or_else(|| p.family.clone());
        let m = Meta {
            name: name.clone(),
            category: field(&s, "category:").unwrap_or_default(),
            designer: field(&s, "designer:").unwrap_or_default(),
            ..Default::default()
        };
        fam_meta.insert(p.family.clone(), m);
    }
    // Thẻ GF.
    let mut genres: HashMap<String, HashSet<String>> = HashMap::new();
    let mut expr: HashMap<String, BTreeMap<String, f32>> = HashMap::new();
    for line in std::fs::read_to_string(&tags).expect("tags").lines() {
        let c: Vec<&str> = line.split(',').collect();
        if c.len() < 4 {
            continue;
        }
        let (fam, tag, sc) = (c[0].to_lowercase(), c[2], c[3].trim().parse::<f32>().unwrap_or(0.0));
        if GENRE_ROOTS.iter().any(|r| tag.starts_with(r)) && sc >= 50.0 {
            genres.entry(fam.clone()).or_default().insert(tag.to_string());
        }
        if let Some(e) = tag.strip_prefix("/Expressive/") {
            expr.entry(fam).or_default().insert(e.to_string(), sc);
        }
    }
    for m in fam_meta.values_mut() {
        let n = m.name.to_lowercase();
        m.genres = genres.get(&n).cloned().unwrap_or_default();
        m.expressive = expr.get(&n).cloned().unwrap_or_default();
    }

    let fams: Vec<String> = {
        let mut v: Vec<String> = fam_meta.keys().cloned().collect();
        v.sort();
        v
    };
    let regs: HashMap<String, FaceKey> = fams.iter().filter_map(|f| Some((f.clone(), ix.regular_face(f)?))).collect();
    // Truy vấn: họ có thẻ thể loại (để chuẩn "thể loại tinh" có nghĩa).
    let queries: Vec<&String> = fams.iter().filter(|f| !fam_meta[*f].genres.is_empty()).collect();
    eprintln!("{} họ, {} họ có thẻ thể loại làm truy vấn", fams.len(), queries.len());

    let score = |q: &str, list: &[(String, FaceKey)], qk: &FaceKey| -> Score {
        let qm = &fam_meta[q];
        let mut s = Score::default();
        let (mut dcg, mut dcg2) = (0.0, 0.0);
        let mut ex = Vec::new();
        let mut rels = Vec::new();
        for (i, (f, ck)) in list.iter().take(k).enumerate() {
            let cm = fam_meta.get(f).cloned().unwrap_or_default();
            let sf = ix.same_superfamily(qk, ck);
            let genre = !qm.genres.is_disjoint(&cm.genres);
            let cat = !qm.category.is_empty() && qm.category == cm.category;
            let rel = if sf { 3.0 } else if genre { 2.0 } else if cat { 1.0 } else { 0.0 };
            let rel2 = if sf { 0.0 } else { rel };
            let disc = 1.0 / ((i + 2) as f64).log2();
            dcg += (2f64.powf(rel) - 1.0) * disc;
            dcg2 += (2f64.powf(rel2) - 1.0) * disc;
            rels.push(rel);
            s.p_super += sf as u8 as f64;
            s.p_genre += genre as u8 as f64;
            s.p_cat += cat as u8 as f64;
            s.p_designer += (!qm.designer.is_empty() && qm.designer == cm.designer) as u8 as f64;
            if let Some(c) = cos(&qm.expressive, &cm.expressive) {
                ex.push(c);
            }
        }
        // IDCG: top-k lý tưởng từ toàn bộ họ khác (đếm số họ ở mỗi mức liên quan).
        let n = k.min(list.len()).max(1) as f64;
        s.p_super /= n;
        s.p_genre /= n;
        s.p_cat /= n;
        s.p_designer /= n;
        s.expr = mean(&ex);
        let ideal = |no_sf: bool| -> f64 {
            let mut all: Vec<f64> = fams
                .iter()
                .filter(|f| *f != q)
                .map(|f| {
                    let cm = &fam_meta[f];
                    let sf = !no_sf && regs.get(f.as_str()).is_some_and(|ck| ix.same_superfamily(qk, ck));
                    if sf {
                        3.0
                    } else if !qm.genres.is_disjoint(&cm.genres) {
                        2.0
                    } else if !qm.category.is_empty() && qm.category == cm.category {
                        1.0
                    } else {
                        0.0
                    }
                })
                .collect();
            all.sort_by(|a, b| b.total_cmp(a));
            all.iter().take(k).enumerate().map(|(i, r)| (2f64.powf(*r) - 1.0) / ((i + 2) as f64).log2()).sum()
        };
        let (i1, i2) = (ideal(false), ideal(true));
        s.ndcg = if i1 > 0.0 { dcg / i1 } else { 0.0 };
        s.ndcg_nosf = if i2 > 0.0 { dcg2 / i2 } else { 0.0 };
        s
    };

    let opts = SimilarOptions { weights: GroupWeights::default(), embed_weight: None, k: 0 };
    let rankers: [(&str, Option<SimilarMode>); 4] = [
        ("Similar hiện tại", None),
        ("3 tầng · Giống tổng thể", Some(SimilarMode::Overall)),
        ("3 tầng · Giống cấu trúc", Some(SimilarMode::Structure)),
        ("3 tầng · Giống chi tiết", Some(SimilarMode::Details)),
    ];
    // Hai kịch bản: người dùng đang xem bản Regular, và đang xem bản Bold (nếu họ có).
    let bold_of = |f: &str| -> Option<FaceKey> {
        ix.profiles()
            .iter()
            .filter(|p| p.family == f && p.weight_class.is_some_and(|w| (650..=750).contains(&w)))
            .filter(|p| !p.style.to_lowercase().contains("italic"))
            .map(|p| p.key.clone())
            .min()
    };
    println!("# Chấm Similar tự động — Similar hiện tại vs 3 tầng\n");
    println!(
        "Corpus: google/fonts ofl, 1 file đứng/họ ≤ 600 KB → {} họ, {} face, ảnh SigLIP2. Truy vấn: {} họ có thẻ thể loại GF (điểm ≥ 50). Top-k = {k} họ (bỏ họ của chính nó).\n",
        fams.len(),
        corpus.profiles.len(),
        queries.len()
    );
    for (scen, label) in [("regular", "Người dùng đang xem bản Regular"), ("bold", "Người dùng đang xem bản Bold (họ có Bold)")] {
        let mut per: Vec<Vec<Score>> = vec![Vec::new(); rankers.len()];
        let mut used = 0usize;
        for q in &queries {
            let Some(reg) = regs.get(q.as_str()).cloned() else { continue };
            let qk = if scen == "bold" {
                match bold_of(q) {
                    Some(b) => b,
                    None => continue,
                }
            } else {
                reg.clone()
            };
            let lists: Vec<Option<Vec<(String, FaceKey)>>> = rankers
                .iter()
                .map(|(_, m)| {
                    let g = match m {
                        None => ix.similar_families(&qk, &opts, &|_| true, 0, k),
                        Some(m) => ix.similar_families_tiered(&qk, *m, &|_| true, 0, k),
                    }
                    .ok()?;
                    Some(g.into_iter().map(|g| (g.family, g.representative.key)).collect())
                })
                .collect();
            if lists.iter().any(|l| l.as_ref().is_none_or(|l| l.is_empty())) {
                continue;
            }
            used += 1;
            for (i, l) in lists.into_iter().enumerate() {
                // Siêu họ so trên bản Regular của họ gốc cho công bằng giữa các cách xếp.
                per[i].push(score(q, &l.unwrap(), &reg));
            }
        }
        println!("## {label} ({used} truy vấn)\n");
        println!("| cách xếp | nDCG@{k} | nDCG@{k} không tính siêu họ | P@{k} cùng thể loại tinh | P@{k} cùng nhóm lớn | P@{k} siêu họ | P@{k} cùng designer | cos cảm giác |");
        println!("|---|---|---|---|---|---|---|---|");
        for (i, (name, _)) in rankers.iter().enumerate() {
            let m = |f: fn(&Score) -> f64| mean(&per[i].iter().map(f).filter(|x| x.is_finite()).collect::<Vec<_>>());
            println!(
                "| {name} | {:.3} | {:.3} | {:.1}% | {:.1}% | {:.1}% | {:.1}% | {:.3} |",
                m(|s| s.ndcg),
                m(|s| s.ndcg_nosf),
                m(|s| s.p_genre) * 100.0,
                m(|s| s.p_cat) * 100.0,
                m(|s| s.p_super) * 100.0,
                m(|s| s.p_designer) * 100.0,
                m(|s| s.expr)
            );
        }
        println!("\nHiệu so với Similar hiện tại (bootstrap 2000 lần theo truy vấn, khoảng 95 %) và số truy vấn thắng / thua:\n");
        println!("| cách xếp | Δ nDCG@{k} [95 %] | Δ nDCG không siêu họ [95 %] | Δ P@{k} thể loại tinh [95 %] | thắng / thua (nDCG) |");
        println!("|---|---|---|---|---|");
        let base_n: Vec<f64> = per[0].iter().map(|s| s.ndcg).collect();
        let base_n2: Vec<f64> = per[0].iter().map(|s| s.ndcg_nosf).collect();
        let base_g: Vec<f64> = per[0].iter().map(|s| s.p_genre).collect();
        for (i, (name, _)) in rankers.iter().enumerate().skip(1) {
            let n: Vec<f64> = per[i].iter().map(|s| s.ndcg).collect();
            let n2: Vec<f64> = per[i].iter().map(|s| s.ndcg_nosf).collect();
            let g: Vec<f64> = per[i].iter().map(|s| s.p_genre).collect();
            let (a, al, ah) = boot(&base_n, &n);
            let (b, bl, bh) = boot(&base_n2, &n2);
            let (c, cl, ch) = boot(&base_g, &g);
            let win = n.iter().zip(&base_n).filter(|(x, y)| **x > **y + 1e-9).count();
            let loss = n.iter().zip(&base_n).filter(|(x, y)| *x + 1e-9 < **y).count();
            println!(
                "| {name} | {a:+.3} [{al:+.3}, {ah:+.3}] | {b:+.3} [{bl:+.3}, {bh:+.3}] | {:+.1} [{:+.1}, {:+.1}] điểm % | {win} / {loss} |",
                c * 100.0,
                cl * 100.0,
                ch * 100.0
            );
        }
        println!();
    }
}
