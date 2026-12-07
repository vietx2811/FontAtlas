//! Index trong bộ nhớ: chuẩn hoá mọi profile một lần, Similar (quét toàn bộ) và ứng viên ghép cặp.
use std::collections::HashMap;

use rayon::prelude::*;

use crate::embed_index::{ExactEmbeddings, Q8, RERANK_CANDIDATES};
use crate::pair_axes::Thresholds;
use crate::pairing::{
    FamilyFacts, Gate, PairAssessment, PairContext, RankParts, assess, rank_parts,
};
use crate::profile::{AxisId, FaceKey, FaceProfile, Q, Role};
use crate::reference::{IndexError, ReferenceTable};
use crate::similar::{
    EMBED_WEIGHT, ExtraKind, FamilyGroup, GroupWeights, MAX_EMBED_WEIGHT, MIN_SHAPE_DIMS,
    MIN_SHARED_DIMS, SimilarHit, SimilarMode, SimilarOptions, SimilarSource, Tier, TierParams,
    TierParts, axis_distance, combine, embed_cos, extra_term, merge_terms, regularity,
    tier_axis_distance, tiered_score,
};
use crate::superfamily::SuperfamilyTable;

pub struct Index {
    profiles: Vec<FaceProfile>,
    vectors: Vec<[Option<f32>; 16]>,
    confs: Vec<[f32; 16]>,
    by_key: HashMap<FaceKey, usize>,
    families: HashMap<String, FamilyFacts>,
    /// FamilyFacts của họ từng profile (tính sẵn cho pair_candidates).
    facts: Vec<FamilyFacts>,
    /// "Family Style" từng profile — khoá phụ khi xếp hạng.
    names: Vec<String>,
    reference: ReferenceTable,
    superfamilies: SuperfamilyTable,
    thresholds: Thresholds,
    /// Embedding ảnh (int8); f32 không giữ trong profile.
    q8: Q8,
    exact: Option<Box<dyn ExactEmbeddings>>,
    embed_w: f32,
}

/// Ứng viên Similar: (khoảng cách kết hợp, khoảng cách trục, chỉ số, nguồn).
type Cand = (f32, f32, usize, SimilarSource);

fn in_range(v: f32, lo: f32, hi: f32) -> bool {
    v >= lo && v <= hi
}

/// Face này có đóng góp Regular (≈400) / Bold (≈700) cho họ không.
fn face_weights(p: &FaceProfile) -> (bool, bool) {
    let wc = p.weight_class.map(f32::from);
    let range = |t: f32| p.wght_range.is_some_and(|(lo, hi)| in_range(t, lo, hi));
    let named = |n: &str| p.named_instances.iter().any(|x| x.eq_ignore_ascii_case(n));
    let regular = wc.is_some_and(|w| in_range(w, 350.0, 450.0)) || range(400.0) || named("Regular");
    let bold = wc.is_some_and(|w| in_range(w, 650.0, 750.0)) || range(700.0) || named("Bold");
    (regular, bold)
}

/// Face nghiêng: tên kiểu hoặc named instance chứa italic/oblique (không có cờ riêng trong profile).
fn face_italic(p: &FaceProfile) -> bool {
    let hit = |s: &str| {
        let l = s.to_lowercase();
        l.contains("italic") || l.contains("oblique")
    };
    hit(&p.style) || p.named_instances.iter().any(|n| hit(n))
}

