//! Thẻ family dùng chung cho Library và Online Sources: MỘT danh sách thẻ, MỘT truy vấn/facet (xem `dto::family_cards`).
//! Nguồn dữ liệu: face trong Library (store) + danh mục Google Fonts (cache, không mạng). Họ Google đã tải CHỈ hiện một lần
//! (thẻ `google`, có face thật); họ Library là mọi face còn lại. Họ chưa tải không có số đo (`measured = false`, `class = null`).
//! Yêu thích/tag theo họ: họ Library áp cho mọi face của họ; họ Google/Adobe lưu theo khoá họ (`family_favorites`/`family_tags`)
//! và face của họ thừa hưởng khi được tải (`inherit_marks`).
use crate::services::card_facts::{class_of_category, match_catalogue, CardFacts, Match};
use crate::services::gf_preview_queue::Priority;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use fontatlas_gfonts::index::norm;
use fontatlas_store::{FaceKey, vi_fold};

use crate::dto::family_cards::*;
use crate::dto::library::{FaceKeyDto, FaceQueryDto, FaceRowDto};
use crate::error::CmdError;
use crate::services::card_variation::{Variation, catalogue_coords};
use crate::services::{gf, library};
use crate::state::AppState;

const MAX_PAGE: u32 = 500;
const STYLES_IN_CARD: usize = 64;

fn src_str(s: FamilySourceDto) -> &'static str {
    match s {
        FamilySourceDto::Library => "library",
        FamilySourceDto::Google => "google",
        FamilySourceDto::Adobe => "adobe",
    }
}

fn lower(s: &str) -> String {
    s.trim().to_lowercase()
}

/// Mọi hàng face không thiếu của Library, theo trang 1000.
fn all_rows(state: &AppState) -> Result<Vec<FaceRowDto>, CmdError> {
    let mut out = Vec::new();
    let mut offset = 0u32;
    loop {
        let q = FaceQueryDto { offset, limit: 1000, ..Default::default() };
        let page = library::query_faces(state, &q)?;
        let n = page.items.len() as u32;
        out.extend(page.items);
        offset += n;
        if n == 0 || offset as u64 >= page.total {
            break;
        }
    }
    Ok(out)
}

fn active_set(state: &AppState) -> HashSet<Vec<u8>> {
    state
        .with_store(|s| {
            let mut st = s.conn().prepare("SELECT hash FROM u.activation_state WHERE state = 'active'").map_err(fontatlas_store::StoreError::from)?;
            let v = st.query_map([], |r| r.get::<_, Vec<u8>>(0)).map_err(fontatlas_store::StoreError::from)?.filter_map(Result::ok).collect();
            Ok(v)
        })
        .unwrap_or_default()
}

fn key_of(r: &FaceRowDto) -> Option<FaceKey> {
    FaceKey::from_hex(&r.hash_hex, r.face_index).ok()
}

fn vi_of(rows: &[&FaceRowDto]) -> (FamilyViDto, Option<u32>) {
    let full = rows.iter().filter(|r| r.vi_status == "full").count();
    let part = rows.iter().filter(|r| r.vi_status == "precomposed_only" || r.vi_status == "marks_only").count();
    let miss = rows.iter().map(|r| r.vi_missing).max();
    let vi = if full == rows.len() && !rows.is_empty() {
        FamilyViDto::Full
    } else if full + part > 0 {
        FamilyViDto::Partial
    } else {
        FamilyViDto::None
    };
    (vi, miss)
}

fn license_of(rows: &[&FaceRowDto]) -> (String, bool) {
    let c = rows.first().map(|r| r.license_class.as_str()).unwrap_or("unknown");
    let name = match c {
        "ofl" => "OFL",
        "apache" => "Apache",
        "other" => "Other",
        _ => "Unknown",
    };
    (name.to_string(), matches!(c, "other" | "unknown"))
}

/// Trục fvar và nhà thiết kế (name ID 9) của từng face, theo `face_id`: một truy vấn cho cả Library.
type Extras = HashMap<i64, (Option<String>, Vec<CardAxisDto>, Variation)>;

fn extras(state: &AppState) -> Extras {
    state
        .with_store(|st| {
            let mut q = st
                .conn()
                .prepare(
                    "SELECT f.face_id, f.designer,
                            CASE WHEN f.is_variable = 1 THEN (SELECT json_extract(a.metadata_json, '$.axes') FROM analyses a
                                 WHERE a.hash = fi.hash AND a.face_index = f.face_index AND json_valid(a.metadata_json)
                                 ORDER BY a.analyzed_at DESC, a.rowid DESC LIMIT 1) END,
                            CASE WHEN f.is_variable = 1 THEN (SELECT json_extract(a.metadata_json, '$.named_instance_coords') FROM analyses a
                                 WHERE a.hash = fi.hash AND a.face_index = f.face_index AND json_valid(a.metadata_json)
                                 ORDER BY a.analyzed_at DESC, a.rowid DESC LIMIT 1) END
                     FROM faces f JOIN files fi ON fi.file_id = f.file_id
                     WHERE f.is_variable = 1 OR f.designer IS NOT NULL",
                )
                .map_err(fontatlas_store::StoreError::from)?;
            let rows = q
                .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Option<String>>(1)?, r.get::<_, Option<String>>(2)?, r.get::<_, Option<String>>(3)?)))
                .map_err(fontatlas_store::StoreError::from)?;
            let mut out = Extras::new();
            for (id, designer, axes, instances) in rows.flatten() {
                let variation = Variation::parse(axes.as_deref(), instances.as_deref());
                let ax: Vec<CardAxisDto> = axes
                    .and_then(|j| serde_json::from_str::<Vec<serde_json::Value>>(&j).ok())
                    .map(|v| {
                        v.iter()
                            .filter_map(|a| Some(CardAxisDto { tag: a.get("tag")?.as_str()?.to_string(), min: a.get("min")?.as_f64()?, max: a.get("max")?.as_f64()? }))
                            .collect()
                    })
                    .unwrap_or_default();
                out.insert(id, (designer.map(|d| d.trim().to_string()).filter(|d| !d.is_empty()), ax, variation));
            }
            Ok(out)
        })
        .unwrap_or_default()
}

/// Gộp trục của các face (hợp theo tag, khoảng rộng nhất) và nhà thiết kế khác nhau.
fn merge_extras(rows: &[&FaceRowDto], ex: &Extras) -> (Vec<String>, Vec<CardAxisDto>) {
    let mut designers: Vec<String> = Vec::new();
    let mut axes: Vec<CardAxisDto> = Vec::new();
    for r in rows {
        let Some((d, ax, _)) = ex.get(&r.face_id) else { continue };
        if let Some(d) = d
            && !designers.iter().any(|x| x.eq_ignore_ascii_case(d))
        {
            designers.push(d.clone());
        }
        for a in ax {
            match axes.iter_mut().find(|x| x.tag == a.tag) {
                Some(x) => {
                    x.min = x.min.min(a.min);
                    x.max = x.max.max(a.max);
                }
                None => axes.push(a.clone()),
            }
        }
    }
    axes.sort_by(|a, b| a.tag.cmp(&b.tag));
    (designers, axes)
}

fn style_name(r: &FaceRowDto) -> String {
    r.subfamily.clone().or_else(|| r.full_name.clone()).unwrap_or_else(|| "Regular".into())
}

struct Marks {
    google_fav: HashSet<String>,
    adobe_fav: HashSet<String>,
    fam_tags: HashMap<(&'static str, String), Vec<i64>>,
    face_tags: HashMap<FaceKey, Vec<i64>>,
}

fn marks(state: &AppState) -> Marks {
    let mut m = Marks { google_fav: HashSet::new(), adobe_fav: HashSet::new(), fam_tags: HashMap::new(), face_tags: HashMap::new() };
    let _ = state.with_user(|u| {
        m.google_fav = u.family_favorites("google")?;
        m.adobe_fav = u.family_favorites("adobe")?;
        for (src, name) in [("google", "google"), ("adobe", "adobe")] {
            for (k, t) in u.family_tag_pairs(src)? {
                m.fam_tags.entry((name, k)).or_default().push(t);
            }
        }
        for (k, t) in u.face_tag_pairs()? {
            m.face_tags.entry(k).or_default().push(t);
        }
        Ok(())
    });
    m
}

fn tags_all_faces(m: &Marks, keys: &[FaceKey]) -> Vec<i64> {
    let mut it = keys.iter().map(|k| m.face_tags.get(k).cloned().unwrap_or_default());
    let Some(mut acc) = it.next() else { return Vec::new() };
    for t in it {
        acc.retain(|x| t.contains(x));
    }
    acc.sort_unstable();
    acc.dedup();
    acc
}

/// Dựng toàn bộ thẻ (Library + danh mục Google). Chưa có bộ nhớ đệm: đo ở `family_cards_bench`.
/// Giao (mọi style đã đo phủ) và phần hợp-trừ-giao (chỉ một số style phủ) của `scripts` các face trong họ.
/// Face `None` (chưa tính độ phủ) bị bỏ qua; không face nào có dữ liệu → `(None, None)`. Thứ tự giữ theo face đầu, rồi theo thứ tự gặp.
pub(crate) fn family_scripts<'a>(faces: impl Iterator<Item = Option<&'a Vec<String>>>) -> (Option<Vec<String>>, Option<Vec<String>>) {
    let mut inter: Option<Vec<String>> = None;
    let mut union: Vec<String> = Vec::new();
    for s in faces.flatten() {
        for x in s {
            if !union.contains(x) {
                union.push(x.clone());
            }
        }
        match inter.as_mut() {
            None => inter = Some(s.clone()),
            Some(i) => i.retain(|x| s.contains(x)),
        }
    }
    let Some(inter) = inter else { return (None, None) };
    let some: Vec<String> = union.into_iter().filter(|x| !inter.contains(x)).collect();
    (Some(inter), (!some.is_empty()).then_some(some))
}

