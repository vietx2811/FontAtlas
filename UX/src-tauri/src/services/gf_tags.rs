//! Tag Google Fonts cho font trên máy và họ online. Ba mức khớp: đúng file của Google (tải qua app, hoặc size + sha256 bằng
//! danh mục) = chắc chắn; trùng tên họ và PostScript = khả năng cao; chỉ trùng tên họ thì không gắn.
//! Kết quả khớp nằm trong bảng dẫn xuất của library.db, dựng lại khi file tag, danh mục hoặc tập face đổi.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Read;
use std::path::Path;

use fontatlas_gfonts::catalog::Family;
use fontatlas_store::{FaceKey, GfCandidate, GfFaceTags};
use sha2::{Digest, Sha256};

use crate::dto::gf::{GfFaceTagsDto, GfTagCountDto, GfTagDto};
use crate::dto::library::{FaceKeyDto, FaceQueryDto};
use crate::error::CmdError;
use crate::services::gf;
use crate::state::AppState;

fn dtos(tags: &[(String, u8)]) -> Vec<GfTagDto> {
    tags.iter().filter(|(p, _)| fontatlas_gfonts::tags::shown(p)).map(|(path, score)| GfTagDto { path: path.clone(), score: *score }).collect()
}

/// Tag của một họ trên Google Fonts (trang online). Chưa tải được file tag → rỗng.
pub fn family_tags(state: &AppState, family: &str) -> Vec<GfTagDto> {
    gf::tag_table(state).map(|t| dtos(t.family(family))).unwrap_or_default()
}

pub fn face_tags(state: &AppState, face: &FaceKeyDto) -> Result<Option<GfFaceTagsDto>, CmdError> {
    sync(state)?;
    let key = FaceKey::try_from(face)?;
    let found = state.with_store(|s| Ok(s.gf_face_tags(&key)?))?;
    Ok(found.map(|m| GfFaceTagsDto { exact: m.exact, tags: dtos(&m.tags) }))
}

/// Đếm face theo tag trong tập thoả mọi bộ lọc khác; mỗi nhóm bỏ lựa chọn của chính nó.
pub fn facets(state: &AppState, q: &FaceQueryDto) -> Result<Vec<GfTagCountDto>, CmdError> {
    sync(state)?;
    let group = |p: &str| p.split('/').nth(1).unwrap_or_default().to_string();
    let chosen: HashSet<String> = q.gf_tags.iter().map(|p| group(p)).collect();
    // nhóm → tập face được đếm; "" = các nhóm chưa chọn gì
    let mut allowed: HashMap<String, HashSet<(String, u32)>> = HashMap::new();
    let mut keys_for = |g: &str| -> Result<(), CmdError> {
        if !allowed.contains_key(g) {
            let mut other = q.clone();
            other.gf_tags.retain(|p| group(p) != g);
            let keys = crate::services::library::matching_keys(state, &other)?;
            allowed.insert(g.to_string(), keys.iter().map(|k| (k.hash.clone(), k.index)).collect());
        }
        Ok(())
    };
    let mut rows = state.with_store(|s| Ok(s.gf_tag_faces()?))?;
    rows.retain(|(p, _)| fontatlas_gfonts::tags::shown(p));
    let slot = |path: &str| { let g = group(path); if chosen.contains(&g) { g } else { String::new() } };
    for (path, _) in &rows {
        keys_for(&slot(path))?;
    }
    let mut counts: BTreeMap<String, u32> = BTreeMap::new();
    for (path, key) in rows {
        let hex = blake3::Hash::from_bytes(key.hash).to_hex().to_string();
        if allowed[&slot(&path)].contains(&(hex, key.face_index)) {
            *counts.entry(path).or_default() += 1;
        }
    }
    Ok(counts.into_iter().map(|(path, count)| GfTagCountDto { path, count }).collect())
}

/// Số face trên máy thoả mọi bộ lọc trừ `gf_tags` mà không có tag nào: bộ lọc tag sẽ ẩn chúng.
pub fn untagged_count(state: &AppState, q: &FaceQueryDto) -> Result<u32, CmdError> {
    sync(state)?;
    let mut other = q.clone();
    other.gf_tags.clear();
    let keys = crate::services::library::matching_keys(state, &other)?;
    let tagged: HashSet<(String, u32)> = state
        .with_store(|s| Ok(s.gf_tagged_keys()?))?
        .into_iter()
        .map(|(hash, index)| (blake3::Hash::from_bytes(hash).to_hex().to_string(), index))
        .collect();
    Ok(keys.iter().filter(|k| !tagged.contains(&(k.hash.clone(), k.index))).count() as u32)
}