impl Index {
    pub fn new(
        mut profiles: Vec<FaceProfile>,
        reference: ReferenceTable,
        superfamilies: SuperfamilyTable,
    ) -> Self {
        // Một đường duy nhất: embedding f32 của profile → int8 trong Index, rồi bỏ f32 (RAM ~dim B/face).
        let embs: Vec<Option<Vec<f32>>> = profiles.iter_mut().map(|p| p.embedding.take()).collect();
        let q8 = Q8::build(&embs);
        drop(embs);
        let vectors = profiles.iter().map(|p| reference.normalize(p)).collect();
        let confs = profiles
            .iter()
            .map(|p| {
                let mut c = [0.0f32; 16];
                for (i, a) in AxisId::ALL.iter().enumerate() {
                    c[i] = p.get(*a).q.conf();
                }
                c
            })
            .collect();
        let by_key = profiles
            .iter()
            .enumerate()
            .map(|(i, p)| (p.key.clone(), i))
            .collect();
        let mut families: HashMap<String, FamilyFacts> = HashMap::new();
        for p in &profiles {
            let (r, b) = face_weights(p);
            let f = families.entry(p.family.clone()).or_insert(FamilyFacts {
                has_regular: false,
                has_bold: false,
                has_italic: false,
            });
            f.has_regular |= r;
            f.has_bold |= b;
            f.has_italic |= face_italic(p);
        }
        let facts = profiles
            .iter()
            .map(|p| {
                families.get(&p.family).copied().unwrap_or(FamilyFacts {
                    has_regular: false,
                    has_bold: false,
                    has_italic: false,
                })
            })
            .collect();
        let names = profiles
            .iter()
            .map(|p| format!("{} {}", p.family, p.style))
            .collect();
        Index {
            facts,
            names,
            profiles,
            vectors,
            confs,
            by_key,
            families,
            reference,
            superfamilies,
            thresholds: Thresholds::v1(),
            q8,
            exact: None,
            embed_w: EMBED_WEIGHT,
        }
    }

    /// Nguồn f32 cho bước xếp lại `RERANK_CANDIDATES` ứng viên đầu. Không có → dùng cos int8.
    pub fn set_exact_source(&mut self, src: Box<dyn ExactEmbeddings>) {
        self.exact = Some(src);
    }

    /// Trọng số ảnh, kẹp vào [0, MAX_EMBED_WEIGHT]; không hữu hạn → mặc định.
    pub fn set_embed_weight(&mut self, w: f32) {
        self.embed_w = if w.is_finite() {
            w.clamp(0.0, MAX_EMBED_WEIGHT)
        } else {
            EMBED_WEIGHT
        };
    }

    pub fn embed_weight(&self) -> f32 {
        self.embed_w
    }

    /// Face có embedding ảnh dùng được trong Index.
    pub fn has_image(&self, k: &FaceKey) -> bool {
        self.by_key.get(k).is_some_and(|&i| self.q8.has(i))
    }

    pub fn profile(&self, k: &FaceKey) -> Option<&FaceProfile> {
        self.by_key.get(k).map(|&i| &self.profiles[i])
    }

    #[doc(hidden)]
    pub fn profiles(&self) -> &[FaceProfile] {
        &self.profiles
    }

    pub fn reference(&self) -> &ReferenceTable {
        &self.reference
    }

    /// Hai face cùng siêu họ (bảng siêu họ + gốc tên họ): coi là MỘT họ khi đếm số họ của một bộ ghép.
    pub fn same_superfamily(&self, a: &FaceKey, b: &FaceKey) -> bool {
        match (self.by_key.get(a), self.by_key.get(b)) {
            (Some(&i), Some(&j)) => {
                i == j
                    || self
                        .superfamilies
                        .related(&self.profiles[i], &self.profiles[j])
            }
            _ => false,
        }
    }

    pub fn family_facts(&self, family: &str) -> FamilyFacts {
        self.families.get(family).copied().unwrap_or(FamilyFacts {
            has_regular: false,
            has_bold: false,
            has_italic: false,
        })
    }

    fn idx(&self, k: &FaceKey) -> Result<usize, IndexError> {
        self.by_key
            .get(k)
            .copied()
            .ok_or_else(|| IndexError::NotFound(k.clone()))
    }

    /// `ew` = trọng số ảnh; `ew <= 0` → chỉ trục (nguồn Axes, bỏ qua cos).
    fn distance(&self, i: usize, j: usize, w: &GroupWeights, ew: f32) -> Option<Cand> {
        let (d, _) = axis_distance(
            &self.vectors[i],
            &self.confs[i],
            &self.vectors[j],
            &self.confs[j],
            w,
        )?;
        let cos = if ew > 0.0 { self.q8.cos(i, j) } else { None };
        Some(match cos {
            Some(c) => (combine(d, c, ew), d, j, SimilarSource::AxesAndImage),
            None => (d, d, j, SimilarSource::Axes),
        })
    }