/// "Có lẽ là" của họ: khi class hiệu lực của họ là uncertain, lớp `likely` phổ biến nhất giữa các face (hoà → tên nhỏ hơn).
fn likely_of(class: Option<&str>, rs: &[&FaceRowDto]) -> Option<String> {
    if class != Some("uncertain") {
        return None;
    }
    let mut counts: HashMap<&str, u32> = HashMap::new();
    for l in rs.iter().filter_map(|r| r.likely.as_deref()) {
        *counts.entry(l).or_default() += 1;
    }
    counts.into_iter().max_by(|a, b| a.1.cmp(&b.1).then(b.0.cmp(a.0))).map(|(c, _)| c.to_string())
}

fn build_cards_uncached(state: &AppState) -> Result<Built, CmdError> {
    let rows = all_rows(state)?;
    let eff = library::effective_classes(state).ok();
    let active = active_set(state);
    let mk = marks(state);
    let ex = extras(state);

    // Họ Google: danh mục + bản đã tải (face thật của chúng nằm trong Library)
    let cat = if gf::enabled(state) { gf::index(state) } else { None };
    let inst = gf::installed(state);
    let mut gf_face_fam: HashMap<FaceKey, String> = HashMap::new();
    let mut gf_dirs: Vec<std::path::PathBuf> = Vec::new();
    for (famkey, (dir, _)) in &inst {
        // chỉ gán face cho thẻ Google khi danh mục có họ này; ngược lại (GF tắt, danh mục chưa nạp, họ bị đổi tên/xoá) face ở lại thẻ Library
        if !cat.as_ref().is_some_and(|ix| ix.catalog.families.iter().any(|f| norm(&f.family) == *famkey)) {
            continue;
        }
        gf_dirs.push(dir.clone());
        for k in gf::old_faces(state, dir) {
            gf_face_fam.insert(k, famkey.clone());
        }
    }

    // PostScript name (chữ thường) của face có sẵn ở nguồn KHÔNG phải do Google tải: một truy vấn cho cả danh mục
    let local_ps: HashSet<String> = state
        .with_store(|st| {
            let mut q = st
                .conn()
                .prepare("SELECT DISTINCT lower(f.postscript_name), fi.hash, f.face_index, l.path FROM faces f JOIN files fi ON fi.file_id = f.file_id JOIN file_locations l ON l.file_id = fi.file_id WHERE l.missing = 0 AND f.postscript_name IS NOT NULL")
                .map_err(fontatlas_store::StoreError::from)?;
            let rows = q
                .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Vec<u8>>(1)?, r.get::<_, u32>(2)?, r.get::<_, String>(3)?)))
                .map_err(fontatlas_store::StoreError::from)?;
            let mut out = HashSet::new();
            for (ps, h, _i, path) in rows.flatten() {
                // một face tính là "có sẵn" khi có MỘT vị trí không nằm trong thư mục do Google tải về
                if <[u8; 32]>::try_from(h).is_ok() && !gf_dirs.iter().any(|d| std::path::Path::new(&path).starts_with(d)) {
                    out.insert(ps);
                }
            }
            Ok(out)
        })
        .unwrap_or_default();

    let mut lib_by_fam: HashMap<String, Vec<&FaceRowDto>> = HashMap::new();
    let mut gf_by_fam: HashMap<String, Vec<&FaceRowDto>> = HashMap::new();
    for r in &rows {
        match key_of(r).and_then(|k| gf_face_fam.get(&k)) {
            Some(f) => gf_by_fam.entry(f.clone()).or_default().push(r),
            None => lib_by_fam.entry(norm(&r.family)).or_default().push(r),
        }
    }
    let class_of = |rs: &[&FaceRowDto]| -> Option<String> {
        let e = eff.as_ref()?;
        let mut counts: HashMap<&str, u32> = HashMap::new();
        for r in rs {
            if let Some(c) = e.get(&r.face_id) {
                *counts.entry(c.class.as_str()).or_default() += 1;
            }
        }
        counts.into_iter().max_by(|a, b| a.1.cmp(&b.1).then(b.0.cmp(a.0))).map(|(c, _)| c.to_string())
    };
    let is_active = |r: &FaceRowDto| key_of(r).is_some_and(|k| active.contains(&k.hash[..]));
    let variation_of = |r: &FaceRowDto| ex.get(&r.face_id).map(|(_, _, v)| v).filter(|v| !v.axes.is_empty());

    let mut out: Vec<FamilyCardDto> = Vec::with_capacity(lib_by_fam.len() + cat.as_ref().map(|c| c.catalog.families.len()).unwrap_or(0));

    let mut faces_of_card: HashMap<String, Vec<FaceKeyDto>> = HashMap::new();
    let mut facts_of_card: HashMap<String, CardFacts> = HashMap::new();
    let uniq_faces = |rs: &[&FaceRowDto]| -> Vec<FaceKeyDto> {
        let mut seen = HashSet::new();
        rs.iter().filter(|r| seen.insert((r.hash_hex.clone(), r.face_index))).map(|r| FaceKeyDto { hash_hex: r.hash_hex.clone(), face_index: r.face_index }).collect()
    };
    for (_, mut rs) in lib_by_fam {
        rs.sort_by(|a, b| a.weight_class.cmp(&b.weight_class).then(a.is_italic.cmp(&b.is_italic)).then_with(|| a.subfamily.cmp(&b.subfamily)).then_with(|| a.hash_hex.cmp(&b.hash_hex)).then(a.face_index.cmp(&b.face_index)));
        // tên hiển thị: bản chữ nhỏ nhất theo thứ tự chữ (ổn định) khi các face viết hoa/thường khác nhau
        let family = rs.iter().map(|r| r.family.clone()).min().unwrap_or_default();
        let keys: Vec<FaceKey> = rs.iter().filter_map(|r| key_of(r)).collect();
        let (vi, vi_missing) = vi_of(&rs);
        let (license, license_review) = license_of(&rs);
        let class = class_of(&rs);
        let (designers, axes) = merge_extras(&rs, &ex);
        // "subset" của Library chỉ khẳng định điều đã đo (vietnamese khi đủ); các script khác chưa đo → không khai
        let mut subsets: Vec<String> = Vec::new();
        if vi == FamilyViDto::Full {
            subsets.push("vietnamese".into());
        }
        let preview_style = rs.iter().position(|r| !r.is_italic && r.weight_class == Some(400)).or(Some(0)).map(|i| i as u32);
        let styles: Vec<CardStyleDto> = rs
            .iter()
            .take(STYLES_IN_CARD)
            .map(|r| CardStyleDto {
                name: style_name(r),
                weight: r.weight_class,
                italic: r.is_italic,
                postscript_name: None,
                face: Some(FaceKeyDto { hash_hex: r.hash_hex.clone(), face_index: r.face_index }),
                availability: if is_active(r) { FamilyAvailabilityDto::Active } else { FamilyAvailabilityDto::Local },
                coords: variation_of(r).map(Variation::default_coords).unwrap_or_default(),
                instances: variation_of(r).map(Variation::capped_instances).unwrap_or_default(),
                file_size: Some(r.file_size),
            })
            .collect();
        let any_active = rs.iter().any(|r| is_active(r));
        let (scripts, scripts_some) = family_scripts(rs.iter().map(|r| r.scripts.as_ref()));
        let likely = likely_of(class.as_deref(), &rs);
        faces_of_card.insert(format!("library:{}", norm(&family)), uniq_faces(&rs));
        let style_list: Vec<(Option<u16>, bool)> = rs.iter().map(|r| (r.weight_class, r.is_italic)).collect();
        out.push(FamilyCardDto {
            key: FamilyKeyDto { source: FamilySourceDto::Library, family: family.clone() },
            family,
            availability: if any_active { FamilyAvailabilityDto::Active } else { FamilyAvailabilityDto::Local },
            measured: class.is_some(),
            category: None,
            class,
            designers,
            license,
            license_review,
            axes,
            subsets,
            vi,
            vi_missing,
            style_count: rs.len() as u32,
            styles,
            preview_style,
            is_favorite: rs.iter().any(|r| r.is_favorite),
            tag_ids: tags_all_faces(&mk, &keys),
            update_available: false,
            local_copy: false,
            date_added: None,
            scripts,
            scripts_some,
            likely,
        });
        if let Some(card) = out.last() {
            facts_of_card.insert(card_id(&card.key), CardFacts::of(style_list.into_iter(), card, Vec::new()));
        }
    }

    let gf_table = crate::services::gf::tag_table(state);
    if let Some(ix) = &cat {
        for fam in &ix.catalog.families {
            let fk = norm(&fam.family);
            let installed = inst.get(&fk);
            let mut rs: Vec<&FaceRowDto> = gf_by_fam.remove(&fk).unwrap_or_default();
            rs.sort_by(|a, b| a.weight_class.cmp(&b.weight_class).then(a.is_italic.cmp(&b.is_italic)));
            let keys: Vec<FaceKey> = rs.iter().filter_map(|r| key_of(r)).collect();
            let downloaded = installed.is_some() && !rs.is_empty();
            let any_active = rs.iter().any(|r| is_active(r));
            let availability = match (downloaded, any_active) {
                (false, _) => FamilyAvailabilityDto::NotDownloaded,
                (true, true) => FamilyAvailabilityDto::Active,
                (true, false) => FamilyAvailabilityDto::Downloaded,
            };
            let category = gf::category_name(&fam.category);
            let measured_class = if downloaded { class_of(&rs) } else { None };
            let catalogue_axes: Vec<(String, f64, f64)> = fam.axes.iter().map(|a| (a.tag.clone(), a.min, a.max)).collect();
            let styles_all: Vec<CardStyleDto> = fam
                .styles
                .iter()
                .map(|s| {
                    let italic = s.style == "italic";
                    // face đã tải: khớp weight + nghiêng; font Variable (một face cho mọi style) lấy face đầu cùng nghiêng
                    let face = rs
                        .iter()
                        .find(|r| r.is_italic == italic && r.weight_class == Some(s.weight as u16))
                        .or_else(|| rs.iter().find(|r| r.is_italic == italic && r.is_variable))
                        .or_else(|| rs.iter().find(|r| r.is_variable));
                    let weight = s.weight as u16;
                    let (coords, instances) = match face {
                        Some(r) => variation_of(r).map(|v| (v.style_coords(weight, italic), v.capped_instances())).unwrap_or_default(),
                        None => (catalogue_coords(&catalogue_axes, weight, italic), Vec::new()),
                    };
                    let file_size = face.map(|r| r.file_size);
                    let face = face.map(|r| FaceKeyDto { hash_hex: r.hash_hex.clone(), face_index: r.face_index });
                    CardStyleDto {
                        name: s.full_name.clone(),
                        weight: Some(s.weight as u16),
                        italic,
                        postscript_name: Some(s.post_script_name.clone()),
                        availability: if face.is_some() { availability } else { FamilyAvailabilityDto::NotDownloaded },
                        face,
                        coords,
                        instances,
                        file_size,
                    }
                })
                .collect();
            let (vi, vi_missing) = if downloaded {
                vi_of(&rs)
            } else {
                (if fam.vietnamese { FamilyViDto::Full } else { FamilyViDto::Unknown }, None)
            };
            let preview_style = styles_all.iter().position(|s| !s.italic && s.weight == Some(400)).or(if styles_all.is_empty() { None } else { Some(0) }).map(|i| i as u32);
            // đã tải: yêu thích theo face (dấu theo họ đã được chuyển xuống face khi tải); chưa tải: dấu theo họ
            let is_fav = if downloaded { rs.iter().any(|r| r.is_favorite) } else { mk.google_fav.contains(&fk) };
            let (scripts, scripts_some) = if downloaded { family_scripts(rs.iter().map(|r| r.scripts.as_ref())) } else { (None, None) };
            faces_of_card.insert(format!("google:{fk}"), uniq_faces(&rs));
            let mut tag_ids = if downloaded { tags_all_faces(&mk, &keys) } else { mk.fam_tags.get(&("google", fk.clone())).cloned().unwrap_or_default() };
            tag_ids.sort_unstable();
            tag_ids.dedup();
            let card_likely = if downloaded { likely_of(measured_class.as_deref(), &rs) } else { None };
            out.push(FamilyCardDto {
                key: FamilyKeyDto { source: FamilySourceDto::Google, family: fam.family.clone() },
                family: fam.family.clone(),
                availability,
                measured: measured_class.is_some(),
                class: measured_class
                    .or_else(|| {
                        let t = gf_table.as_ref()?;
                        Some(fontatlas_core::gf_map::class_of(t.family(&fam.family))?.0.to_string())
                    })
                    .or_else(|| class_of_category(&category).map(str::to_string)),
                category: Some(category),
                designers: fam.designers.clone(),
                license: gf::license_name(&fam.license),
                license_review: false,
                axes: fam.axes.iter().map(|a| CardAxisDto { tag: a.tag.clone(), min: a.min, max: a.max }).collect(),
                subsets: fam.subsets.clone(),
                vi,
                vi_missing,
                style_count: fam.styles.len() as u32,
                styles: styles_all.into_iter().take(STYLES_IN_CARD).collect(),
                preview_style,
                is_favorite: is_fav,
                tag_ids,
                update_available: installed.is_some_and(|(_, p)| gf::outdated(fam, p)),
                local_copy: !fam.styles.is_empty() && fam.styles.iter().all(|st| local_ps.contains(&st.post_script_name.to_lowercase())),
                date_added: fam.date_added.clone(),
                scripts,
                scripts_some,
                likely: card_likely,
            });
            if let Some(card) = out.last() {
                let formats = fam.files.iter().filter_map(|f| f.path.rsplit_once('.')).map(|(_, x)| x.to_ascii_lowercase()).collect();
                facts_of_card.insert(card_id(&card.key), CardFacts::of(fam.styles.iter().map(|s| (Some(s.weight as u16), s.style == "italic")), card, formats));
            }
        }
    }
    out.sort_by_cached_key(|c| card_id(&c.key));
    let meta = out.iter().map(|c| CardMeta::of(c, &faces_of_card)).collect();
    Ok(Built { cards: out, meta, faces: faces_of_card, facts: facts_of_card })
}

