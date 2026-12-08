//! Chấm mù Similar đợt 2 (PLAN2) — dựng trang chấm + tính kết quả + học trọng số từ chủ app.
//!   similar_blind --gf <google-fonts> --out <thư-mục> [--seed N] [--sans 30] [--other 10]
//!                 [--embed-model <vision.safetensors> [--whitening <BIN>] [--embed-cache <JSON>]]
//!   similar_blind --score <results.json> --key <key.json>
//!
//! Mỗi câu: một font gốc (bản Regular) và một ứng viên (bản Regular), không hiện tên. Chủ app cho điểm
//! "thay được" 0–3 và đánh dấu các tiêu chí thấy khác rõ. Ứng viên lấy từ: Similar hiện tại (top 2),
//! 3 tầng · Giống tổng thể (top 2), 3 tầng · Giống chi tiết (top 1) và một đối chứng "gần mà không trúng"
//! (hạng 20–60 của Similar hiện tại). 5 câu chuẩn đầu trang (không tính), 5 câu lặp ẩn (đo nhiễu).
//! key.json giữ nguồn + số đo 3 tầng của từng câu để hồi quy ra trọng số. KHÔNG gửi key.json cho người chấm.
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

use fontatlas_embed::{CandleEncoder, Whitening, sha256_file};
use fontatlas_eval::{Corpus, embed_corpus};
use fontatlas_index::{
    ExactEmbeddings, FaceKey, FaceProfile, GroupWeights, Index, ReferenceTable, SimilarMode,
    SimilarOptions, SuperfamilyTable, TierParts,
};
use serde::{Deserialize, Serialize};

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n.max(1) as u64) as usize
    }
    fn shuffle<T>(&mut self, v: &mut [T]) {
        for i in (1..v.len()).rev() {
            let j = self.below(i + 1);
            v.swap(i, j);
        }
    }
}

fn arg(name: &str) -> Option<String> {
    let a: Vec<String> = std::env::args().collect();
    a.iter().position(|x| x == name).and_then(|i| a.get(i + 1)).cloned()
}

/// Tiêu chí "khác rõ ở" — giữ thứ tự, id dùng trong results.json.
pub const CRITERIA: [(&str, &str); 10] = [
    ("overall", "Dáng tổng thể"),
    ("width", "Độ rộng, tỉ lệ"),
    ("xheight", "Chiều cao chữ thường"),
    ("weight", "Độ đậm, tương phản nét"),
    ("aperture", "Độ mở (c e a s)"),
    ("crossbar", "Vị trí thanh ngang (e A H)"),
    ("storeys", "a / g một hay hai tầng"),
    ("tails", "Đuôi (Q R y j)"),
    ("finish", "Chân chữ, đầu nét"),
    ("mood", "Cảm giác, thời kỳ"),
];

#[derive(Serialize, Deserialize, Clone, Debug)]
struct KeyItem {
    id: String,
    /// "calib" | "main" | "repeat"
    kind: String,
    /// Với câu lặp: id câu gốc.
    #[serde(default)]
    repeat_of: Option<String>,
    query: String,
    cand: String,
    query_category: String,
    /// Hạng (1-based) của ứng viên trong từng cách xếp; None = không nằm trong top đã lấy.
    ranks: BTreeMap<String, Option<usize>>,
    control: bool,
    parts: TierParts,
}

struct Fam {
    dir: String,
    file: PathBuf,
    category: String,
}

fn category_of(dir: &Path) -> String {
    let s = std::fs::read_to_string(dir.join("METADATA.pb")).unwrap_or_default();
    s.lines()
        .find_map(|l| {
            let l = l.trim();
            l.strip_prefix("category:").map(|c| c.trim().trim_matches('"').to_string())
        })
        .unwrap_or_else(|| "UNKNOWN".into())
}

fn pick_file(dir: &Path) -> Option<PathBuf> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| {
            let n = p.file_name().and_then(|s| s.to_str()).unwrap_or("");
            n.ends_with(".ttf") && !n.contains("Italic")
        })
        .collect();
    v.sort();
    v.iter()
        .find(|p| p.to_string_lossy().contains("-Regular."))
        .cloned()
        .or_else(|| v.into_iter().next())
}