    /// Xếp lại bằng f32: đọc vector của query + ứng viên có ảnh, tính lại khoảng cách kết hợp.
    fn rerank_exact(&self, qi: usize, cands: &mut [Cand], ew: f32) {
        let Some(src) = self.exact.as_ref() else {
            return;
        };
        if ew <= 0.0 || !self.q8.has(qi) {
            return;
        }
        let idx: Vec<usize> = cands
            .iter()
            .enumerate()
            .filter(|(_, c)| c.3 == SimilarSource::AxesAndImage)
            .map(|(n, _)| n)
            .collect();
        let mut keys = vec![self.profiles[qi].key.clone()];
        keys.extend(idx.iter().map(|&n| self.profiles[cands[n].2].key.clone()));
        let got = src.fetch(&keys);
        // Chỉ dùng vector đúng số chiều của Index (tránh nhầm sang không gian khác, vd. vector thô 768).
        let dim = self.q8.dim();
        let Some(Some(qv)) = got
            .first()
            .filter(|v| v.as_ref().is_some_and(|v| v.len() == dim))
        else {
            return;
        };
        for (&n, v) in idx.iter().zip(got.iter().skip(1)) {
            if let Some(c) = embed_cos(Some(qv), v.as_deref().filter(|v| v.len() == dim)) {
                cands[n].0 = combine(cands[n].1, c, ew);
            }
        }
    }

    /// "Giống ở" / "Khác ở" trên các trục cả hai đo thật (Measured).
    fn explain(&self, i: usize, j: usize) -> (Vec<AxisId>, Vec<AxisId>) {
        let mut d: Vec<(f32, AxisId)> = AxisId::ALL
            .iter()
            .enumerate()
            .filter(|(_, a)| {
                self.profiles[i].get(**a).q == Q::Measured
                    && self.profiles[j].get(**a).q == Q::Measured
            })
            .filter_map(|(k, a)| Some(((self.vectors[i][k]? - self.vectors[j][k]?).abs(), *a)))
            .filter(|(x, _)| x.is_finite())
            .collect();
        d.sort_by(|x, y| x.0.total_cmp(&y.0));
        let same = d
            .iter()
            .filter(|x| x.0 <= 0.10)
            .take(3)
            .map(|x| x.1)
            .collect();
        let differ = d
            .iter()
            .rev()
            .filter(|x| x.0 >= 0.25)
            .take(3)
            .map(|x| x.1)
            .collect();
        (same, differ)
    }

    /// Similar gom theo họ (`FaceProfile.family` = typographic family trước, rồi family): mỗi họ một mục
    /// gồm face đại diện gần nhất và danh sách face của họ; BỎ họ của font đang chọn (cả superfamily nếu
    /// cùng typographic family). Phân trang theo họ (`offset`, `limit` đếm họ). `o.k` bị bỏ qua;
    /// xếp toàn bộ ứng viên trước khi gom họ để mọi trang dùng chung một thứ tự.
    pub fn similar_families(
        &self,
        q: &FaceKey,
        o: &SimilarOptions,
        filter: &dyn Fn(&FaceProfile) -> bool,
        offset: usize,
        limit: usize,
    ) -> Result<Vec<FamilyGroup>, IndexError> {
        let qi = self.idx(q)?;
        let own = self.profiles[qi].family.clone();
        let pool = self.profiles.len();
        let f2 = |p: &FaceProfile| p.family != own && filter(p);
        let hits = match self.similar_with(q, &SimilarOptions { k: pool, ..*o }, &f2) {
            Ok(h) => h,
            Err(IndexError::NotComparable(_))
                if o.embed_weight != Some(0.0) && self.has_image(q) =>
            {
                self.similar_image_only(q, pool, &f2)?
            }
            Err(e) => return Err(e),
        };
        let mut order: Vec<String> = Vec::new();
        let mut reps: HashMap<String, SimilarHit> = HashMap::new();
        for h in hits {
            let Some(p) = self.profile(&h.key) else {
                continue;
            };
            if !reps.contains_key(&p.family) {
                order.push(p.family.clone());
                reps.insert(p.family.clone(), h);
            }
        }
        let wanted: std::collections::HashSet<&String> =
            order.iter().skip(offset).take(limit).collect();
        let mut members: HashMap<&str, Vec<FaceKey>> = HashMap::new();
        for p in &self.profiles {
            if wanted.contains(&p.family) && filter(p) {
                members
                    .entry(p.family.as_str())
                    .or_default()
                    .push(p.key.clone());
            }
        }
        Ok(order
            .iter()
            .skip(offset)
            .take(limit)
            .filter_map(|fam| {
                let rep = reps.remove(fam)?;
                let mut faces = members.remove(fam.as_str()).unwrap_or_default();
                faces.sort();
                faces.dedup();
                Some(FamilyGroup {
                    family: fam.clone(),
                    count: faces.len().max(1),
                    representative: rep,
                    faces,
                })
            })
            .collect())
    }