// ---------- bộ nhớ đệm ----------

/// Mọi thẻ + danh sách face ĐẦY ĐỦ của từng thẻ (thẻ chỉ mang tối đa 64 style; thao tác theo họ dùng danh sách này).
pub(crate) struct Built {
    pub cards: Vec<FamilyCardDto>,
    /// Song song với `cards`: khoá tính sẵn để lọc/sắp không phải chuẩn hoá lại ở mỗi truy vấn.
    meta: Vec<CardMeta>,
    pub faces: HashMap<String, Vec<FaceKeyDto>>,
    facts: HashMap<String, CardFacts>,
}

#[derive(serde::Serialize, serde::Deserialize)]
struct CardMeta {
    id: String,
    /// Chữ thường, khoá xếp theo tên.
    sort_name: String,
    /// Tên họ đã bỏ dấu, và bản chỉ còn chữ/số.
    name: String,
    name_compact: String,
    designers: Vec<String>,
    /// Mọi face của thẻ, dạng khoá thô của Store.
    faces: Vec<([u8; 32], u32)>,
}

impl CardMeta {
    fn of(c: &FamilyCardDto, faces: &HashMap<String, Vec<FaceKeyDto>>) -> Self {
        let id = card_id(&c.key);
        let name = vi_fold(&c.family);
        let faces = faces.get(&id).into_iter().flatten().filter_map(|f| Some((*blake3::Hash::from_hex(&f.hash_hex).ok()?.as_bytes(), f.face_index))).collect();
        Self { sort_name: lower(&c.family), name_compact: norm(&name), name, designers: c.designers.iter().map(|d| vi_fold(d)).collect(), faces, id }
    }
}

/// Chuỗi tìm đã bỏ dấu (một lần cho cả truy vấn).
struct Needle {
    text: String,
    compact: String,
}

impl Needle {
    fn of(q: &FamilyQueryDto) -> Option<Self> {
        let text = vi_fold(q.text.as_deref()?);
        (!text.is_empty()).then(|| Self { compact: norm(&text), text })
    }

    fn matches(&self, m: &CardMeta) -> bool {
        m.name.contains(&self.text)
            || (!self.compact.is_empty() && m.name_compact.contains(&self.compact))
            || m.designers.iter().any(|d| d.contains(&self.text))
    }
}

static CACHE: std::sync::Mutex<Option<Cached>> = std::sync::Mutex::new(None);
/// Tăng khi app tự báo đổi (`invalidate`): phần của dấu cho thay đổi không nằm trong DB.
static GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Bỏ bộ nhớ đệm ngay. Ghi DB không cần gọi (đã có `data_version`); giữ cho thay đổi ngoài DB.
#[doc(hidden)]
pub fn invalidate() {
    GEN.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    if let Ok(mut g) = CACHE.lock() {
        *g = None;
    }
}

/// Bỏ đệm ở cả đầu LẪN cuối một thao tác ghi (đọc giữa chừng có thể đã đệm lại trạng thái cũ).
pub(crate) struct InvalGuard;
impl InvalGuard {
    pub(crate) fn new() -> Self {
        invalidate();
        InvalGuard
    }
}
impl Drop for InvalGuard {
    fn drop(&mut self) {
        invalidate();
    }
}

/// Dấu của MỌI dữ liệu thẻ dùng tới. Đệm sống tới khi dấu đổi, không hết hạn theo giờ.
#[derive(Clone)]
struct Stamp {
    dir: std::path::PathBuf,
    /// File tag Google Fonts (class của thẻ chưa tải).
    tags: String,
    /// Dấu NỘI DUNG phần thẻ đọc của (library.db, user.db). `PRAGMA data_version` báo khi bất kỳ kết nối nào khác
    /// ghi (quét, migration, tiến trình ngoài), không cần chỗ ghi nhớ báo; chỉ khi đó mới băm lại. So nội dung vì
    /// việc nền và giao diện ghi hai file này liên tục vào những chỗ thẻ không đọc.
    db: (i64, i64),
    gen_: u64,
    /// Thẻ họ mang `scripts` (độ phủ script, bảng việc nền `face_lang_state`/`face_langs` KHÔNG vào `CARD_LIBRARY_TABLES` vì ghi liên tục):
    /// dùng bộ đếm THÔ `LangSupervisor::cards_epoch` (hết lượt tính bù, hoặc mỗi 1000 face), không phải mỗi lần ghi một face.
    langs: u64,
    /// Danh mục Google và chỉ mục phân loại nằm trong bộ nhớ: so theo con trỏ (`Weak` giữ địa chỉ không bị dùng lại).
    catalog: Option<std::sync::Weak<fontatlas_gfonts::index::Index>>,
    bundle: Option<std::sync::Weak<crate::index_bundle::IndexBundle>>,
    /// Thư mục Google đã tải (đọc `provenance.json`, không qua DB).
    installed: (std::path::PathBuf, Option<std::time::SystemTime>),
}