struct MemExact(HashMap<FaceKey, Vec<f32>>);
impl ExactEmbeddings for MemExact {
    fn fetch(&self, k: &[FaceKey]) -> Vec<Option<Vec<f32>>> {
        k.iter().map(|x| self.0.get(x).cloned()).collect()
    }
}

fn key_str(k: &FaceKey) -> String {
    format!("{}#{}", k.hash, k.index)
}

fn embeddings(c: &Corpus, model: &Path, wh: &Whitening, cache: Option<&Path>) -> HashMap<FaceKey, Vec<f32>> {
    let tag = format!("{}|{}", sha256_file(model).expect("đọc model"), wh.sha256);
    if let Some(p) = cache
        && let Ok(s) = std::fs::read_to_string(p)
        && let Ok(v) = serde_json::from_str::<serde_json::Value>(&s)
        && v["tag"] == tag.as_str()
    {
        let by: HashMap<String, &FaceKey> = c.profiles.iter().map(|p| (key_str(&p.key), &p.key)).collect();
        let m: HashMap<FaceKey, Vec<f32>> = v["vectors"]
            .as_object()
            .into_iter()
            .flatten()
            .filter_map(|(k, x)| Some(((*by.get(k)?).clone(), serde_json::from_value(x.clone()).ok()?)))
            .collect();
        if !m.is_empty() {
            eprintln!("embedding: {} vector từ cache", m.len());
            return m;
        }
    }
    let mut enc = CandleEncoder::load_best(model).expect("nạp model");
    let (m, skipped) = embed_corpus(c, &mut enc, &|v| wh.apply(v)).expect("embed");
    eprintln!("embedding: {} face ({} bỏ qua)", m.len(), skipped);
    if let Some(p) = cache {
        let vectors: serde_json::Map<String, serde_json::Value> =
            m.iter().map(|(k, v)| (key_str(k), serde_json::json!(v))).collect();
        let _ = std::fs::write(p, serde_json::json!({"tag": tag, "vectors": vectors}).to_string());
    }
    m
}

