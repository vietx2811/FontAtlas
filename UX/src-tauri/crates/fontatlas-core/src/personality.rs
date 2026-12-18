//! Tính cách Aaker: head tuyến tính trên vector ảnh SigLIP2 (font bất kỳ) và nhãn Claude cho họ Google Fonts.
//! Chỉ mức `high` được kiểm chứng; mọi trường hợp khác coi là không có nhãn.
use std::collections::{BTreeMap, HashMap};
use std::sync::LazyLock;

use serde::Deserialize;

/// Thứ tự cố định: khoá DB, DTO và `testVectors` đều theo đây.
pub const DIMS: [&str; 5] = ["sincerity", "excitement", "competence", "sophistication", "ruggedness"];

const MODEL_JSON: &str = include_str!("../../../resources/personality-model.json");
const GF_JSON: &str = include_str!("../../../resources/personality-gf.json");

static MODEL: LazyLock<Model> = LazyLock::new(|| Model::parse(MODEL_JSON).expect("personality-model.json nhúng trong app"));
static GF: LazyLock<GfLabels> = LazyLock::new(|| GfLabels::parse(GF_JSON).expect("personality-gf.json nhúng trong app"));

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Score {
    pub dim: &'static str,
    pub score: f32,
    pub confidence: f32,
    /// Đạt ngưỡng `high` VÀ chiều được hiển thị.
    pub high: bool,
}

#[derive(Debug, Clone)]
struct Head {
    dim: &'static str,
    shown: bool,
    validated: bool,
    w: Vec<f32>,
    b: f32,
    a: f32,
    c: f32,
    high: f32,
    min_confidence: f32,
}

#[derive(Debug, Clone)]
pub struct Model {
    pub model_version: String,
    pub embedding_version: String,
    mean: Vec<f32>,
    std: Vec<f32>,
    l2: bool,
    heads: Vec<Head>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ModelFile {
    format: u32,
    model_version: String,
    embedding_version: String,
    inputs: Vec<String>,
    norm: NormFile,
    dims: Vec<DimFile>,
}

#[derive(Deserialize)]
struct NormFile {
    mean: Vec<f32>,
    std: Vec<f32>,
    #[serde(default)]
    l2: bool,
}

#[derive(Deserialize)]
struct DimFile {
    dim: String,
    shown: bool,
    #[serde(default)]
    validated: bool,
    layers: Vec<LayerFile>,
    confidence: ConfidenceFile,
    levels: LevelsFile,
}

#[derive(Deserialize)]
struct LayerFile {
    w: Vec<Vec<f32>>,
    b: Vec<f32>,
    activation: String,
}

#[derive(Deserialize)]
struct ConfidenceFile {
    kind: String,
    params: PlattFile,
}

#[derive(Deserialize)]
struct PlattFile {
    a: f32,
    c: f32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LevelsFile {
    high: f32,
    min_confidence: f32,
}

fn dim_key(name: &str) -> Result<&'static str, String> {
    DIMS.iter().copied().find(|d| *d == name).ok_or_else(|| format!("chiều lạ: {name}"))
}

impl Model {
    pub fn bundled() -> &'static Model {
        &MODEL
    }

    pub fn parse(json: &str) -> Result<Model, String> {
        let f: ModelFile = serde_json::from_str(json).map_err(|e| e.to_string())?;
        let n = f.norm.mean.len();
        if f.format != 1 || f.inputs != ["embedding"] || n == 0 || f.norm.std.len() != n {
            return Err("định dạng mô hình không hỗ trợ".into());
        }
        let mut heads = Vec::new();
        for d in f.dims {
            let dim = dim_key(&d.dim)?;
            let [layer] = d.layers.as_slice() else { return Err(format!("{dim}: chỉ hỗ trợ một lớp")) };
            let ([w], [b]) = (layer.w.as_slice(), layer.b.as_slice()) else { return Err(format!("{dim}: lớp phải có một đầu ra")) };
            if layer.activation != "none" || w.len() != n || d.confidence.kind != "platt" {
                return Err(format!("{dim}: lớp hoặc độ tin cậy không hỗ trợ"));
            }
            heads.push(Head {
                dim,
                shown: d.shown,
                validated: d.validated,
                w: w.clone(),
                b: *b,
                a: d.confidence.params.a,
                c: d.confidence.params.c,
                high: d.levels.high,
                min_confidence: d.levels.min_confidence,
            });
        }
        heads.sort_by_key(|h| DIMS.iter().position(|d| *d == h.dim));
        Ok(Model { model_version: f.model_version, embedding_version: f.embedding_version, mean: f.norm.mean, std: f.norm.std, l2: f.norm.l2, heads })
    }