impl PartialEq for Stamp {
    fn eq(&self, o: &Self) -> bool {
        fn same<T>(a: &Option<std::sync::Weak<T>>, b: &Option<std::sync::Weak<T>>) -> bool {
            match (a, b) {
                (Some(x), Some(y)) => std::sync::Weak::ptr_eq(x, y),
                (None, None) => true,
                _ => false,
            }
        }
        self.tags == o.tags && self.dir == o.dir && self.db == o.db && self.gen_ == o.gen_ && self.langs == o.langs && same(&self.catalog, &o.catalog) && same(&self.bundle, &o.bundle) && self.installed == o.installed
    }
}

struct Cached {
    stamp: Stamp,
    built: Arc<Built>,
    /// Lúc dựng xong, và dựng mất bao lâu.
    at: std::time::Instant,
    cost: std::time::Duration,
    /// Dấu bền lấy trước khi dựng; `None` = đã lưu đĩa (hoặc đọc từ đĩa lên).
    unsaved: Option<String>,
    /// Đọc từ đĩa lúc chỉ mục phân loại chưa nạp xong: khi nó tới mà dấu bền vẫn vậy thì giữ thẻ.
    awaiting_index: Option<String>,
}

/// Chỉ thử đọc đĩa một lần mỗi tiến trình: sau `invalidate()` thì dựng lại.
static DISK_TRIED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
mod disk;

// Đang quét thì dấu đổi theo từng lô file: thư viện lớn mà dựng lại mỗi lượt hỏi thì tìm kiếm mất hàng giây.
// Lượt dựng đắt (>= SLOW) thì trả bản cũ, làm mới nền theo nhịp thưa (>= REFRESH và >= 10 lần giá dựng).
// Quét xong vẫn trả bản cũ ("đang lắng"): luồng nền dựng rồi phát `CardsReady`, lượt hỏi không phải chờ.
static SLOW_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(300);
static REFRESH_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(30_000);
/// 0 = hỏi hàng quét; 1 = coi như đang quét; 2 = coi như không (chỉ cho test).
static SCANNING: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);

/// Chỉ cho test: (ngưỡng "lượt dựng đắt", nhịp làm mới khi quét, ép trạng thái quét).
#[doc(hidden)]
pub fn stale_policy_for_test(slow: std::time::Duration, refresh: std::time::Duration, scanning: Option<bool>) {
    use std::sync::atomic::Ordering::SeqCst;
    SLOW_MS.store(slow.as_millis() as u64, SeqCst);
    REFRESH_MS.store(refresh.as_millis() as u64, SeqCst);
    SCANNING.store(scanning.map_or(0, |on| if on { 1 } else { 2 }), SeqCst);
}

/// Có luồng nền chạy nhịp: chỉ khi đó mới được trả bản cũ sau quét (không thì chẳng ai dựng bản mới).
static TICKING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// Đang lắng sau quét: `None` = không; `Some(None)` = đang quét; `Some(Some(hạn))` = quét xong, chờ bản mới.
/// Đã dựng một lượt trong kỳ lắng này mà dữ liệu lại đổi (lượt sau phải giãn).
static SETTLE_BUILT: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static SETTLE: std::sync::Mutex<Option<Option<std::time::Instant>>> = std::sync::Mutex::new(None);
/// Việc nền ghi mãi thì thôi trả bản cũ sau chừng này.
const SETTLE_MAX: std::time::Duration = std::time::Duration::from_secs(120);

fn settling() -> Option<Option<std::time::Instant>> {
    SETTLE.lock().ok().and_then(|g| *g)
}

fn set_settle(v: Option<Option<std::time::Instant>>) {
    if let Ok(mut g) = SETTLE.lock() {
        *g = v;
    }
}

fn scanning(state: &AppState) -> bool {
    match SCANNING.load(std::sync::atomic::Ordering::SeqCst) {
        1 => true,
        2 => false,
        _ => scan_active(&state.scans.status()),
    }
}

fn scan_active(s: &crate::dto::library::ScanStatusDto) -> bool {
    // không dùng `running`: nó còn true lúc phát `Idle` (đang chạy móc sau quét)
    !s.paused && (s.current_source_id.is_some() || !s.queued.is_empty())
}

/// Bản cũ dùng tạm được khi đang quét hoặc đang lắng: chỉ khác ở dữ liệu quét/việc nền ghi (DB, độ phủ ngôn ngữ,
/// chỉ mục phân loại dựng lại từ DB).
/// Thao tác của người dùng đi qua `invalidate()` (bỏ đệm) nên không bao giờ rơi vào đây.
/// `due` = đã tới nhịp làm mới nền.
fn stale(state: &AppState, now: &Stamp) -> Option<(Arc<Built>, bool)> {
    use std::sync::atomic::Ordering::SeqCst;
    if scanning(state) {
        if TICKING.load(SeqCst) {
            set_settle(Some(None));
        }
    } else if settling().is_none_or(|until| until.is_some_and(|t| std::time::Instant::now() >= t)) {
        return None;
    }
    let g = CACHE.lock().ok()?;
    let c = g.as_ref()?;
    if c.stamp == *now || c.cost < std::time::Duration::from_millis(SLOW_MS.load(SeqCst)) {
        return None;
    }
    let only_data = Stamp { db: now.db, langs: now.langs, bundle: now.bundle.clone(), ..c.stamp.clone() } == *now;
    let every = std::time::Duration::from_millis(REFRESH_MS.load(SeqCst)).max(c.cost * 10);
    only_data.then(|| (c.built.clone(), c.at.elapsed() >= every))
}

/// Kết nối CHỈ ĐỌC, giữ mở để đọc bộ đếm thay đổi (`card_rev`) mà không mở lại mỗi lượt.
struct Watch {
    dir: std::path::PathBuf,
    store: fontatlas_store::Store,
}

static WATCH: std::sync::Mutex<Option<Watch>> = std::sync::Mutex::new(None);

/// Tên các bảng library.db được đếm (test đối chiếu với bảng truy vấn thẻ thật sự đọc).
#[doc(hidden)]
pub fn library_read_tables() -> Vec<&'static str> {
    fontatlas_store::CARD_LIBRARY_TABLES.to_vec()
}

/// `None` = không lấy được dấu: khi đó không dùng đệm.
fn stamp(state: &AppState) -> Option<Stamp> {
    let dir = state.dirs.data.clone();
    let db = {
        let mut g = WATCH.lock().ok()?;
        if g.as_ref().is_none_or(|w| w.dir != dir) {
            *g = Some(Watch { dir: dir.clone(), store: fontatlas_store::Store::open_reader(&dir).ok()? });
        }
        g.as_ref()?.store.card_revision().ok()?
    };
    let catalog = if gf::enabled(state) { gf::index(state) } else { None };
    let managed = gf::managed_dir(state);
    let modified = std::fs::metadata(&managed).and_then(|m| m.modified()).ok();
    Some(Stamp {
        dir,
        tags: gf::tags_stamp(state),
        db,
        gen_: GEN.load(std::sync::atomic::Ordering::SeqCst),
        langs: state.langs.cards_epoch(),
        catalog: catalog.as_ref().map(Arc::downgrade),
        bundle: crate::services::analysis::bundle(state).ok().as_ref().map(Arc::downgrade),
        installed: (managed, modified),
    })
}

static BUILDING: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Dữ liệu thẻ còn đổi vài lần trong lúc khởi động (danh mục, chỉ mục phân loại, quét): dựng sẵn trên luồng nền
/// để lượt tìm đầu của người dùng không phải trả giá dựng. Lượt trúng đệm chỉ tốn một lần so dấu.
const WARM_FOR: std::time::Duration = std::time::Duration::from_secs(30);
const WARM_EVERY: std::time::Duration = std::time::Duration::from_millis(500);

pub fn warm_in_background(state: &Arc<AppState>) {
    // giữ Weak: luồng sống cùng app (làm mới khi quét dài) nhưng không giữ AppState
    let weak = Arc::downgrade(state);
    let spawned = std::thread::Builder::new().name("fontatlas-cards-warm".into()).spawn(move || {
        let started = std::time::Instant::now();
        while let Some(st) = weak.upgrade() {
            if st.store.get().is_some()
                && let Err(e) = refresh_tick(&st, started.elapsed() < WARM_FOR)
            {
                log::warn!("làm ấm đệm thẻ lỗi: {}", e.message);
            }
            drop(st);
            std::thread::sleep(WARM_EVERY);
        }
    });
    if let Err(e) = spawned {
        log::warn!("không mở được luồng làm ấm đệm thẻ: {e}");
    }
}

/// Chỉ cho test: quên đệm trong bộ nhớ như vừa mở lại app.
#[doc(hidden)]
pub fn forget_memory_for_test() {
    invalidate();
    DISK_TRIED.store(false, std::sync::atomic::Ordering::SeqCst);
}

/// Chỉ cho test: chạy tay một nhịp nền (app thật: luồng làm ấm).
#[doc(hidden)]
pub fn tick_for_test(state: &AppState) -> Result<(), CmdError> {
    refresh_tick(state, false)
}