fn build(gf: &Path, out: &Path, seed: u64, n_sans: usize, n_other: usize) {
    // 1. Mỗi họ OFL một file đứng (ưu tiên Regular / VF), ≤ 600 KB cho gói gửi nhẹ.
    let mut dirs: Vec<PathBuf> = std::fs::read_dir(gf.join("ofl"))
        .expect("thư mục ofl")
        .filter_map(|e| e.ok().map(|e| e.path()))
        .collect();
    dirs.sort();
    let links = out.join(".work/links");
    let _ = std::fs::remove_dir_all(&links);
    let mut fams: HashMap<String, Fam> = HashMap::new();
    for d in &dirs {
        let Some(file) = pick_file(d) else { continue };
        if std::fs::metadata(&file).map(|m| m.len()).unwrap_or(u64::MAX) > 600_000 {
            continue;
        }
        let dir = d.file_name().unwrap().to_string_lossy().into_owned();
        let ld = links.join(&dir);
        std::fs::create_dir_all(&ld).expect("tạo links");
        let abs = std::fs::canonicalize(&file).expect("đường dẫn font");
        #[cfg(unix)]
        std::os::unix::fs::symlink(&abs, ld.join(file.file_name().unwrap())).expect("symlink");
        #[cfg(not(unix))]
        std::fs::copy(&abs, ld.join(file.file_name().unwrap())).expect("copy");
        fams.insert(dir.clone(), Fam { dir, file, category: category_of(d) });
    }
    eprintln!("{} họ có file đứng ≤ 600 KB", fams.len());
    // 2. Corpus (VF → bung instance có tên, để có đúng bản 400) + Index.
    let corpus = Corpus::load(std::slice::from_ref(&links), true);
    eprintln!("corpus: {} face, {} file lỗi", corpus.profiles.len(), corpus.failed_files);
    let dir_of = |k: &FaceKey| -> Option<String> {
        corpus
            .origin(k)
            .and_then(|o| o.path.parent()?.file_name().map(|s| s.to_string_lossy().into_owned()))
    };
    // họ (FaceProfile.family) → thư mục GF
    let mut fam_dir: HashMap<String, String> = HashMap::new();
    for p in &corpus.profiles {
        if let Some(d) = dir_of(&p.key) {
            fam_dir.entry(p.family.clone()).or_insert(d);
        }
    }
    let mut profiles: Vec<FaceProfile> = corpus.profiles.clone();
    let mut exact = None;
    if let Some(model) = arg("--embed-model") {
        let wh = match arg("--whitening") {
            Some(p) => Whitening::from_bytes(&std::fs::read(p).expect("đọc whitening")).expect("whitening hỏng"),
            None => Whitening::bundled(),
        };
        let cache = arg("--embed-cache").map(PathBuf::from);
        let embs = embeddings(&corpus, Path::new(&model), &wh, cache.as_deref());
        for p in profiles.iter_mut() {
            p.embedding = embs.get(&p.key).cloned();
        }
        exact = Some(MemExact(embs));
    } else {
        eprintln!("CẢNH BÁO: không có --embed-model → chỉ số đo, không có ảnh. Bộ chấm thật nên dựng có ảnh.");
    }
    let mut ix = Index::new(profiles, ReferenceTable::bundled(), SuperfamilyTable::bundled());
    if let Some(e) = exact {
        ix.set_exact_source(Box::new(e));
    }

    // 3. Chọn font gốc: đủ tiếng Việt, so được theo 3 tầng.
    let mut rng = Rng(seed | 1);
    let mut fam_names: Vec<String> = fam_dir.keys().cloned().collect();
    fam_names.sort();
    let regular = |f: &str| ix.regular_face(f);
    let eligible = |f: &String| -> bool {
        let Some(k) = regular(f) else { return false };
        ix.profile(&k).is_some_and(|p| p.vi_missing == 0)
            && ix.similar_families_tiered(&k, SimilarMode::Overall, &|_| true, 0, 1).is_ok()
    };
    let cat = |f: &str| fam_dir.get(f).and_then(|d| fams.get(d)).map(|x| x.category.clone()).unwrap_or_default();
    let mut sans: Vec<String> = fam_names.iter().filter(|f| cat(f) == "SANS_SERIF").cloned().collect();
    let mut other: Vec<String> = fam_names.iter().filter(|f| cat(f) != "SANS_SERIF").cloned().collect();
    rng.shuffle(&mut sans);
    rng.shuffle(&mut other);
    let mut queries: Vec<String> = sans.into_iter().filter(|f| eligible(f)).take(n_sans).collect();
    // Ngoài sans: chia đều serif / display / mono / handwriting theo thứ tự xáo.
    let want = ["SERIF", "DISPLAY", "MONOSPACE", "HANDWRITING"];
    let mut per: HashMap<&str, usize> = HashMap::new();
    let quota = n_other.div_ceil(want.len());
    let mut taken = 0;
    for f in other.into_iter() {
        if taken >= n_other {
            break;
        }
        let c = cat(&f);
        let Some(w) = want.iter().find(|w| **w == c) else { continue };
        if per.get(w).copied().unwrap_or(0) >= quota || !eligible(&f) {
            continue;
        }
        *per.entry(w).or_default() += 1;
        taken += 1;
        queries.push(f);
    }
    eprintln!("{} font gốc ({} sans)", queries.len(), queries.len() - taken);

    // 4. Ứng viên cho từng font gốc.
    let opts = SimilarOptions { weights: GroupWeights::default(), embed_weight: None, k: 0 };
    let mut items: Vec<KeyItem> = Vec::new();
    let mut used_files: HashSet<String> = HashSet::new();
    let mut n = 0usize;
    for q in &queries {
        let qk = regular(q).unwrap();
        let fams_of = |v: Vec<fontatlas_index::FamilyGroup>| v.into_iter().map(|g| g.family).collect::<Vec<_>>();
        let cur = fams_of(ix.similar_families(&qk, &opts, &|_| true, 0, 60).unwrap_or_default());
        let mut ranked: BTreeMap<String, Vec<String>> = BTreeMap::new();
        ranked.insert("current".into(), cur.clone());
        for m in SimilarMode::ALL {
            ranked.insert(
                m.id().into(),
                fams_of(ix.similar_families_tiered(&qk, m, &|_| true, 0, 10).unwrap_or_default()),
            );
        }
        let mut picks: Vec<(String, bool)> = Vec::new();
        let add = |f: &String, control: bool, picks: &mut Vec<(String, bool)>| {
            if !picks.iter().any(|x| &x.0 == f) && fam_dir.contains_key(f) {
                picks.push((f.clone(), control));
            }
        };
        for f in cur.iter().take(2) {
            add(f, false, &mut picks);
        }
        for f in ranked["overall"].iter().take(2) {
            add(f, false, &mut picks);
        }
        if let Some(f) = ranked["details"].first() {
            add(f, false, &mut picks);
        }
        if cur.len() > 20 {
            let f = cur[20 + rng.below(cur.len() - 20)].clone();
            add(&f, true, &mut picks);
        }
        for (c, control) in picks {
            let ck = regular(&c).unwrap();
            let parts = ix.tier_parts(&qk, &ck, SimilarMode::Overall).expect("tier_parts");
            let ranks = ranked
                .iter()
                .map(|(name, list)| (name.clone(), list.iter().position(|x| *x == c).map(|p| p + 1)))
                .collect();
            n += 1;
            used_files.insert(q.clone());
            used_files.insert(c.clone());
            items.push(KeyItem {
                id: format!("q{n:03}"),
                kind: "main".into(),
                repeat_of: None,
                query: q.clone(),
                cand: c,
                query_category: cat(q),
                ranks,
                control,
                parts,
            });
        }
    }
    // Thứ tự: khối theo font gốc (xáo khối, xáo trong khối).
    let mut blocks: Vec<Vec<KeyItem>> = Vec::new();
    for it in items {
        match blocks.last_mut() {
            Some(b) if b[0].query == it.query => b.push(it),
            _ => blocks.push(vec![it]),
        }
    }
    for b in blocks.iter_mut() {
        rng.shuffle(b);
    }
    rng.shuffle(&mut blocks);
    let mut main: Vec<KeyItem> = blocks.into_iter().flatten().collect();
    // 5 câu chuẩn: ứng viên đối chứng ở 5 khối đầu được nhân đôi làm câu khởi động (không tính).
    let mut calib: Vec<KeyItem> = main
        .iter()
        .filter(|x| x.control)
        .take(3)
        .chain(main.iter().filter(|x| x.ranks.get("current").copied().flatten() == Some(1)).take(2))
        .cloned()
        .collect();
    for (i, c) in calib.iter_mut().enumerate() {
        c.id = format!("c{:02}", i + 1);
        c.kind = "calib".into();
    }
    // 5 câu lặp: chọn ngẫu nhiên từ nửa đầu, chèn vào phần ba cuối.
    let half = main.len() / 2;
    let mut reps: Vec<KeyItem> = Vec::new();
    let mut chosen: HashSet<usize> = HashSet::new();
    while reps.len() < 5.min(half) {
        let i = rng.below(half);
        if chosen.insert(i) {
            let mut r = main[i].clone();
            r.repeat_of = Some(r.id.clone());
            r.id = format!("r{:02}", reps.len() + 1);
            r.kind = "repeat".into();
            reps.push(r);
        }
    }
    for r in reps {
        let lo = main.len() * 2 / 3;
        let at = lo + rng.below(main.len() - lo + 1);
        main.insert(at, r);
    }
    let all: Vec<KeyItem> = calib.into_iter().chain(main).collect();

    // 6. Ghi fonts/ + index.html + key.json.
    let fonts_out = out.join("fonts");
    let mut css = String::new();
    let mut fid: HashMap<String, String> = HashMap::new();
    for (i, f) in used_files.iter().collect::<std::collections::BTreeSet<_>>().into_iter().enumerate() {
        let d = &fams[&fam_dir[f]];
        let dst = fonts_out.join(&d.dir);
        std::fs::create_dir_all(&dst).unwrap();
        let name = d.file.file_name().unwrap().to_string_lossy().into_owned();
        std::fs::copy(&d.file, dst.join(&name)).expect("chép font");
        let id = format!("f{i:03}");
        let url = format!("fonts/{}/{}", d.dir, name.replace('[', "%5B").replace(']', "%5D"));
        css.push_str(&format!(
            "@font-face{{font-family:\"{id}\";src:url(\"{url}\");font-weight:100 900;font-display:block}}\n"
        ));
        fid.insert(f.clone(), id);
    }
    let cards: Vec<serde_json::Value> = all
        .iter()
        .map(|it| serde_json::json!({"id": it.id, "a": fid[&it.query], "b": fid[&it.cand], "calib": it.kind == "calib"}))
        .collect();
    let crit: Vec<serde_json::Value> =
        CRITERIA.iter().map(|(id, label)| serde_json::json!({"id": id, "label": label})).collect();
    let html = PAGE
        .replace("/*FONTS*/", &css)
        .replace("\"__CARDS__\"", &serde_json::to_string(&cards).unwrap())
        .replace("\"__CRIT__\"", &serde_json::to_string(&crit).unwrap())
        .replace("__SEED__", &seed.to_string());
    std::fs::write(out.join("index.html"), html).unwrap();
    std::fs::write(out.join("key.json"), serde_json::to_string_pretty(&all).unwrap()).unwrap();
    let _ = std::fs::remove_dir_all(out.join(".work"));
    let main_n = all.iter().filter(|x| x.kind == "main").count();
    eprintln!(
        "xong: {} câu ({} chính, 5 chuẩn, {} lặp), {} font → {}",
        all.len(),
        main_n,
        all.iter().filter(|x| x.kind == "repeat").count(),
        fid.len(),
        out.display()
    );
}