/// Khớp lại nếu đầu vào đã đổi. Thiếu danh mục hoặc file tag thì giữ kết quả cũ.
pub fn sync(state: &AppState) -> Result<(), CmdError> {
    let (Some(ix), Some(table)) = (gf::index(state), gf::tag_table(state)) else { return Ok(()) };
    let _one = state.gf.tag_sync.lock().unwrap_or_else(|e| e.into_inner());
    // "d1": đổi khi luật gắn designer đổi, để thư viện đã khớp tag được khớp lại
    let labels = fontatlas_core::personality::GfLabels::bundled();
    // "p": nhãn tính cách mới thì khớp lại
    let sig = format!("d2|p{}|{}|{}|{}", labels.model_version, ix.catalog.repo_commit, gf::tags_stamp(state), state.with_store(|s| Ok(s.gf_faces_stamp()?))?);
    if state.with_store(|s| Ok(s.gf_tags_sig()?))?.as_deref() == Some(sig.as_str()) {
        return Ok(());
    }
    let norm = fontatlas_gfonts::index::norm;
    let families: HashMap<String, &Family> = ix.catalog.families.iter().map(|f| (norm(&f.family), f)).collect();
    let installed = gf::installed(state);
    let mut rows = Vec::new();
    let mut designers = Vec::new();
    let mut personality = Vec::new();
    for c in state.with_store(|s| Ok(s.gf_candidates()?))? {
        let name = norm(&c.family);
        let Some(fam) = families.get(&name) else { continue };
        let tags = table.family(&fam.family);
        let downloaded = installed.get(&name).is_some_and(|(dir, p)| {
            let file = Path::new(&c.path);
            file.parent() == Some(dir) && p.files.iter().any(|f| file.file_name().is_some_and(|n| n == f.name.as_str()))
        });
        let exact = downloaded || same_file(state, &c, fam)?;
        let same_name = c.postscript_name.as_deref().is_some_and(|ps| fam.styles.iter().any(|s| s.post_script_name == ps));
        if exact && !fam.designers.is_empty() {
            designers.push((c.key, fam.designers.clone()));
        }
        if let Some(scores) = labels.family(&fam.family).filter(|_| exact || same_name) {
            personality.push((c.key, scores));
        }
        if (exact || same_name) && !tags.is_empty() {
            rows.push((c.key, GfFaceTags { exact, tags: tags.to_vec() }));
        }
    }
    state.with_store(|s| {
        s.set_gf_designers(&designers)?;
        s.set_claude_personality(&labels.model_version, &personality)?;
        Ok(s.gf_replace_tags(&sig, &rows)?)
    })?;
    // tag không ánh xạ được → tag thường (source=google), chỉ cho font Google
    let custom: Vec<(String, FaceKey)> = rows
        .iter()
        .flat_map(|(key, m)| m.tags.iter().filter_map(|(p, _)| Some((fontatlas_core::gf_map::custom_tag_name(p)?.to_string(), *key))))
        .collect();
    state.with_user(|u| Ok(u.apply_gf_tags(&custom)?))?;
    crate::services::library::bump_class_generation();
    crate::services::family_cards::invalidate();
    Ok(())
}

/// Size + sha256 bằng một file của họ trong danh mục. Chỉ băm khi size khớp; sha256 được nhớ theo nội dung.
fn same_file(state: &AppState, c: &GfCandidate, fam: &Family) -> Result<bool, CmdError> {
    if !fam.files.iter().any(|f| f.size == c.size) {
        return Ok(false);
    }
    let sha = match &c.sha256 {
        Some(s) => s.clone(),
        None => {
            // không đọc được (ổ rút, chỉ trên iCloud) → coi như chưa khớp, lượt khớp sau thử lại
            let Some(s) = file_sha256(Path::new(&c.path), c.size) else { return Ok(false) };
            state.with_store(|st| Ok(st.gf_set_sha(&c.key.hash, &s)?))?;
            s
        }
    };
    Ok(fam.files.iter().any(|f| f.size == c.size && f.sha256.eq_ignore_ascii_case(&sha)))
}

fn file_sha256(path: &Path, size: u64) -> Option<String> {
    let mut bytes = Vec::new();
    std::fs::File::open(path).ok()?.take(size + 1).read_to_end(&mut bytes).ok()?;
    (bytes.len() as u64 == size).then(|| Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect())
}