/// Một nhịp nền: tới hạn làm mới trong lúc quét thì dựng bản mới (các lượt hỏi vẫn nhận bản cũ, không phải chờ);
/// quét xong thì dựng bản mới rồi báo giao diện; trong giai đoạn làm ấm thì dựng sẵn như một lượt hỏi.
fn refresh_tick(state: &AppState, warming: bool) -> Result<(), CmdError> {
    TICKING.store(true, std::sync::atomic::Ordering::SeqCst);
    if scanning(state) {
        set_settle(Some(None));
        if stamp(state).and_then(|now| stale(state, &now)).is_some_and(|(_, due)| due) {
            let _one = BUILDING.lock().unwrap_or_else(|e| e.into_inner());
            build_and_store(state, stamp(state))?;
        }
    } else if settling().is_some() {
        settle_tick(state)?;
    } else if warming {
        let before = builds();
        let t = std::time::Instant::now();
        build_cards(state)?;
        if builds() != before {
            crate::boot_trace::done("dựng thẻ (làm ấm)", t);
        }
    }
    save_tick(state);
    Ok(())
}

/// Sau quét: đợi móc sau quét chạy xong rồi dựng một lần. Dữ liệu còn đổi trong lúc dựng thì dựng lại sau
/// (cách nhau ít nhất một lần giá dựng), tối đa `SETTLE_MAX`.
fn settle_tick(state: &AppState) -> Result<(), CmdError> {
    use std::sync::atomic::Ordering::SeqCst;
    let now_at = std::time::Instant::now();
    let until = settling().flatten().unwrap_or(now_at + SETTLE_MAX);
    set_settle(Some(Some(until)));
    if state.scans.status().running && SCANNING.load(SeqCst) == 0 && now_at < until {
        return Ok(());
    }
    let fresh_or_waiting = |now: &Option<Stamp>| {
        let g = CACHE.lock().ok()?;
        let (c, now) = (g.as_ref()?, now.as_ref()?);
        Some((c.stamp == *now, c.at.elapsed() < c.cost, c.cost))
    };
    let Some((fresh, too_soon, cost)) = fresh_or_waiting(&stamp(state)) else {
        set_settle(None);
        return Ok(());
    };
    if fresh || now_at >= until {
        set_settle(None);
        return Ok(());
    }
    // lượt đầu sau quét dựng ngay; lượt lặp lại giãn theo giá dựng
    if too_soon && SETTLE_BUILT.load(SeqCst) {
        return Ok(());
    }
    {
        let _one = BUILDING.lock().unwrap_or_else(|e| e.into_inner());
        build_and_store(state, stamp(state))?;
    }
    let changed_again = fresh_or_waiting(&stamp(state)).is_some_and(|(fresh, ..)| !fresh);
    SETTLE_BUILT.store(changed_again, SeqCst);
    if !changed_again {
        set_settle(None);
    }
    // thư viện nhỏ chưa hề trả bản cũ: khỏi bắt giao diện đọc lại
    if cost >= std::time::Duration::from_millis(SLOW_MS.load(SeqCst)) {
        state.hubs.scan.emit(crate::dto::events::ScanEvent::CardsReady);
    }
    Ok(())
}

/// Số lần dựng lại toàn bộ thẻ trong tiến trình (test đếm lượt trúng đệm).
static BUILDS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[doc(hidden)]
pub fn builds() -> u64 {
    BUILDS.load(std::sync::atomic::Ordering::SeqCst)
}

/// Toàn bộ thẻ, đệm tới khi dữ liệu đổi. Dấu lấy TRƯỚC khi dựng: ghi xen giữa lúc dựng làm lượt sau dựng lại.
pub(crate) fn build_cards(state: &AppState) -> Result<Arc<Built>, CmdError> {
    let hit = |now: &Option<Stamp>| {
        let now = now.as_ref()?;
        CACHE.lock().ok()?.as_ref().filter(|c| c.stamp == *now).map(|c| c.built.clone())
    };
    let now = stamp(state);
    if let Some(v) = hit(&now) {
        return Ok(v);
    }
    if let Some(v) = now.as_ref().and_then(|now| adopt(state, now)) {
        return Ok(v);
    }
    // trước khoá BUILDING: lượt hỏi không phải chờ lượt làm mới nền
    if let Some((v, _)) = now.as_ref().and_then(|now| stale(state, now)) {
        return Ok(v);
    }
    // một lượt dựng tại một thời điểm; lượt chờ lấy dấu lại rồi dùng kết quả vừa dựng
    let _one = BUILDING.lock().unwrap_or_else(|e| e.into_inner());
    let now = stamp(state);
    if let Some(v) = hit(&now) {
        return Ok(v);
    }
    if let Some(v) = now.as_ref().and_then(|now| from_disk(state, now)) {
        return Ok(v);
    }
    build_and_store(state, now)
}

/// Lượt đầu của tiến trình: dùng thẻ đã lưu nếu dữ liệu y nguyên.
fn from_disk(state: &AppState, now: &Stamp) -> Option<Arc<Built>> {
    if DISK_TRIED.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return None;
    }
    let key = disk::key(state)?;
    let t = std::time::Instant::now();
    let (built, cost) = disk::load(state, &key)?;
    crate::boot_trace::done("đọc thẻ đã lưu", t);
    let built = Arc::new(built);
    let awaiting_index = now.bundle.is_none().then_some(key);
    *CACHE.lock().ok()? = Some(Cached { stamp: now.clone(), built: built.clone(), at: std::time::Instant::now(), cost, unsaved: None, awaiting_index });
    Some(built)
}

/// Chỉ mục phân loại nạp xong sau khi đã đọc thẻ từ đĩa: giữ thẻ nếu dấu bền vẫn vậy.
fn adopt(state: &AppState, now: &Stamp) -> Option<Arc<Built>> {
    let key = CACHE.lock().ok()?.as_ref()?.awaiting_index.clone()?;
    now.bundle.as_ref()?;
    let same = disk::key(state).is_some_and(|k| k == key);
    let mut g = CACHE.lock().ok()?;
    let c = g.as_mut()?;
    c.awaiting_index = None;
    same.then(|| {
        c.stamp = now.clone();
        c.built.clone()
    })
}

/// Lưu bản đang đệm khi nó đắt, đủ phân loại và còn đúng dữ liệu. Chạy ở luồng nền.
fn save_tick(state: &AppState) {
    use std::sync::atomic::Ordering::SeqCst;
    if scanning(state) || !CACHE.lock().is_ok_and(|g| g.as_ref().is_some_and(|c| c.unsaved.is_some())) {
        return;
    }
    let Some(now) = stamp(state).filter(|s| s.bundle.is_some()) else { return };
    let take = CACHE.lock().ok().and_then(|mut g| {
        let c = g.as_mut()?;
        if c.stamp != now || c.cost < std::time::Duration::from_millis(SLOW_MS.load(SeqCst)) {
            return None;
        }
        Some((c.unsaved.take()?, c.cost, c.built.clone()))
    });
    if let Some((key, cost, built)) = take {
        disk::save(state, &key, cost, &built);
    }
}

/// Dựng rồi cất vào đệm; người gọi đang giữ `BUILDING`, dấu lấy trước khi dựng.
fn build_and_store(state: &AppState, now: Option<Stamp>) -> Result<Arc<Built>, CmdError> {
    BUILDS.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    let key = disk::key(state);
    let t = std::time::Instant::now();
    let v = Arc::new(build_cards_uncached(state)?);
    if let Some(stamp) = now
        && let Ok(mut g) = CACHE.lock()
    {
        *g = Some(Cached { stamp, built: v.clone(), at: std::time::Instant::now(), cost: t.elapsed(), unsaved: key, awaiting_index: None });
    }
    Ok(v)
}

// ---------- lọc / facet ----------

#[derive(Clone, Copy, PartialEq, Eq)]
enum Skip {
    None,
    StyleCount,
    Source,
    Availability,
    Category,
    Class,
    License,
    Subset,
    Axis,
    Vi,
    Tag,
    Favorite,
}

fn contains_ci(hay: &[String], v: &str) -> bool {
    hay.iter().any(|h| h.eq_ignore_ascii_case(v))
}

/// Họ Google đã tải nằm ở CẢ Library và trang Google.
fn sources_of(c: &FamilyCardDto) -> Vec<FamilySourceDto> {
    let mut v = vec![c.key.source];
    if c.key.source == FamilySourceDto::Google && matches!(c.availability, FamilyAvailabilityDto::Downloaded | FamilyAvailabilityDto::Active) {
        v.push(FamilySourceDto::Library);
    }
    v
}

/// Họ chưa tải không có face nào: bộ lọc theo face áp bằng metadata danh mục.
fn catalogue_match(c: &FamilyCardDto, meta: &CardMeta, m: &Measured, skip: Skip) -> Match {
    let Some(facts) = m.built.facts.get(&meta.id) else { return Match::No };
    if !m.query.gf_tags.is_empty() && !m.tags.as_ref().is_some_and(|t| t.family_matches(&c.family, &m.query.gf_tags)) {
        return Match::No;
    }
    // tính cách của họ chưa tải lấy từ tag Feeling
    for dim in m.query.personality.iter().flatten() {
        let feeling = fontatlas_core::gf_map::feeling_of(dim.key());
        if !feeling.is_some_and(|f| m.tags.as_ref().is_some_and(|t| t.family(&c.family).iter().any(|(p, _)| p == f))) {
            return Match::No;
        }
    }
    // họ online chưa tải: hãng không rõ, designer lấy từ danh mục
    if !m.query.foundries.is_empty() && !m.query.foundries.iter().any(String::is_empty) {
        return Match::No;
    }
    if !m.query.designers.is_empty() {
        let keys: Vec<String> =
            c.designers.iter().flat_map(|d| fontatlas_core::makers::designers(d)).map(|d| fontatlas_store::vi_fold(&d)).collect();
        let hit = m.query.designers.iter().any(|d| if d.is_empty() { keys.is_empty() } else { keys.contains(d) });
        if !hit {
            return Match::No;
        }
    }
    // chỉ chép truy vấn khi facet class cần bỏ bộ lọc của chính nó (hàm chạy cho từng thẻ)
    if skip == Skip::Class {
        let q = FaceQueryDto { classes: Vec::new(), subclasses: Vec::new(), ..m.query.clone() };
        return match_catalogue(c, facts, &q);
    }
    match_catalogue(c, facts, &m.query)
}