#[derive(Deserialize)]
struct Answer {
    id: String,
    score: Option<u8>,
    #[serde(default)]
    ticks: Vec<String>,
}

#[derive(Deserialize)]
struct Results {
    results: Vec<Answer>,
}

/// Hồi quy tuyến tính có ridge nhỏ: trả hệ số (phần tử 0 = hằng số). None nếu suy biến.
pub fn ols(x: &[Vec<f64>], y: &[f64], ridge: f64) -> Option<Vec<f64>> {
    let p = x.first()?.len() + 1;
    let mut a = vec![vec![0.0f64; p + 1]; p];
    for (row, &t) in x.iter().zip(y) {
        let r: Vec<f64> = std::iter::once(1.0).chain(row.iter().copied()).collect();
        for i in 0..p {
            for j in 0..p {
                a[i][j] += r[i] * r[j];
            }
            a[i][p] += r[i] * t;
        }
    }
    for (i, row) in a.iter_mut().enumerate().skip(1) {
        row[i] += ridge;
    }
    for c in 0..p {
        let piv = (c..p).max_by(|&i, &j| a[i][c].abs().total_cmp(&a[j][c].abs()))?;
        if a[piv][c].abs() < 1e-12 {
            return None;
        }
        a.swap(c, piv);
        let pivot = a[c].clone();
        for (r, row) in a.iter_mut().enumerate() {
            if r != c {
                let f = row[c] / pivot[c];
                for (x, y) in row.iter_mut().zip(&pivot).skip(c) {
                    *x -= f * y;
                }
            }
        }
    }
    Some((0..p).map(|i| a[i][p] / a[i][i]).collect())
}