    /// `None`: vector sai số chiều (không phải vector của mô hình này).
    pub fn score(&self, v: &[f32]) -> Option<Vec<Score>> {
        if v.len() != self.mean.len() {
            return None;
        }
        let norm = if self.l2 { v.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-12) } else { 1.0 };
        let x: Vec<f32> = v.iter().zip(&self.mean).zip(&self.std).map(|((v, m), s)| (v / norm - m) / s).collect();
        Some(
            self.heads
                .iter()
                .map(|h| {
                    let score = h.w.iter().zip(&x).map(|(w, x)| w * x).sum::<f32>() + h.b;
                    let confidence = 1.0 / (1.0 + (-(h.a * score + h.c)).exp());
                    let high = h.shown && confidence >= h.min_confidence && score >= h.high;
                    Score { dim: h.dim, score, confidence, high }
                })
                .collect(),
        )
    }

    /// Số chiều của vector đầu vào.
    pub fn input_dim(&self) -> usize {
        self.mean.len()
    }

    pub fn shown_dims(&self) -> Vec<&'static str> {
        self.heads.iter().filter(|h| h.shown).map(|h| h.dim).collect()
    }

    pub fn validated_dims(&self) -> Vec<&'static str> {
        self.heads.iter().filter(|h| h.validated).map(|h| h.dim).collect()
    }
}

#[derive(Debug, Clone)]
pub struct GfLabels {
    pub model_version: String,
    pub families: HashMap<String, Vec<Score>>,
    shown: Vec<&'static str>,
    validated: Vec<&'static str>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GfFile {
    format: u32,
    model_version: String,
    shown: BTreeMap<String, bool>,
    #[serde(default)]
    validated: BTreeMap<String, bool>,
    /// họ → chiều → (level, confidence, score)
    families: HashMap<String, BTreeMap<String, (String, f32, f32)>>,
}

fn flags(m: &BTreeMap<String, bool>) -> Result<Vec<&'static str>, String> {
    for name in m.keys() {
        dim_key(name)?;
    }
    Ok(DIMS.iter().copied().filter(|d| m.get(*d) == Some(&true)).collect())
}

impl GfLabels {
    pub fn bundled() -> &'static GfLabels {
        &GF
    }

    pub fn parse(json: &str) -> Result<GfLabels, String> {
        let f: GfFile = serde_json::from_str(json).map_err(|e| e.to_string())?;
        if f.format != 1 {
            return Err("định dạng nhãn không hỗ trợ".into());
        }
        let (shown, validated) = (flags(&f.shown)?, flags(&f.validated)?);
        let mut families = HashMap::new();
        for (name, dims) in f.families {
            let mut out = Vec::new();
            for (dim, (level, confidence, score)) in dims {
                let dim = dim_key(&dim)?;
                out.push(Score { dim, score, confidence, high: level == "high" && shown.contains(&dim) });
            }
            families.insert(name, out);
        }
        Ok(GfLabels { model_version: f.model_version, families, shown, validated })
    }

    /// Nhãn của một họ (tên đúng như trong danh mục Google Fonts).
    pub fn family(&self, name: &str) -> Option<&[Score]> {
        self.families.get(name).filter(|v| !v.is_empty()).map(Vec::as_slice)
    }

    pub fn shown_dims(&self) -> &[&'static str] {
        &self.shown
    }

    pub fn validated_dims(&self) -> &[&'static str] {
        &self.validated
    }
}

const WORDS_JSON: &str = include_str!("../../../resources/personality-words.json");

#[derive(Deserialize)]
struct WordsFile {
    format: u32,
    words: BTreeMap<String, String>,
}

/// Từ khoá (đã gập hoa/thường, dấu, đ) → chiều tính cách.
static WORDS: LazyLock<HashMap<String, &'static str>> = LazyLock::new(|| {
    let f: WordsFile = serde_json::from_str(WORDS_JSON).expect("personality-words.json nhúng trong app");
    assert_eq!(f.format, 1, "personality-words.json: định dạng không hỗ trợ");
    f.words.iter().map(|(w, d)| (fold_word(w), dim_key(d).expect("personality-words.json: chiều lạ"))).collect()
});

fn fold_word(s: &str) -> String {
    use unicode_normalization::UnicodeNormalization;
    s.trim().to_lowercase().replace('đ', "d").nfd().filter(|c| !('\u{300}'..='\u{36f}').contains(c)).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Cả ô tìm kiếm là một từ tính cách (EN/VI, không phân biệt hoa thường và dấu) → chiều của nó. Chỉ nhận khớp nguyên cụm.
pub fn dim_of_word(text: &str) -> Option<&'static str> {
    WORDS.get(&fold_word(text)).copied()
}

#[cfg(test)]
mod word_tests {
    use super::*;

    #[test]
    fn whole_box_words_map_to_a_dimension_ignoring_case_and_marks() {
        assert_eq!(dim_of_word("thô ráp"), Some("ruggedness"));
        assert_eq!(dim_of_word("  THO RAP "), Some("ruggedness"));
        assert_eq!(dim_of_word("Rugged"), Some("ruggedness"));
        assert_eq!(dim_of_word("honest"), Some("sincerity"));
        assert_eq!(dim_of_word("thô"), None);
        assert_eq!(dim_of_word("rough draft"), None);
        assert_eq!(dim_of_word(""), None);
    }

    #[test]
    fn every_listed_word_resolves_to_its_own_dimension() {
        let f: WordsFile = serde_json::from_str(WORDS_JSON).unwrap();
        for (w, d) in &f.words {
            assert_eq!(dim_of_word(w), Some(dim_key(d).unwrap()), "{w}");
        }
    }
}