fn catalogue_only(c: &FamilyCardDto) -> bool {
    c.key.source == FamilySourceDto::Google && c.availability == FamilyAvailabilityDto::NotDownloaded
}

fn keep(c: &FamilyCardDto, meta: &CardMeta, q: &FamilyQueryDto, needle: Option<&Needle>, measured_ok: Option<&Measured>, skip: Skip) -> bool {
    if let Some(n) = needle
        && !n.matches(meta)
    {
        return false;
    }
    if skip != Skip::Source && !q.sources.is_empty() && !sources_of(c).iter().any(|s| q.sources.contains(s)) {
        return false;
    }
    if skip != Skip::Availability && !q.availability.is_empty() && !q.availability.contains(&c.availability) {
        return false;
    }
    if skip != Skip::Category && !q.categories.is_empty() && !c.category.as_ref().is_some_and(|x| contains_ci(&q.categories, x)) {
        return false;
    }
    if skip != Skip::License && !q.license.is_empty() && !contains_ci(&q.license, &c.license) {
        return false;
    }
    if skip != Skip::Subset && !q.subsets.is_empty() && !q.subsets.iter().all(|s| contains_ci(&c.subsets, s)) {
        return false;
    }
    if skip != Skip::Axis && !q.axes.is_empty() && !q.axes.iter().all(|a| c.axes.iter().any(|x| x.tag.eq_ignore_ascii_case(a))) {
        return false;
    }
    if skip != Skip::Vi && q.vietnamese && c.vi != FamilyViDto::Full {
        return false;
    }
    if skip != Skip::Favorite && q.favorites_only && !c.is_favorite {
        return false;
    }
    if skip != Skip::Tag && !q.tag_ids.is_empty() && !q.tag_ids.iter().all(|t| c.tag_ids.contains(t)) {
        return false;
    }
    if q.updates_only && !c.update_available {
        return false;
    }
    if skip != Skip::StyleCount
        && let Some(r) = q.style_count
        && !(r[0].min(r[1])..=r[0].max(r[1])).contains(&c.style_count)
    {
        return false;
    }
    // facet class bỏ chính bộ lọc đo của nó, nhưng vẫn giữ phạm vi thành viên
    if let Some(m) = measured_ok
        && catalogue_only(c)
    {
        return catalogue_match(c, meta, m, skip) == Match::Yes;
    }
    if let Some(m) = measured_ok
        && !(skip == Skip::Class && m.needs_measure)
        && !((c.measured || !m.needs_measure) && m.ok.contains(meta.id.as_str()))
    {
        return false;
    }
    true
}

fn card_id(k: &FamilyKeyDto) -> String {
    format!("{}:{}", src_str(k.source), norm(&k.family))
}

/// Bộ lọc cần SỐ ĐO (class/trục/ngôn ngữ/weight…): chỉ khi có chúng, họ chưa đo mới bị loại.
fn needs_measure(m: &FaceQueryDto) -> bool {
    m.vi.is_some()
        || !m.classes.is_empty() && !m.classes.iter().any(|c| c == "unclassified")
        || !m.subclasses.is_empty()
        || m.confident_only
        || m.certain_only
        || m.min_confidence.is_some()
        || !m.traits.is_empty()
        || !m.langs.is_empty()
        || m.weight_class.is_some()
        || m.width_class.is_some()
        || !m.axis_filters.is_empty()
        || !m.raw_axis_ranges.is_empty()
        || !m.hard.is_empty()
        || !m.ot_features.is_empty()
        || m.color.is_some()
        || !m.formats.is_empty()
        || !m.anatomy.is_empty()
}

/// Bộ lọc "thành viên" (nguồn, Gần đây, Active, Font List, Tag, yêu thích…): tập face, kể cả chưa đo.
fn filters_membership(m: &FaceQueryDto) -> bool {
    !m.source_ids.is_empty()
        || m.face_keys.is_some()
        || m.collection_id.is_some()
        || !m.tag_ids.is_empty()
        || m.favorites_only
        || !m.license.is_empty()
        || m.variable.is_some()
        || m.italic.is_some()
        || !m.classes.is_empty()
        || m.style_count.is_some()
        || !m.gf_tags.is_empty()
        || m.personality.as_ref().is_some_and(|p| !p.is_empty())
        || !m.foundries.is_empty()
        || !m.designers.is_empty()
}

struct Measured {
    /// id thẻ có ít nhất một face khớp.
    ok: HashSet<String>,
    /// Face khớp `q.measured` (bộ đếm tag cần biết face nào).
    faces: HashSet<([u8; 32], u32)>,
    needs_measure: bool,
    query: FaceQueryDto,
    built: Arc<Built>,
    /// File tag Google Fonts, chỉ nạp khi truy vấn lọc theo tag.
    tags: Option<Arc<fontatlas_gfonts::tags::TagTable>>,
}

/// Họ (theo thẻ) có ít nhất một face khớp `q.measured`. `None` khi nó không lọc gì.
fn measured_set(state: &AppState, q: &FamilyQueryDto, built: &Arc<Built>) -> Result<Option<Measured>, CmdError> {
    let Some(mq) = &q.measured else { return Ok(None) };
    let needs = needs_measure(mq);
    if !needs && !filters_membership(mq) {
        return Ok(None);
    }
    let mut mq = mq.clone();
    mq.text = None;
    let query = mq.clone();
    mq.sort = Default::default(); // thứ tự không liên quan khi chỉ lấy khoá
    let face_ok = library::matching_face_keys(state, &mq)?;
    // danh sách face ĐẦY ĐỦ (thẻ chỉ mang 64 style)
    let out = built.meta.iter().filter(|m| m.faces.iter().any(|f| face_ok.contains(f))).map(|m| m.id.clone()).collect();
    let tags = if query.gf_tags.is_empty() && query.personality.as_ref().is_none_or(Vec::is_empty) { None } else { crate::services::gf::tag_table(state) };
    Ok(Some(Measured { ok: out, faces: face_ok, needs_measure: needs, query, built: built.clone(), tags }))
}

type CardRef<'a> = (&'a FamilyCardDto, &'a CardMeta);

fn sort_cards(v: &mut [CardRef], q: &FamilyQueryDto) {
    v.sort_by(|(a, am), (b, bm)| {
        let o = match q.sort {
            FamilySortDto::Name => am.sort_name.cmp(&bm.sort_name),
            // ngày trống xuống cuối ở cả hai chiều
            FamilySortDto::DateAdded => match (&a.date_added, &b.date_added) {
                (Some(x), Some(y)) => x.cmp(y),
                (Some(_), None) => return std::cmp::Ordering::Less,
                (None, Some(_)) => return std::cmp::Ordering::Greater,
                (None, None) => std::cmp::Ordering::Equal,
            },
            FamilySortDto::StyleCount => a.style_count.cmp(&b.style_count),
        };
        let o = if q.descending { o.reverse() } else { o };
        o.then_with(|| am.sort_name.cmp(&bm.sort_name)).then_with(|| src_str(a.key.source).cmp(src_str(b.key.source)))
    });
}

pub fn query_families(state: &AppState, q: &FamilyQueryDto) -> Result<FamilyPageDto, CmdError> {
    if let Some(id) = q.measured.as_ref().and_then(|m| m.collection_id) {
        crate::services::smart_sets::refresh_set(state, id);
    }
    let built = build_cards(state)?;
    let ok = measured_set(state, q, &built)?;
    let needle = Needle::of(q);
    let n = needle.as_ref();
    let all = || built.cards.iter().zip(&built.meta);
    let mut hits: Vec<CardRef> = all().filter(|&(c, meta)| keep(c, meta, q, n, ok.as_ref(), Skip::None)).collect();
    let excluded_unmeasured = match ok.as_ref() {
        Some(m) => {
            let mut qq = q.clone();
            qq.measured = None;
            all()
                .filter(|&(c, meta)| keep(c, meta, &qq, n, None, Skip::None))
                // chưa tải: chỉ đếm họ mà danh mục không trả lời được; đã có file: họ chưa đo bị bộ lọc đo loại
                .filter(|&(c, meta)| if catalogue_only(c) { catalogue_match(c, meta, m, Skip::None) == Match::Unknown } else { m.needs_measure && !c.measured })
                .count() as u32
        }
        None => 0,
    };
    sort_cards(&mut hits, q);
    let limit = q.limit.unwrap_or(100).clamp(1, MAX_PAGE) as usize;
    let total = hits.len() as u32;
    let items: Vec<FamilyCardDto> = hits.into_iter().skip(q.offset as usize).take(limit).map(|(c, _)| c.clone()).collect();
    Ok(FamilyPageDto { total, offset: q.offset, items, excluded_unmeasured })
}

fn count_by<'a>(cards: impl Iterator<Item = &'a FamilyCardDto>, f: impl Fn(&FamilyCardDto) -> Vec<String>) -> Vec<FacetValueDto> {
    let mut m: HashMap<String, u32> = HashMap::new();
    for c in cards {
        for v in f(c) {
            *m.entry(v).or_default() += 1;
        }
    }
    let mut v: Vec<FacetValueDto> = m.into_iter().map(|(value, count)| FacetValueDto { value, count }).collect();
    v.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.value.cmp(&b.value)));
    v
}