fn mean(v: &[f64]) -> f64 {
    if v.is_empty() { f64::NAN } else { v.iter().sum::<f64>() / v.len() as f64 }
}

fn score(results: &Path, key: &Path) {
    let key: Vec<KeyItem> = serde_json::from_str(&std::fs::read_to_string(key).expect("key")).expect("key.json");
    let res: Results = serde_json::from_str(&std::fs::read_to_string(results).expect("results")).expect("results.json");
    let ans: HashMap<&str, &Answer> = res.results.iter().map(|a| (a.id.as_str(), a)).collect();
    let main: Vec<(&KeyItem, &Answer)> = key
        .iter()
        .filter(|k| k.kind == "main")
        .filter_map(|k| Some((k, *ans.get(k.id.as_str())?)))
        .filter(|(_, a)| a.score.is_some())
        .collect();
    println!("# Kết quả chấm mù Similar đợt 2\n");
    println!("Đã chấm {} / {} câu chính.\n", main.len(), key.iter().filter(|k| k.kind == "main").count());

    // Nhiễu: câu lặp.
    let mut diffs = Vec::new();
    for r in key.iter().filter(|k| k.kind == "repeat") {
        let (Some(a), Some(b)) = (ans.get(r.id.as_str()), r.repeat_of.as_deref().and_then(|o| ans.get(o))) else {
            continue;
        };
        if let (Some(x), Some(y)) = (a.score, b.score) {
            diffs.push((x as f64 - y as f64).abs());
        }
    }
    println!(
        "## Nhiễu (câu lặp)\n\n{} cặp · lệch trung bình **{:.2}** điểm · trùng khớp {}/{}\n\nChênh lệch giữa hai cách xếp nhỏ hơn mức này thì coi như hoà.\n",
        diffs.len(),
        mean(&diffs),
        diffs.iter().filter(|d| **d == 0.0).count(),
        diffs.len()
    );

    // So cách xếp.
    println!("## So cách xếp (điểm thay được trung bình, 0–3)\n\n| cách xếp | top 1 | top 2 | số câu top 2 |\n|---|---|---|---|");
    for (name, label) in [
        ("current", "Similar hiện tại"),
        ("overall", "3 tầng · Giống tổng thể"),
        ("structure", "3 tầng · Giống cấu trúc"),
        ("details", "3 tầng · Giống chi tiết"),
    ] {
        let at = |k: usize| -> Vec<f64> {
            main.iter()
                .filter(|(it, _)| it.ranks.get(name).copied().flatten().is_some_and(|r| r <= k))
                .map(|(_, a)| a.score.unwrap() as f64)
                .collect()
        };
        let (t1, t2) = (at(1), at(2));
        println!("| {label} | {:.2} | {:.2} | {} |", mean(&t1), mean(&t2), t2.len());
    }
    let ctl: Vec<f64> = main.iter().filter(|(it, _)| it.control).map(|(_, a)| a.score.unwrap() as f64).collect();
    println!("| Đối chứng (hạng 20–60) | — | {:.2} | {} |\n", mean(&ctl), ctl.len());

    // Trọng số từ số đo: score ~ shape_axes + ảnh + feature + finish.
    let fill = |v: Vec<Option<f32>>| -> Vec<f64> {
        let have: Vec<f64> = v.iter().flatten().map(|x| *x as f64).collect();
        let m = if have.is_empty() { 0.0 } else { mean(&have) };
        v.into_iter().map(|x| x.map(|x| x as f64).unwrap_or(m)).collect()
    };
    let cols = [
        ("Tầng 1 · trục dáng", fill(main.iter().map(|(k, _)| k.parts.shape_axes).collect())),
        ("Tầng 1 · ảnh (1−cos)/2", fill(main.iter().map(|(k, _)| k.parts.cos.map(|c| (1.0 - c) / 2.0)).collect())),
        ("Tầng 2 · độ mở, a/g", fill(main.iter().map(|(k, _)| k.parts.feature).collect())),
        ("Tầng 3 · chân, đầu nét", fill(main.iter().map(|(k, _)| k.parts.finish).collect())),
    ];
    let y: Vec<f64> = main.iter().map(|(_, a)| a.score.unwrap() as f64).collect();
    // Chuẩn hoá từng cột (z) để hệ số so được với nhau.
    let z: Vec<(f64, f64)> = cols
        .iter()
        .map(|(_, c)| {
            let m = mean(c);
            let sd = (c.iter().map(|x| (x - m) * (x - m)).sum::<f64>() / c.len().max(1) as f64).sqrt();
            (m, if sd > 1e-9 { sd } else { 1.0 })
        })
        .collect();
    let x: Vec<Vec<f64>> = (0..y.len()).map(|i| cols.iter().zip(&z).map(|((_, c), (m, sd))| (c[i] - m) / sd).collect()).collect();
    println!("## Trọng số học từ điểm của chủ app\n\n### Theo số đo 3 tầng\n\nHệ số âm = khác nhiều ở đó thì điểm thay được giảm. |hệ số| lớn = chủ app coi trọng.\n\n| thành phần | hệ số (chuẩn hoá) | tỉ trọng |\n|---|---|---|");
    if let Some(b) = ols(&x, &y, 1e-3) {
        let tot: f64 = b[1..].iter().map(|v| (-v).max(0.0)).sum::<f64>().max(1e-9);
        for (i, (name, _)) in cols.iter().enumerate() {
            println!("| {name} | {:+.3} | {:.0}% |", b[i + 1], (-b[i + 1]).max(0.0) / tot * 100.0);
        }
        let t1 = (-b[1]).max(0.0) + (-b[2]).max(0.0);
        if t1 > 1e-9 {
            println!(
                "\nGợi ý hệ số (so với tầng 1 = 1): λ₂ ≈ **{:.2}**, λ₃ ≈ **{:.2}** (hiện đang đoán 0,35 / 0,15). Cỡ mẫu nhỏ: chỉ dùng khi dấu và thứ tự hợp lý.",
                (-b[3]).max(0.0) / t1 * (z[0].1 / z[2].1),
                (-b[4]).max(0.0) / t1 * (z[0].1 / z[3].1)
            );
        }
    } else {
        println!("| (không đủ dữ liệu để hồi quy) | | |");
    }

    // Trọng số theo tiêu chí đánh dấu.
    println!("\n### Theo tiêu chí \"khác rõ ở\"\n\nMỗi tiêu chí: số lần đánh dấu, điểm trung bình khi có / không, và mức trừ điểm riêng (hồi quy cùng lúc).\n\n| tiêu chí | đánh dấu | điểm khi có | khi không | trừ riêng |\n|---|---|---|---|---|");
    let tx: Vec<Vec<f64>> = main
        .iter()
        .map(|(_, a)| CRITERIA.iter().map(|(id, _)| if a.ticks.iter().any(|t| t == id) { 1.0 } else { 0.0 }).collect())
        .collect();
    let b = ols(&tx, &y, 0.5);
    for (i, (id, label)) in CRITERIA.iter().enumerate() {
        let on: Vec<f64> = main.iter().filter(|(_, a)| a.ticks.iter().any(|t| t == id)).map(|(_, a)| a.score.unwrap() as f64).collect();
        let off: Vec<f64> = main.iter().filter(|(_, a)| !a.ticks.iter().any(|t| t == id)).map(|(_, a)| a.score.unwrap() as f64).collect();
        let eff = b.as_ref().map(|b| format!("{:+.2}", b[i + 1])).unwrap_or_else(|| "—".into());
        println!("| {label} | {} | {:.2} | {:.2} | {eff} |", on.len(), mean(&on), mean(&off));
    }
    println!("\nKhông chỉnh hệ số theo từng câu lẻ. Đổi code ship chỉ khi cả eval similar_sets lẫn bảng trên đều cho 3 tầng tốt hơn.");
}

fn main() {
    if let (Some(r), Some(k)) = (arg("--score"), arg("--key")) {
        score(Path::new(&r), Path::new(&k));
        return;
    }
    let (Some(gf), Some(out)) = (arg("--gf"), arg("--out")) else {
        eprintln!("cần --gf <google-fonts> --out <thư-mục>, hoặc --score <results.json> --key <key.json>");
        std::process::exit(2);
    };
    let seed = arg("--seed").and_then(|s| s.parse().ok()).unwrap_or(20261204);
    let n_sans = arg("--sans").and_then(|s| s.parse().ok()).unwrap_or(30);
    let n_other = arg("--other").and_then(|s| s.parse().ok()).unwrap_or(10);
    std::fs::create_dir_all(&out).unwrap();
    build(Path::new(&gf), Path::new(&out), seed, n_sans, n_other);
}

const PAGE: &str = include_str!("similar_blind.html");