    /// Face "gần Regular nhất" của một họ trong các face qua `filter` (đứng trước nghiêng, gần wght 400).
    fn regular_idx(&self, family: &str, filter: &dyn Fn(&FaceProfile) -> bool) -> Option<usize> {
        self.profiles
            .iter()
            .enumerate()
            .filter(|(_, p)| p.family == family && filter(p))
            .map(|(j, p)| {
                let r = regularity(p.weight_class, p.wght_range, face_italic(p), &p.style);
                (r, j)
            })
            .min_by(|a, b| {
                a.0.total_cmp(&b.0)
                    .then_with(|| self.profiles[a.1].key.cmp(&self.profiles[b.1].key))
            })
            .map(|x| x.1)
    }

    /// Face đại diện Regular của họ (dùng cho tầng 1 và trang chấm mù).
    pub fn regular_face(&self, family: &str) -> Option<FaceKey> {
        self.regular_idx(family, &|_| true)
            .map(|j| self.profiles[j].key.clone())
    }

    fn tier_parts_ij(&self, i: usize, j: usize, p: &TierParams) -> TierParts {
        let (vi, ci, vj, cj) = (
            &self.vectors[i],
            &self.confs[i],
            &self.vectors[j],
            &self.confs[j],
        );
        let shape_axes = tier_axis_distance(
            vi,
            ci,
            vj,
            cj,
            Tier::Shape,
            &p.shape_weights,
            MIN_SHAPE_DIMS,
        )
        .map(|x| x.0);
        let ew = if p.embed_weight.is_finite() {
            p.embed_weight.clamp(0.0, MAX_EMBED_WEIGHT)
        } else {
            self.embed_w
        };
        let cos = if ew > 0.0 { self.q8.cos(i, j) } else { None };
        let shape = shape_axes.map(|d| match cos {
            Some(c) => combine(d, c, ew),
            None => d,
        });
        let unit = GroupWeights::default();
        let axis_term = |t: Tier| {
            tier_axis_distance(vi, ci, vj, cj, t, &unit, 1).map(|(d, n)| (d * d, n as f32))
        };
        let (a, b) = (&self.profiles[i], &self.profiles[j]);
        let rd = |r: &crate::profile::Reading| (r.value, r.q.conf());
        let mut fx = Vec::new();
        for (x, y) in [
            (rd(&a.a_storeys), rd(&b.a_storeys)),
            (rd(&a.g_storeys), rd(&b.g_storeys)),
        ] {
            if let Some(t) = extra_term(x.0, x.1, y.0, y.1, ExtraKind::Storeys) {
                fx.push(t);
            }
        }
        let feature = merge_terms(axis_term(Tier::Feature), &fx);
        let (x, y) = (rd(&a.terminal), rd(&b.terminal));
        let gx: Vec<(f32, f32)> = extra_term(x.0, x.1, y.0, y.1, ExtraKind::Ratio)
            .into_iter()
            .collect();
        let finish = merge_terms(axis_term(Tier::Finish), &gx);
        TierParts {
            shape_axes,
            cos,
            shape,
            feature,
            finish,
        }
    }

    /// Thành phần khoảng cách 3 tầng giữa hai face cụ thể (không đổi sang Regular).
    pub fn tier_parts(
        &self,
        a: &FaceKey,
        b: &FaceKey,
        mode: SimilarMode,
    ) -> Result<TierParts, IndexError> {
        Ok(self.tier_parts_ij(self.idx(a)?, self.idx(b)?, &mode.params()))
    }