pub fn facets_families(state: &AppState, q: &FamilyQueryDto) -> Result<FamilyFacetsDto, CmdError> {
    let built = build_cards(state)?;
    let ok = measured_set(state, q, &built)?;
    let needle = Needle::of(q);
    let n = needle.as_ref();
    let all = || built.cards.iter().zip(&built.meta);
    let okr = ok.as_ref();
    let sel = |skip: Skip| all().filter(move |&(c, meta)| keep(c, meta, q, n, okr, skip)).map(|(c, _)| c);
    let total = sel(Skip::None).count() as u32;
    let src = |c: &FamilyCardDto| sources_of(c).into_iter().map(|s| src_str(s).to_string()).collect::<Vec<_>>();
    let avail = |c: &FamilyCardDto| {
        vec![match c.availability {
            FamilyAvailabilityDto::Local => "local",
            FamilyAvailabilityDto::Downloaded => "downloaded",
            FamilyAvailabilityDto::Active => "active",
            FamilyAvailabilityDto::NotDownloaded => "notDownloaded",
        }
        .to_string()]
    };
    let vi = |c: &FamilyCardDto| {
        vec![match c.vi {
            FamilyViDto::Full => "full",
            FamilyViDto::Partial => "partial",
            FamilyViDto::None => "none",
            FamilyViDto::Unknown => "unknown",
        }
        .to_string()]
    };
    // "có lẽ là" được đếm vào lớp đó (cùng quy tắc bộ lọc `classes`); `certainOnly` tắt
    let certain_only = q.measured.as_ref().is_some_and(|m| m.certain_only);
    let unmeasured = sel(Skip::Class).filter(|c| c.class.is_none()).count() as u32;
    let facets = vec![
        FacetDto { id: "source".into(), needs_measure: false, values: count_by(sel(Skip::Source), src), unmeasured: 0 },
        FacetDto { id: "availability".into(), needs_measure: false, values: count_by(sel(Skip::Availability), avail), unmeasured: 0 },
        FacetDto { id: "category".into(), needs_measure: false, values: count_by(sel(Skip::Category), |c| c.category.clone().into_iter().collect()), unmeasured: 0 },
        FacetDto { id: "class".into(), needs_measure: true, values: count_by(sel(Skip::Class), |c| c.class.iter().cloned().chain(c.likely.iter().filter(|_| !certain_only).cloned()).collect()), unmeasured },
        FacetDto { id: "license".into(), needs_measure: false, values: count_by(sel(Skip::License), |c| vec![c.license.clone()]), unmeasured: 0 },
        FacetDto { id: "subset".into(), needs_measure: false, values: count_by(sel(Skip::Subset), |c| c.subsets.clone()), unmeasured: 0 },
        FacetDto { id: "axis".into(), needs_measure: false, values: count_by(sel(Skip::Axis), |c| c.axes.iter().map(|a| a.tag.clone()).collect()), unmeasured: 0 },
        FacetDto { id: "vi".into(), needs_measure: false, values: count_by(sel(Skip::Vi), vi), unmeasured: 0 },
        FacetDto { id: "tag".into(), needs_measure: false, values: count_by(sel(Skip::Tag), |c| c.tag_ids.iter().map(|t| t.to_string()).collect()), unmeasured: 0 },
        FacetDto { id: "styleCount".into(), needs_measure: false, values: count_by(sel(Skip::StyleCount), |c| vec![c.style_count.to_string()]), unmeasured: 0 },
        FacetDto { id: "favorite".into(), needs_measure: false, values: count_by(sel(Skip::Favorite), |c| if c.is_favorite { vec!["true".into()] } else { vec![] }), unmeasured: 0 },
    ];
    // facet dựa trên bộ lọc theo face cũng bỏ chính bộ lọc của nó
    let without = |set: bool, clear: &dyn Fn(&mut FaceQueryDto)| -> Result<Vec<&FamilyCardDto>, CmdError> {
        if !set {
            return Ok(sel(Skip::None).collect());
        }
        let mut qq = q.clone();
        if let Some(m) = qq.measured.as_mut() {
            clear(m);
        }
        let ok = measured_set(state, &qq, &built)?;
        Ok(all().filter(|&(c, meta)| keep(c, meta, &qq, n, ok.as_ref(), Skip::None)).map(|(c, _)| c).collect())
    };
    let mq = q.measured.clone().unwrap_or_default();
    let facts = |c: &FamilyCardDto| built.facts.get(&card_id(&c.key)).cloned().unwrap_or_default();
    let mut facets = facets;
    let mut add = |id: &str, hits: Vec<&FamilyCardDto>, values: &dyn Fn(&FamilyCardDto) -> Vec<String>| {
        let unmeasured = hits.iter().filter(|c| values(c).is_empty()).count() as u32;
        facets.push(FacetDto { id: id.into(), needs_measure: false, values: count_by(hits.into_iter(), values), unmeasured });
    };
    add("format", without(!mq.formats.is_empty(), &|m| m.formats.clear())?, &|c| facts(c).formats);
    add("italic", without(mq.italic.is_some(), &|m| m.italic = None)?, &|c| {
        let f = facts(c);
        [(f.italic, "true"), (f.upright, "false")].into_iter().filter(|x| x.0).map(|x| x.1.to_string()).collect()
    });
    add("variable", without(mq.variable.is_some(), &|m| m.variable = None)?, &|c| vec![(!c.axes.is_empty()).to_string()]);
    add("weight", without(mq.weight_class.is_some(), &|m| m.weight_class = None)?, &|c| facts(c).weight_steps().into_iter().map(|w| w.to_string()).collect());
    add("lang", without(!mq.langs.is_empty(), &|m| m.langs.clear())?, &|c| if c.vi == FamilyViDto::Full { vec!["vie".into()] } else { vec![] });
    if q.sources.contains(&FamilySourceDto::Google) {
        let values = gf_tag_values(state, q, &built)?;
        facets.push(FacetDto { id: "gfTag".into(), needs_measure: false, values, unmeasured: 0 });
    }
    Ok(FamilyFacetsDto { total, facets })
}

/// Số HỌ theo tag Google Fonts, đúng bằng số thẻ ra khi bấm tag đó: họ chưa tải theo tag của họ, họ có face theo
/// tag của face khớp bộ lọc. Mỗi nhóm tag bỏ lựa chọn của chính nhóm đó (cùng quy tắc `gf_tags::facets`).
fn gf_tag_values(state: &AppState, q: &FamilyQueryDto, built: &Arc<Built>) -> Result<Vec<FacetValueDto>, CmdError> {
    let group = |p: &str| p.split('/').nth(1).unwrap_or_default().to_string();
    let chosen: HashSet<String> = q.measured.iter().flat_map(|m| &m.gf_tags).map(|p| group(p)).collect();
    let table = gf::tag_table(state);
    crate::services::gf_tags::sync(state)?;
    let mut of_face: HashMap<([u8; 32], u32), Vec<String>> = HashMap::new();
    for (path, key) in state.with_store(|s| Ok(s.gf_tag_faces()?))? {
        if fontatlas_gfonts::tags::shown(&path) {
            of_face.entry((key.hash, key.face_index)).or_default().push(path);
        }
    }
    let needle = Needle::of(q);
    let mut counts: std::collections::BTreeMap<String, u32> = Default::default();
    // "" = các nhóm chưa chọn gì (không bỏ lựa chọn nào)
    for slot in chosen.iter().map(String::as_str).chain([""]) {
        let mut qq = q.clone();
        if let Some(m) = qq.measured.as_mut() {
            m.gf_tags.retain(|p| group(p) != slot);
        }
        let ok = measured_set(state, &qq, built)?;
        let here = |p: &str| {
            let g = group(p);
            if slot.is_empty() { !chosen.contains(&g) } else { g == slot }
        };
        for (c, meta) in built.cards.iter().zip(&built.meta).filter(|&(c, meta)| keep(c, meta, &qq, needle.as_ref(), ok.as_ref(), Skip::None)) {
            let tags: HashSet<&str> = if catalogue_only(c) {
                let family = table.as_ref().map(|t| t.family(&c.family)).unwrap_or_default();
                family.iter().map(|(p, _)| p.as_str()).filter(|p| fontatlas_gfonts::tags::shown(p) && here(p)).collect()
            } else {
                meta.faces
                    .iter()
                    .filter(|f| ok.as_ref().is_none_or(|m| m.faces.contains(*f)))
                    .filter_map(|f| of_face.get(f))
                    .flatten()
                    .map(String::as_str)
                    .filter(|p| here(p))
                    .collect()
            };
            for p in tags {
                *counts.entry(p.to_string()).or_default() += 1;
            }
        }
    }
    Ok(counts.into_iter().map(|(value, count)| FacetValueDto { value, count }).collect())
}

pub fn get_family_card(state: &AppState, key: &FamilyKeyDto) -> Result<FamilyCardDto, CmdError> {
    let want = card_id(key);
    let built = build_cards(state)?;
    let mut c = built.cards.iter().zip(&built.meta).find(|(_, m)| m.id == want).map(|(c, _)| c.clone()).ok_or_else(|| CmdError::not_found("family"))?;
    // thẻ trong danh sách giới hạn 64 style; bản đầy đủ chỉ khác khi họ có hơn 64 style (hiếm)
    if c.styles.len() < c.style_count as usize
        && c.key.source == FamilySourceDto::Google
        && let Some(ix) = gf::index(state)
        && let Some(f) = ix.family(&c.family)
    {
        let have: HashSet<String> = c.styles.iter().filter_map(|s| s.postscript_name.clone()).collect();
        let axes: Vec<(String, f64, f64)> = f.axes.iter().map(|a| (a.tag.clone(), a.min, a.max)).collect();
        for s in f.styles.iter().filter(|s| !have.contains(&s.post_script_name)) {
            c.styles.push(CardStyleDto { name: s.full_name.clone(), weight: Some(s.weight as u16), italic: s.style == "italic", postscript_name: Some(s.post_script_name.clone()), face: None, availability: FamilyAvailabilityDto::NotDownloaded, coords: catalogue_coords(&axes, s.weight as u16, s.style == "italic"), instances: Vec::new(), file_size: None });
        }
    }
    Ok(c)
}

