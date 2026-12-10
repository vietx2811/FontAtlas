//! `anatomy_facets` (bản quét một lượt) phải ra đúng như thuật toán cũ: mỗi đặc trưng một vòng riêng,
//! `matching_keys` phân trang qua `query_faces`, tra bảng theo (id, khoá hex). Bản cũ nằm ngay đây làm chuẩn.
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::Duration;

use app_lib::dto::analysis::{AnatomyFacetDto, AnatomyValueDto};
use app_lib::dto::library::{AnatomyFilterDto, AnatomyGroupDto, FaceQueryDto};
use app_lib::services::activation::NoActivation;
use app_lib::services::{analysis, boot, library, sources};
use app_lib::state::{AppDirs, AppState};
use fontatlas_core::anatomy2::{NOT_APPLICABLE, SHIPPED, TRAITS_VERSION, TraitValue, is_beta};
use fontatlas_core::Quality;
use fontatlas_index::FaceKey as HexKey;

fn reference(state: &AppState, q: &FaceQueryDto) -> Vec<AnatomyFacetDto> {
    let hex = |h: [u8; 32]| blake3::Hash::from(h).to_hex().to_string();
    let matching = |q: &FaceQueryDto| -> HashSet<HexKey> {
        let mut query = q.clone();
        query.offset = 0;
        query.limit = 1000;
        let mut out = HashSet::new();
        loop {
            let page = library::query_faces(state, &query).unwrap();
            let n = page.items.len();
            for r in page.items {
                out.insert(HexKey { hash: r.hash_hex, index: r.face_index });
            }
            if n == 0 || u64::from(query.offset) + n as u64 >= page.total {
                break;
            }
            query.offset += n as u32;
        }
        out
    };
    let rows = state.with_store(|s| Ok(s.shipped_trait_values(TRAITS_VERSION)?)).unwrap();
    let mut by: HashMap<(String, HexKey), Option<String>> = HashMap::new();
    for (key, id, value) in rows {
        by.insert((id, HexKey { hash: hex(key.hash), index: key.face_index }), value);
    }
    let waiting: HashSet<HexKey> = state
        .with_store(|s| Ok(s.traits_pending(TRAITS_VERSION, usize::MAX >> 1)?))
        .unwrap()
        .into_iter()
        .map(|p| HexKey { hash: hex(p.key.hash), index: p.key.face_index })
        .collect();
    let by_family = q.anatomy_group == AnatomyGroupDto::Family;
    let family_of: HashMap<HexKey, String> = if by_family {
        state.with_store(|s| Ok(s.face_family_keys()?)).unwrap().into_iter().map(|(k, f)| (HexKey { hash: hex(k.hash), index: k.face_index }, f)).collect()
    } else {
        Default::default()
    };
    let all = matching(q);
    let mut out = Vec::new();
    for (id, codes) in SHIPPED {
        let own;
        let allowed = if q.anatomy.iter().any(|a| a.trait_id == *id) {
            let mut other = q.clone();
            other.anatomy.retain(|a| a.trait_id != *id);
            own = matching(&other);
            &own
        } else {
            &all
        };
        let mut values: Vec<AnatomyValueDto> = codes
            .iter()
            .chain([&NOT_APPLICABLE])
            .map(|c| AnatomyValueDto { code: (*c).into(), count: 0, beta: is_beta(id, c) })
            .collect();
        let mut seen: HashSet<(String, Option<String>)> = HashSet::new();
        let (mut unknown, mut pending) = (0u32, 0u32);
        for k in allowed {
            if waiting.contains(k) {
                pending += 1;
                continue;
            }
            let value = by.get(&(id.to_string(), k.clone())).and_then(Option::as_deref);
            let slot = value.filter(|v| values.iter().any(|x| x.code == *v));
            if by_family {
                let Some(fam) = family_of.get(k) else { continue };
                if !seen.insert((fam.clone(), slot.map(str::to_string))) {
                    continue;
                }
            }
            match slot.and_then(|v| values.iter_mut().find(|x| x.code == v)) {
                Some(x) => x.count += 1,
                None => unknown += 1,
            }
        }
        out.push(AnatomyFacetDto { trait_id: (*id).into(), values, unknown, pending });
    }
    out
}

/// xorshift: dữ liệu giả cố định giữa các lần chạy
fn rng(seed: &mut u64) -> u64 {
    *seed ^= *seed << 13;
    *seed ^= *seed >> 7;
    *seed ^= *seed << 17;
    *seed
}