    /// Similar 3 tầng, gom theo họ (PLAN2). Khác `similar_families`:
    /// - So **bản Regular** của họ font gốc với bản Regular của từng họ khác (face đứng, gần wght 400),
    ///   dù người dùng đang chọn Bold hay Italic.
    /// - Tầng 1 (dáng tổng thể + ảnh) xếp mọi họ; tầng 2–3 chỉ xếp lại trong `top_k` họ đầu, điểm
    ///   d₁ + λ₂·d₂ + λ₃·d₃; phần sau top-K giữ thứ tự tầng 1.
    ///
    /// Thiếu d₂/d₃ → dùng trung vị của các ứng viên top-K có số đo (không thưởng, không phạt).
    /// CHƯA dùng trong app: chờ eval + chấm mù đợt 2.
    pub fn similar_families_tiered(
        &self,
        q: &FaceKey,
        mode: SimilarMode,
        filter: &dyn Fn(&FaceProfile) -> bool,
        offset: usize,
        limit: usize,
    ) -> Result<Vec<FamilyGroup>, IndexError> {
        let p = mode.params();
        self.similar_families_tiered_with(q, &p, filter, offset, limit)
    }

    pub fn similar_families_tiered_with(
        &self,
        q: &FaceKey,
        p: &TierParams,
        filter: &dyn Fn(&FaceProfile) -> bool,
        offset: usize,
        limit: usize,
    ) -> Result<Vec<FamilyGroup>, IndexError> {
        let qi = self.idx(q)?;
        let own = self.profiles[qi].family.clone();
        let rq = self.regular_idx(&own, &|_| true).unwrap_or(qi);
        let shape_dims = AxisId::ALL
            .iter()
            .enumerate()
            .filter(|(k, a)| a.tier() == Tier::Shape && self.vectors[rq][*k].is_some())
            .count();
        if shape_dims < MIN_SHAPE_DIMS {
            return Err(IndexError::NotComparable(q.clone()));
        }
        // Đại diện Regular của mỗi họ khác (trong các face qua filter).
        let mut reps: HashMap<&str, usize> = HashMap::new();
        for (j, pr) in self.profiles.iter().enumerate() {
            if pr.family == own || !filter(pr) {
                continue;
            }
            let r = regularity(pr.weight_class, pr.wght_range, face_italic(pr), &pr.style);
            reps.entry(pr.family.as_str())
                .and_modify(|cur| {
                    let c = &self.profiles[*cur];
                    let rc = regularity(c.weight_class, c.wght_range, face_italic(c), &c.style);
                    if r < rc || (r == rc && pr.key < c.key) {
                        *cur = j;
                    }
                })
                .or_insert(j);
        }
        let ew = if p.embed_weight.is_finite() {
            p.embed_weight.clamp(0.0, MAX_EMBED_WEIGHT)
        } else {
            self.embed_w
        };
        let mut parts: HashMap<usize, TierParts> = HashMap::new();
        let mut cands: Vec<Cand> = Vec::new();
        let mut img_cos: Vec<f32> = Vec::new();
        for &j in reps.values() {
            let t = self.tier_parts_ij(rq, j, p);
            let Some(d1) = t.shape else { continue };
            let src = if t.cos.is_some() {
                img_cos.push(t.cos.unwrap_or(0.0));
                SimilarSource::AxesAndImage
            } else {
                SimilarSource::Axes
            };
            cands.push((d1, t.shape_axes.unwrap_or(d1), j, src));
            parts.insert(j, t);
        }
        // Ứng viên chưa có ảnh khi query có ảnh: cos trung tính = trung vị (như similar_with).
        if ew > 0.0 && !img_cos.is_empty() {
            let mid = img_cos.len() / 2;
            let (_, m, _) = img_cos.select_nth_unstable_by(mid, |a, b| a.total_cmp(b));
            let c_hat = *m;
            for c in cands.iter_mut().filter(|c| c.3 == SimilarSource::Axes) {
                c.0 = combine(c.1, c_hat, ew);
            }
        }
        let by = |a: &Cand, b: &Cand| {
            a.0.total_cmp(&b.0)
                .then_with(|| self.profiles[a.2].key.cmp(&self.profiles[b.2].key))
        };
        cands.sort_by(by);
        let k = p.top_k.min(cands.len());
        let m = k.max(RERANK_CANDIDATES).min(cands.len());
        self.rerank_exact(rq, &mut cands[..m], ew);
        cands[..m].sort_by(by);
        // Tầng 2–3 trong top-K.
        let med = |xs: Vec<f32>| -> f32 {
            let mut xs = xs;
            if xs.is_empty() {
                return 0.0;
            }
            xs.sort_by(|a, b| a.total_cmp(b));
            xs[xs.len() / 2]
        };
        let top: Vec<usize> = cands[..k].iter().map(|c| c.2).collect();
        let m2 = med(top.iter().filter_map(|j| parts[j].feature).collect());
        let m3 = med(top.iter().filter_map(|j| parts[j].finish).collect());
        for c in cands[..k].iter_mut() {
            let t = &parts[&c.2];
            c.0 = tiered_score(c.0, t.feature.unwrap_or(m2), t.finish.unwrap_or(m3), p);
        }
        cands[..k].sort_by(by);
        let page: Vec<&Cand> = cands.iter().skip(offset).take(limit).collect();
        let wanted: std::collections::HashSet<&str> = page
            .iter()
            .map(|c| self.profiles[c.2].family.as_str())
            .collect();
        let mut members: HashMap<&str, Vec<FaceKey>> = HashMap::new();
        for pr in &self.profiles {
            if wanted.contains(pr.family.as_str()) && filter(pr) {
                members
                    .entry(pr.family.as_str())
                    .or_default()
                    .push(pr.key.clone());
            }
        }
        Ok(page
            .into_iter()
            .map(|&(d, _, j, source)| {
                let fam = self.profiles[j].family.clone();
                let mut faces = members.remove(fam.as_str()).unwrap_or_default();
                faces.sort();
                faces.dedup();
                let (same, differ) = self.explain(rq, j);
                FamilyGroup {
                    count: faces.len().max(1),
                    family: fam,
                    representative: SimilarHit {
                        key: self.profiles[j].key.clone(),
                        distance: d,
                        source,
                        same,
                        differ,
                    },
                    faces,
                }
            })
            .collect())
    }