// ---------- yêu thích / tag / bật tắt theo họ ----------

/// Face ĐẦY ĐỦ của họ trong Library (không bị cắt 64 style như thẻ; mỗi face một lần). Rỗng với họ chưa tải.
fn faces_of(state: &AppState, key: &FamilyKeyDto) -> Result<Vec<FaceKeyDto>, CmdError> {
    Ok(build_cards(state)?.faces.get(&card_id(key)).cloned().unwrap_or_default())
}

/// Họ phải tồn tại: có face trong Library, hoặc (Google) có trong danh mục. Adobe chưa có nguồn đọc nên không nhận dấu theo họ.
fn check_family(state: &AppState, key: &FamilyKeyDto, faces: &[FaceKeyDto]) -> Result<(), CmdError> {
    if norm(&key.family).is_empty() {
        return Err(CmdError::invalid_arg("family"));
    }
    match key.source {
        FamilySourceDto::Adobe => Err(CmdError::invalid_arg("source")),
        _ if !faces.is_empty() => Ok(()),
        FamilySourceDto::Google if gf::index(state).is_some_and(|ix| ix.family(&key.family).is_some()) => Ok(()),
        _ => Err(CmdError::not_found("family")),
    }
}

pub fn set_family_favorite(state: &Arc<AppState>, key: &FamilyKeyDto, on: bool) -> Result<(), CmdError> {
    let _inval = InvalGuard::new();
    let faces = faces_of(state, key)?;
    check_family(state, key, &faces)?;
    if faces.is_empty() {
        // họ Google chưa tải: dấu theo họ (face thừa hưởng khi tải)
        state.with_user(|u| Ok(u.set_family_favorite("google", &norm(&key.family), on)?))?;
    } else {
        for f in &faces {
            library::set_favorite(state, f, on)?;
        }
    }
    Ok(())
}

pub fn tag_families(state: &Arc<AppState>, tag_id: i64, keys: &[FamilyKeyDto], on: bool) -> Result<(), CmdError> {
    let _inval = InvalGuard::new();
    // kiểm hết trước khi ghi: một họ sai thì không họ nào bị đổi
    let mut face_ops: Vec<FaceKeyDto> = Vec::new();
    let mut fam_ops: Vec<String> = Vec::new();
    for key in keys {
        let faces = faces_of(state, key)?;
        check_family(state, key, &faces)?;
        if faces.is_empty() {
            fam_ops.push(norm(&key.family));
        } else {
            face_ops.extend(faces);
        }
    }
    if !fam_ops.is_empty() {
        state.with_user(|u| Ok(if on { u.tag_families(tag_id, "google", &fam_ops)? } else { u.untag_families(tag_id, "google", &fam_ops)? }))?;
    }
    if !face_ops.is_empty() {
        let mut seen = HashSet::new();
        face_ops.retain(|f| seen.insert((f.hash_hex.clone(), f.face_index)));
        if on { library::tag_faces(state, tag_id, &face_ops)? } else { library::untag_faces(state, tag_id, &face_ops)? }
    }
    Ok(())
}

/// Sau khi họ Google vừa tải xong: face thừa hưởng yêu thích + tag đã gán cho họ MỘT LẦN (dấu theo họ bị lấy đi),
/// nên tải lại/cập nhật sau đó không đè thay đổi của người dùng trên face.
pub fn inherit_marks(state: &Arc<AppState>, family: &str, faces: &[FaceKey]) {
    let _inval = InvalGuard::new();
    let fk = norm(family);
    let dtos: Vec<FaceKeyDto> = faces.iter().map(FaceKeyDto::from).collect();
    let Ok((fav, tags)) = state.with_user(|u| Ok(u.take_family_marks("google", &fk)?)) else { return };
    if fav {
        for f in &dtos {
            let _ = library::set_favorite(state, f, true);
        }
    }
    for t in tags {
        let _ = library::tag_faces(state, t, &dtos);
    }
}

/// Bật/tắt theo họ. `proceed = false` (mặc định): xung đột tên được báo ở `needsConfirmation` như luồng bật thường, chưa bật gì;
/// gọi lại với `proceed = true` để bật. `changed/needsConfirmation/failed/busy` lấy từ báo cáo kích hoạt thật.
pub fn activate_family(state: &Arc<AppState>, key: &FamilyKeyDto, on: bool, proceed: bool) -> Result<FamilyActivationDto, CmdError> {
    let faces = faces_of(state, key)?;
    if on && faces.is_empty() && key.source == FamilySourceDto::Google {
        check_family(state, key, &faces)?;
        let id = gf::ensure_family(state, &key.family, gf::EnsureOpts { activate: true, ..Default::default() }, None).map_err(CmdError::from)?;
        return Ok(FamilyActivationDto { changed: 0, needs_confirmation: 0, failed: 0, busy: 0, task_id: Some(id) });
    }
    if faces.is_empty() {
        return Err(CmdError::not_found("family"));
    }
    let r = if on {
        let r = crate::services::activation::activate(state, &faces, None, proceed, &mut |_| {})?;
        crate::services::activation::queue_library_copies(state, &r);
        r
    } else {
        crate::services::activation::deactivate(state, &faces, false, &mut |_| {})?
    };
    invalidate();
    Ok(FamilyActivationDto { changed: r.changed, needs_confirmation: r.needs_confirmation, failed: r.failed, busy: r.busy, task_id: None })
}

/// `ticket` để huỷ (`gf_preview_cancel`); lời gọi bị huỷ trả mã `cancelled`.
pub fn preview_family_style(state: &AppState, key: &FamilyKeyDto, style_index: u32, ticket: Option<&str>, priority: Option<PreviewPriorityDto>) -> Result<FamilyStylePreviewDto, CmdError> {
    if key.source != FamilySourceDto::Google {
        return Err(CmdError::invalid_arg("source"));
    }
    let ix = gf::index(state).ok_or_else(|| CmdError::not_found("catalog"))?;
    let fam = ix.family(&key.family).ok_or_else(|| CmdError::not_found("family"))?;
    let st = fam.styles.get(style_index as usize).ok_or_else(|| CmdError::invalid_arg("styleIndex"))?;
    let prio = match priority {
        Some(PreviewPriorityDto::Idle) => Priority::Idle,
        Some(PreviewPriorityDto::Urgent) => Priority::Urgent,
        Some(PreviewPriorityDto::Visible) | None => Priority::Visible,
    };
    let file = gf::preview_file(state, fam, &st.file, ticket, prio).map_err(|e| match e {
        gf::GfError::Cancelled => CmdError::new("cancelled", "cancelled"),
        e => CmdError::from(e),
    })?;
    Ok(FamilyStylePreviewDto {
        file,
        axes: fam.axes.iter().map(|a| CardAxisDto { tag: a.tag.clone(), min: a.min, max: a.max }).collect(),
        weight: Some(st.weight as u16),
        italic: st.style == "italic",
    })
}

#[cfg(test)]
mod scripts_tests {
    use super::family_scripts;

    /// Lúc `Idle` phát ra thì `running` còn true (giữ tới khi móc xong): khi đó lượt đọc lại của giao diện phải nhận thẻ mới.
    #[test]
    fn a_queue_with_nothing_left_is_not_scanning_even_while_running() {
        let st = |running, paused, current_source_id, queued: &[i64]| super::scan_active(&crate::dto::library::ScanStatusDto { running, paused, current_source_id, queued: queued.to_vec() });
        assert!(st(true, false, Some(1), &[]));
        assert!(st(true, false, None, &[2]), "giữa hai nguồn");
        assert!(!st(true, false, None, &[]), "lúc Idle");
        assert!(!st(true, true, Some(1), &[2]), "tạm dừng");
        assert!(!st(false, false, None, &[]));
    }

    fn v(x: &[&str]) -> Vec<String> {
        x.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn intersection_is_what_every_style_covers_and_union_minus_it_is_some() {
        let (a, b, c) = (v(&["Latn", "Cyrl", "Grek"]), v(&["Latn", "Cyrl"]), v(&["Latn", "Hebr"]));
        let (i, some) = family_scripts([Some(&a), Some(&b), Some(&c)].into_iter());
        assert_eq!(i, Some(v(&["Latn"])));
        assert_eq!(some, Some(v(&["Cyrl", "Grek", "Hebr"])));
    }

    #[test]
    fn identical_styles_have_no_some_and_unmeasured_faces_are_skipped() {
        let a = v(&["Latn", "Cyrl"]);
        let (i, some) = family_scripts([Some(&a), None, Some(&a)].into_iter());
        assert_eq!(i, Some(a.clone()));
        assert_eq!(some, None);
        assert_eq!(family_scripts([None, None].into_iter()), (None, None));
        assert_eq!(family_scripts(std::iter::empty()), (None, None));
    }

    #[test]
    fn a_style_with_no_full_script_empties_the_intersection() {
        let (a, b) = (v(&["Latn"]), v(&[]));
        let (i, some) = family_scripts([Some(&a), Some(&b)].into_iter());
        assert_eq!(i, Some(v(&[])));
        assert_eq!(some, Some(v(&["Latn"])));
    }
}