#[test]
fn one_pass_facets_equal_the_per_trait_reference_on_mixed_data() {
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    // job nền đứng chờ: chỉ test ghi face_traits
    app_lib::services::anatomy::set_user_paused_for_test(&st, true); // job nền đứng chờ: test tự ghi face_traits
    let dir = d.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    let fx = Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures");
    let mut n = 0;
    for entry in std::fs::read_dir(&fx).unwrap().flatten() {
        let p = entry.path();
        if p.extension().is_none_or(|x| x != "ttf") {
            continue;
        }
        // hai bản chép khác nội dung (thêm byte) = cùng family, khác hash: đủ để thử đếm theo family
        for extra in 0..3 {
            let to = dir.join(format!("{extra}_{}", p.file_name().unwrap().to_string_lossy()));
            std::fs::copy(&p, &to).unwrap();
            if extra > 0 {
                use std::io::Write;
                std::fs::OpenOptions::new().append(true).open(&to).unwrap().write_all(&vec![0u8; extra]).unwrap();
            }
            n += 1;
        }
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(120)));
    let keys: Vec<fontatlas_store::FaceKey> = st.with_store(|s| Ok(s.traits_pending(TRAITS_VERSION, 10_000)?)).unwrap().into_iter().map(|p| p.key).collect();
    assert!(keys.len() >= n, "{} face cho {n} file", keys.len());

    // đủ loại ô: mã hợp lệ, not_applicable, mã lạ, hàng không mã, thiếu hàng của riêng đặc trưng đó, và cả face chưa có hàng nào (chờ đo)
    let writer = fontatlas_store::Store::open_library_only(&st.dirs.data).unwrap();
    let mut seed = 0x9E37_79B9_7F4A_7C15u64;
    for k in &keys {
        let roll = rng(&mut seed) % 10;
        if roll == 0 {
            continue; // chờ đo
        }
        let rows: Vec<TraitValue> = SHIPPED
            .iter()
            .filter_map(|(id, codes)| match rng(&mut seed) % 8 {
                0 => None,
                1 => Some(TraitValue { id, code: None, num: None, quality: Quality::Measured, reason: Some(NOT_APPLICABLE) }),
                2 => Some(TraitValue { id, code: Some("zzz_unknown_code"), num: None, quality: Quality::Measured, reason: None }),
                3 => Some(TraitValue { id, code: None, num: None, quality: Quality::Estimated, reason: Some("ambiguous") }),
                _ => Some(TraitValue { id, code: Some(codes[(rng(&mut seed) as usize) % codes.len()]), num: None, quality: Quality::Measured, reason: None }),
            })
            .collect();
        writer.put_face_traits(k, TRAITS_VERSION, &rows).unwrap();
    }

    let anat = |t: &str, c: &[&str]| AnatomyFilterDto { trait_id: t.into(), codes: c.iter().map(|x| x.to_string()).collect() };
    let queries = [
        FaceQueryDto::default(),
        FaceQueryDto { variable: Some(true), ..Default::default() },
        FaceQueryDto { italic: Some(false), ..Default::default() },
        FaceQueryDto { anatomy: vec![anat("a_storey", &["double"])], ..Default::default() },
        FaceQueryDto { anatomy: vec![anat("zero_style", &["plain", "not_applicable"]), anat("g_storey", &["single"])], ..Default::default() },
        FaceQueryDto { anatomy: vec![anat("apex_a", &["pointed"]), anat("apex_m", &["flat", "round"]), anat("q_tail", &["outside"])], variable: Some(false), ..Default::default() },
    ];
    let mut checked = 0;
    for q in &queries {
        for g in [AnatomyGroupDto::Face, AnatomyGroupDto::Family] {
            let q = FaceQueryDto { anatomy_group: g, ..q.clone() };
            let want = reference(&st, &q);
            let got = analysis::anatomy_facets(&st, &q).unwrap();
            assert_eq!(format!("{got:?}"), format!("{want:?}"), "khác bản chuẩn: {q:?}");
            checked += 1;
        }
    }
    // dữ liệu giả thật sự có đủ loại: có chờ, có unknown, có đếm
    let all = analysis::anatomy_facets(&st, &FaceQueryDto::default()).unwrap();
    assert!(all.iter().any(|f| f.pending > 0) && all.iter().any(|f| f.unknown > 0) && all.iter().any(|f| f.values.iter().any(|v| v.count > 0)), "{all:?}");
    assert_eq!(checked, 12);
}