    pub fn similar(
        &self,
        q: &FaceKey,
        w: &GroupWeights,
        k: usize,
        filter: &dyn Fn(&FaceProfile) -> bool,
    ) -> Result<Vec<SimilarHit>, IndexError> {
        let o = SimilarOptions {
            weights: *w,
            embed_weight: None,
            k,
        };
        self.similar_with(q, &o, filter)
    }

    /// Similar theo tuỳ chọn; `embed_weight = Some(0.0)` → chỉ trục.
    pub fn similar_with(
        &self,
        q: &FaceKey,
        o: &SimilarOptions,
        filter: &dyn Fn(&FaceProfile) -> bool,
    ) -> Result<Vec<SimilarHit>, IndexError> {
        let (w, k) = (&o.weights, o.k);
        let ew = match o.embed_weight {
            Some(x) if x.is_finite() => x.clamp(0.0, MAX_EMBED_WEIGHT),
            _ => self.embed_w,
        };
        let qi = self.idx(q)?;
        if self.vectors[qi].iter().filter(|v| v.is_some()).count() < MIN_SHARED_DIMS {
            return Err(IndexError::NotComparable(q.clone()));
        }
        let mut cands: Vec<Cand> = Vec::new();
        let mut img_cos: Vec<f32> = Vec::new();
        for j in 0..self.profiles.len() {
            if j == qi || !filter(&self.profiles[j]) {
                continue;
            }
            if let Some(c) = self.distance(qi, j, w, ew) {
                if c.3 == SimilarSource::AxesAndImage
                    && let Some(x) = self.q8.cos(qi, j)
                {
                    img_cos.push(x);
                }
                cands.push(c);
            }
        }
        // Query có ảnh: ứng viên chưa có ảnh (vd. đang chờ embed) nhận cos trung tính = trung vị cos của
        // query với các ứng viên có ảnh, để hai nhóm cùng một thang khoảng cách. Nguồn vẫn là Axes.
        if !img_cos.is_empty() {
            let mid = img_cos.len() / 2;
            let (_, m, _) = img_cos.select_nth_unstable_by(mid, |a, b| a.total_cmp(b));
            let c_hat = *m;
            for c in cands.iter_mut().filter(|c| c.3 == SimilarSource::Axes) {
                c.0 = combine(c.1, c_hat, ew);
            }
        }
        let by = |a: &Cand, b: &Cand| {
            a.0.total_cmp(&b.0)
                .then_with(|| self.profiles[a.2].key.cmp(&self.profiles[b.2].key))
        };
        // Lượt 1 (int8): giữ max(k, RERANK_CANDIDATES) ứng viên; lượt 2: xếp lại f32 nếu có nguồn.
        let m = k.max(RERANK_CANDIDATES);
        if cands.len() > m {
            cands.select_nth_unstable_by(m - 1, by);
            cands.truncate(m);
        }
        self.rerank_exact(qi, &mut cands, ew);
        cands.sort_by(by);
        cands.truncate(k);
        Ok(cands
            .into_iter()
            .map(|(d, _, j, source)| {
                let (same, differ) = self.explain(qi, j);
                SimilarHit {
                    key: self.profiles[j].key.clone(),
                    distance: d,
                    source,
                    same,
                    differ,
                }
            })
            .collect())
    }

    /// Similar chỉ theo ảnh, dùng khi `similar_with` trả `NotComparable` mà font gốc có embedding.
    /// Khoảng cách = 1 − cos (xếp lại bằng f32 khi có nguồn exact); bỏ chính nó và face chưa có ảnh;
    /// `same`/`differ` rỗng. Font gốc không có ảnh → `NotComparable`.
    pub fn similar_image_only(
        &self,
        q: &FaceKey,
        k: usize,
        filter: &dyn Fn(&FaceProfile) -> bool,
    ) -> Result<Vec<SimilarHit>, IndexError> {
        let qi = self.idx(q)?;
        if !self.q8.has(qi) {
            return Err(IndexError::NotComparable(q.clone()));
        }
        let mut cands: Vec<Cand> = (0..self.profiles.len())
            .filter(|&j| j != qi && filter(&self.profiles[j]))
            .filter_map(|j| {
                let d = 1.0 - self.q8.cos(qi, j)?;
                Some((d, d, j, SimilarSource::Image))
            })
            .collect();
        let by = |a: &Cand, b: &Cand| {
            a.0.total_cmp(&b.0)
                .then_with(|| self.profiles[a.2].key.cmp(&self.profiles[b.2].key))
        };
        let m = k.max(RERANK_CANDIDATES);
        if cands.len() > m {
            cands.select_nth_unstable_by(m - 1, by);
            cands.truncate(m);
        }
        if let Some(src) = self.exact.as_ref() {
            let mut keys = vec![self.profiles[qi].key.clone()];
            keys.extend(cands.iter().map(|c| self.profiles[c.2].key.clone()));
            let got = src.fetch(&keys);
            let dim = self.q8.dim();
            if let Some(Some(qv)) = got
                .first()
                .filter(|v| v.as_ref().is_some_and(|v| v.len() == dim))
            {
                for (c, v) in cands.iter_mut().zip(got.iter().skip(1)) {
                    if let Some(x) = embed_cos(Some(qv), v.as_deref().filter(|v| v.len() == dim)) {
                        c.0 = 1.0 - x;
                    }
                }
            }
        }
        cands.sort_by(by);
        cands.truncate(k);
        Ok(cands
            .into_iter()
            .map(|(d, _, j, source)| SimilarHit {
                key: self.profiles[j].key.clone(),
                distance: d,
                source,
                same: Vec::new(),
                differ: Vec::new(),
            })
            .collect())
    }

    fn ctx(&self, project_vi: bool) -> PairContext<'_> {
        PairContext {
            thresholds: &self.thresholds,
            reference: &self.reference,
            superfamilies: &self.superfamilies,
            project_vi,
        }
    }

    fn body_facts(
        &self,
        a: &FaceProfile,
        ra: Role,
        b: &FaceProfile,
        rb: Role,
    ) -> Option<FamilyFacts> {
        if rb == Role::Body {
            Some(self.family_facts(&b.family))
        } else if ra == Role::Body {
            Some(self.family_facts(&a.family))
        } else {
            None
        }
    }

    pub fn assess_pair(
        &self,
        a: &FaceKey,
        ra: Role,
        b: &FaceKey,
        rb: Role,
        project_vi: bool,
    ) -> Result<PairAssessment, IndexError> {
        let (pa, pb) = (&self.profiles[self.idx(a)?], &self.profiles[self.idx(b)?]);
        let facts = self.body_facts(pa, ra, pb, rb);
        Ok(assess(
            pa,
            ra,
            pb,
            rb,
            facts.as_ref(),
            &self.ctx(project_vi),
        ))
    }

    pub fn pair_candidates(
        &self,
        q: &FaceKey,
        q_role: Role,
        cand_role: Role,
        project_vi: bool,
        k: usize,
    ) -> Result<Vec<(FaceKey, PairAssessment)>, IndexError> {
        self.pair_candidates_filtered(q, q_role, cand_role, project_vi, k, &|_| true)
    }

    /// Như `pair_candidates`; `filter` áp TRƯỚC `assess` (lọc theo collection, face missing…).
    pub fn pair_candidates_filtered(
        &self,
        q: &FaceKey,
        q_role: Role,
        cand_role: Role,
        project_vi: bool,
        k: usize,
        filter: &(dyn Fn(&FaceProfile) -> bool + Sync),
    ) -> Result<Vec<(FaceKey, PairAssessment)>, IndexError> {
        self.pair_candidates_gated(q, q_role, cand_role, project_vi, k, filter, None)
    }

    /// Như `pair_candidates_filtered`, thêm `gate`: chỉ giữ ứng viên đúng cổng, áp TRƯỚC khi cắt top-k
    /// (lọc sau khi cắt sẽ mất hết ứng viên khi top-k toàn cổng khác).
    #[allow(clippy::too_many_arguments)]
    pub fn pair_candidates_gated(
        &self,
        q: &FaceKey,
        q_role: Role,
        cand_role: Role,
        project_vi: bool,
        k: usize,
        filter: &(dyn Fn(&FaceProfile) -> bool + Sync),
        gate: Option<Gate>,
    ) -> Result<Vec<(FaceKey, PairAssessment)>, IndexError> {
        let qi = self.idx(q)?;
        let pq = &self.profiles[qi];
        // H1 lọc trước: face truy vấn thiếu tiếng Việt → mọi cặp Blocked; ứng viên thiếu → Blocked.
        if project_vi && pq.vi_missing > 0 {
            return Ok(Vec::new());
        }
        let ctx = self.ctx(project_vi);
        // Cos ảnh (int8) chỉ là tie-break ở bước 5 của rank_key; không ảnh hưởng cổng.
        let cos = |j: usize| self.q8.cos(qi, j);
        // FamilyFacts của bên Body (giống body_facts, nhưng tra mảng tính sẵn).
        let facts = |j: usize| {
            if cand_role == Role::Body {
                Some(self.facts[j])
            } else if q_role == Role::Body {
                Some(self.facts[qi])
            } else {
                None
            }
        };
        // Song song theo ứng viên; collect giữ thứ tự nên kết quả xác định.
        let mut keyed: Vec<(RankParts, usize, PairAssessment)> = self
            .profiles
            .par_iter()
            .enumerate()
            .filter(|(j, pc)| *j != qi && !(project_vi && pc.vi_missing > 0) && filter(pc))
            .filter_map(|(j, pc)| {
                let x = assess(pq, q_role, pc, cand_role, facts(j).as_ref(), &ctx);
                (x.gate != Gate::Blocked && gate.is_none_or(|g| x.gate == g))
                    .then(|| (rank_parts(&x, cos(j)), j, x))
            })
            .collect();
        // Cùng thứ tự với rank_key (phần số, rồi tên), rồi key.
        let by = |a: &(RankParts, usize, PairAssessment),
                  b: &(RankParts, usize, PairAssessment)| {
            a.0.cmp(&b.0)
                .then_with(|| self.names[a.1].cmp(&self.names[b.1]))
                .then_with(|| self.profiles[a.1].key.cmp(&self.profiles[b.1].key))
        };
        // Thứ tự toàn phần → chọn top-k rồi sort riêng phần đó cho ra đúng top-k của sort toàn bộ.
        if k > 0 && keyed.len() > k {
            keyed.select_nth_unstable_by(k - 1, by);
            keyed.truncate(k);
        }
        keyed.sort_by(by);
        Ok(keyed
            .into_iter()
            .take(k)
            .map(|(_, j, x)| (self.profiles[j].key.clone(), x))
            .collect())
    }
}
