use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use app_lib::dto::library::*;
use app_lib::dto::personality::PersonalityDimDto;
use app_lib::index_bundle::wait_rebuilt;
use app_lib::services::activation::NoActivation;
use app_lib::dto::suggest::*;
use app_lib::services::{boot, library, sources, suggest};
use app_lib::state::{AppDirs, AppState};

const SIX: [&str; 6] = [
    "roboto.ttf",
    "open_sans.ttf",
    "playfair_display.ttf",
    "libre_baskerville.ttf",
    "source_code_pro.ttf",
    "public_sans_vf.ttf",
];

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("crates/fontatlas-core/tests/fixtures")
        .join(name)
}

fn lib6(root: &Path) -> Arc<AppState> {
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = root.join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    for n in SIX {
        std::fs::copy(fixture(n), dir.join(n)).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));
    st
}

fn find(st: &AppState, family: &str) -> FaceRowDto {
    let q = FaceQueryDto {
        text: Some(family.into()),
        limit: 50,
        ..Default::default()
    };
    library::query_faces(st, &q)
        .unwrap()
        .items
        .into_iter()
        .find(|r| r.family == family)
        .unwrap_or_else(|| panic!("{family}"))
}

fn key(r: &FaceRowDto) -> FaceKeyDto {
    FaceKeyDto {
        hash_hex: r.hash_hex.clone(),
        face_index: r.face_index,
    }
}


fn role(name: &str) -> RoleRefDto {
    RoleRefDto { name: name.into(), profile: None, size: None }
}

fn setup() -> (tempfile::TempDir, Arc<AppState>) {
    let d = tempfile::tempdir().unwrap();
    let st = lib6(d.path());
    (d, st)
}

#[test]
fn role_fit_one_face_gives_level_and_coded_reasons_never_a_score() {
    let (_d, st) = setup();
    let k = key(&find(&st, "Roboto"));
    let x = suggest::role_fit(&st, &k, &role("Body"), false).unwrap();
    assert_eq!(x.profile.as_deref(), Some("body"));
    assert_ne!(x.fit, FitDto::Unknown, "Roboto đo đủ: phải có kết luận cho Body");
    assert!(x.reasons.len() <= 3);
    assert!(x.reasons.iter().all(|r| !r.code.is_empty() && !r.code.contains(' ')), "lý do là mã, không phải câu");
    let v = serde_json::to_value(&x).unwrap();
    assert!(v.get("score").is_none());
    // đồng nghĩa tiếng Việt cùng hồ sơ
    assert_eq!(suggest::role_fit(&st, &k, &role("Đoạn văn"), false).unwrap().profile.as_deref(), Some("body"));
}

#[test]
fn unknown_role_is_unknown_unless_profile_or_size_given() {
    let (_d, st) = setup();
    let k = key(&find(&st, "Roboto"));
    let u = suggest::role_fit(&st, &k, &role("Zzz lạ"), false).unwrap();
    assert_eq!((u.fit, u.profile.clone()), (FitDto::Unknown, None));
    assert_eq!(u.reasons[0].code, "role_unknown");
    let by_profile = RoleRefDto { name: "Zzz lạ".into(), profile: Some("caption".into()), size: None };
    assert_eq!(suggest::role_fit(&st, &k, &by_profile, false).unwrap().profile.as_deref(), Some("caption"));
    let by_size = RoleRefDto { name: "Zzz lạ".into(), profile: None, size: Some(RoleSizeDto::Display) };
    assert_eq!(suggest::role_fit(&st, &k, &by_size, false).unwrap().profile.as_deref(), Some("display"));
    // vai lạ không có gợi ý nào: danh sách rỗng, không lỗi
    let page = suggest::role_fit_faces(&st, &role("Zzz lạ"), &RoleFitListOptsDto::default()).unwrap();
    assert_eq!((page.items.len(), page.total, page.profile), (0, 0, None));
}

#[test]
fn role_fit_list_is_good_or_ok_only_deterministic_and_paged() {
    let (_d, st) = setup();
    let o = RoleFitListOptsDto { limit: 100, ..Default::default() };
    let a = suggest::role_fit_faces(&st, &role("Body"), &o).unwrap();
    let b = suggest::role_fit_faces(&st, &role("Body"), &o).unwrap();
    assert_eq!(a, b, "cùng input, cùng thứ tự");
    assert!(a.total >= 1 && a.items.len() as u64 == a.total);
    assert!(a.items.iter().all(|h| matches!(h.fit, FitDto::Good | FitDto::Ok)));
    // good đứng trước ok
    let first_ok = a.items.iter().position(|h| h.fit == FitDto::Ok).unwrap_or(a.items.len());
    assert!(a.items[first_ok..].iter().all(|h| h.fit == FitDto::Ok));
    // phân trang
    let p = suggest::role_fit_faces(&st, &role("Body"), &RoleFitListOptsDto { limit: 1, offset: 0, ..Default::default() }).unwrap();
    assert_eq!((p.items.len(), p.total), (1, a.total));
    assert_eq!(p.items[0], a.items[0]);
}

#[test]
fn recent_views_record_order_dedupe_and_clear() {
    let (_d, st) = setup();
    let (r, o, p) = (key(&find(&st, "Roboto")), key(&find(&st, "Open Sans")), key(&find(&st, "Playfair Display")));
    for k in [&r, &o, &p, &r] {
        suggest::record_view(&st, k).unwrap();
    }
    let got = suggest::recent_views(&st, 10).unwrap();
    let fams: Vec<&str> = got.iter().map(|v| v.row.as_ref().unwrap().family.as_str()).collect();
    assert_eq!(fams, ["Roboto", "Playfair Display", "Open Sans"]);
    assert_eq!(suggest::clear_recent_views(&st).unwrap(), 3);
    assert!(suggest::recent_views(&st, 10).unwrap().is_empty());
}

#[test]
fn user_class_override_changes_the_fit() {
    use app_lib::services::analysis;
    let (_d, st) = setup();
    let k = key(&find(&st, "Roboto"));
    let before = suggest::role_fit(&st, &k, &role("Body"), false).unwrap();
    assert_ne!(before.fit, FitDto::Weak);
    analysis::set_classification_override(&st, &app_lib::dto::analysis::ClassificationOverrideDto { face: k.clone(), class: "blackletter".into(), subclass: None }).unwrap();
    let after = suggest::role_fit(&st, &k, &role("Body"), false).unwrap();
    assert_eq!(after.fit, FitDto::Weak, "người dùng nói blackletter: không hợp Body");
    assert!(after.reasons.iter().any(|r| r.code == "class_unfit"));
    // danh sách theo vai cũng theo class đã sửa
    let page = suggest::role_fit_faces(&st, &role("Body"), &RoleFitListOptsDto { limit: 100, ..Default::default() }).unwrap();
    assert!(page.items.iter().all(|h| h.row.family != "Roboto"));
}

/// Font trong thư viện thử nghiệm thiếu ký tự tiếng Việt (tên họ, số ký tự thiếu), theo cờ `project_vi`.
fn faces_missing_vietnamese(st: &AppState) -> Vec<(String, FaceKeyDto, u32)> {
    let q = FaceQueryDto { limit: 100, ..Default::default() };
    library::query_faces(st, &q)
        .unwrap()
        .items
        .into_iter()
        .filter(|r| r.vi_missing > 0)
        .map(|r| (r.family.clone(), key(&r), r.vi_missing))
        .collect()
}

#[test]
fn vietnamese_penalty_applies_only_when_the_request_requires_vietnamese() {
    let (_d, st) = setup();
    let missing = faces_missing_vietnamese(&st);
    assert!(!missing.is_empty(), "thư viện thử nghiệm cần ít nhất một font thiếu tiếng Việt");
    for (fam, k, n) in missing {
        let strict = suggest::role_fit(&st, &k, &role("Body"), true).unwrap();
        let loose = suggest::role_fit(&st, &k, &role("Body"), false).unwrap();
        // đòi đủ tiếng Việt: hạ xuống weak + vi_missing (hành vi 0.4.0)
        assert_eq!(strict.fit, FitDto::Weak, "{fam}");
        assert!(strict.reasons.iter().any(|r| r.code == "vi_missing"), "{fam}");
        // không đòi: không hạ vì tiếng Việt, ghi chú `missing_vietnamese` đứng đầu kèm số ký tự thiếu
        let rank = |f: FitDto| match f {
            FitDto::Unknown => 0,
            FitDto::Weak => 1,
            FitDto::Ok => 2,
            FitDto::Good => 3,
        };
        assert!(rank(loose.fit) >= rank(strict.fit), "{fam}");
        assert!(loose.reasons.iter().all(|r| r.code != "vi_missing"), "{fam}");
        let first = &loose.reasons[0];
        assert_eq!(first.code, "missing_vietnamese", "{fam}: {:?}", loose.reasons);
        assert_eq!(first.params.iter().find(|p| p.key == "count").map(|p| p.value as u32), Some(n), "{fam}");
    }
}

#[test]
fn role_fit_list_keeps_or_drops_missing_vietnamese_faces_by_the_flag_and_notes_them() {
    let (_d, st) = setup();
    let missing: Vec<String> = faces_missing_vietnamese(&st).into_iter().map(|m| m.0).collect();
    assert!(!missing.is_empty());
    let all = RoleFitListOptsDto { limit: 100, project_vi: false, ..Default::default() };
    let only_vi = RoleFitListOptsDto { limit: 100, project_vi: true, ..Default::default() };
    let mut noted = 0;
    for r in ["Heading", "Display", "Quote", "Body"] {
        let loose = suggest::role_fit_faces(&st, &role(r), &all).unwrap();
        let strict = suggest::role_fit_faces(&st, &role(r), &only_vi).unwrap();
        // đòi đủ tiếng Việt: font thiếu bị loại khỏi danh sách
        assert!(strict.items.iter().all(|h| !missing.contains(&h.row.family)), "{r}");
        // không đòi: font thiếu có thể xuất hiện, và mỗi dòng của chúng mang ghi chú
        for h in loose.items.iter().filter(|h| missing.contains(&h.row.family)) {
            assert!(h.reasons.iter().any(|w| w.code == "missing_vietnamese"), "{r}: {:?}", h.reasons);
            assert!(h.reasons.iter().all(|w| w.code != "vi_missing"));
            noted += 1;
        }
        assert!(loose.total >= strict.total, "{r}");
    }
    assert!(noted > 0, "ít nhất một font thiếu tiếng Việt phải lọt vào danh sách khi không đòi đủ tiếng Việt");
}

#[test]
fn numerals_gate_reads_real_tnum_from_the_font() {
    let (_d, st) = setup();
    let mut seen = (false, false);
    for fam in ["Roboto", "Open Sans", "Playfair Display", "Libre Baskerville", "Source Code Pro"] {
        let k = key(&find(&st, fam));
        let x = suggest::role_fit(&st, &k, &role("Numerals"), false).unwrap();
        // dữ liệu mới luôn biết có/không tnum → không còn ghi chú "chưa rõ"
        assert!(x.reasons.iter().all(|r| r.code != "tnum_unknown"), "{fam}: {:?}", x.reasons);
        let missing = x.reasons.iter().any(|r| r.code == "tnum_missing");
        if missing {
            assert!(!matches!(x.fit, FitDto::Good), "{fam}: thiếu tnum không được là good");
            seen.0 = true;
        } else {
            seen.1 = true;
        }
    }
    assert!(seen.0 && seen.1, "fixture phải có cả font có và không có tnum: {seen:?}");
}

fn anchor_of(st: &AppState, fam: &str) -> FaceKeyDto {
    key(&find(st, fam))
}

#[test]
fn partners_are_ranked_deterministically_and_explain_themselves() {
    let (_d, st) = setup();
    let a = anchor_of(&st, "Playfair Display");
    let req = SuggestPartnersReqDto { limit: 100, ..Default::default() };
    let x = app_lib::services::suggest_pair::suggest_partners(&st, &a, &req).unwrap();
    let y = app_lib::services::suggest_pair::suggest_partners(&st, &a, &req).unwrap();
    assert_eq!(x, y);
    assert_eq!(x.items.len() as u64, x.total);
    for it in &x.items {
        assert_ne!(it.gate, "blocked");
        assert!(!it.styles.is_empty());
        assert!(matches!(it.role_fit, FitDto::Good | FitDto::Ok));
        assert!(it.row.family != "Playfair Display" || it.face != a);
        assert!(it.reasons.len() <= 4 && it.reasons.iter().all(|r| !r.code.contains(' ')));
    }
    let v = serde_json::to_value(&x).unwrap();
    assert!(!v.to_string().contains("\"score\""));
    // một phong cách cụ thể: mọi kết quả đều khớp nó
    let one = SuggestPartnersReqDto { styles: vec!["contrast".into()], limit: 100, ..Default::default() };
    let c = app_lib::services::suggest_pair::suggest_partners(&st, &a, &one).unwrap();
    assert!(c.items.iter().all(|i| i.styles.contains(&"contrast".to_string())));
    // phong cách lạ → lỗi rõ ràng
    let bad = SuggestPartnersReqDto { styles: vec!["nope".into()], ..Default::default() };
    assert!(app_lib::services::suggest_pair::suggest_partners(&st, &a, &bad).is_err());
}

#[test]
fn desk_sources_fits_role_similar_pinned() {
    let (_d, st) = setup();
    let a = anchor_of(&st, "Roboto");
    let fits = app_lib::services::suggest_pair::desk_suggest(&st, &DeskSuggestReqDto { anchor: Some(a.clone()), ..Default::default() }).unwrap();
    assert!(fits.items.iter().all(|i| i.face != a), "không gợi ý lại chính font neo");
    assert!(fits.items.iter().all(|i| matches!(i.fit, Some(FitDto::Good | FitDto::Ok))));
    let sim = app_lib::services::suggest_pair::desk_suggest(&st, &DeskSuggestReqDto { source: "similar".into(), anchor: Some(a.clone()), ..Default::default() }).unwrap();
    assert!(!sim.items.is_empty() && sim.items.iter().all(|i| i.face != a));
    assert!(sim.items.iter().all(|i| i.reasons.iter().all(|r| r.code.starts_with("similar_") || r.code == "image_close")));
    // similar thiếu anchor / nguồn lạ / pinned thiếu case: lỗi, không panic
    for bad in [DeskSuggestReqDto { source: "similar".into(), ..Default::default() }, DeskSuggestReqDto { source: "zzz".into(), ..Default::default() }, DeskSuggestReqDto { source: "pinned".into(), ..Default::default() }] {
        assert!(app_lib::services::suggest_pair::desk_suggest(&st, &bad).is_err());
    }
}

#[test]
fn combos_stable_by_seed_one_per_title_family_and_respect_locks() {
    let (_d, st) = setup();
    let req = SuggestCombosReqDto { k: 5, seed: 7, ..Default::default() };
    let f = app_lib::services::suggest_pair::suggest_combos;
    let a = f(&st, &req).unwrap();
    assert_eq!(a, f(&st, &req).unwrap(), "cùng seed cùng kết quả");
    assert!(a.len() <= 5);
    assert!(a.iter().all(|c| c.score <= 100), "score 0–100");
    let mut fams = std::collections::HashSet::new();
    for c in &a {
        assert!(fams.insert(c.slots[0].row.family.clone()), "tối đa 1 gợi ý mỗi family tiêu đề");
        assert_eq!(c.slots.len(), 2);
        assert_ne!(c.slots[0].face, c.slots[1].face);
        assert!(c.reasons.len() <= 4);
    }
    // khoá font tiêu đề: mọi gợi ý giữ nguyên font đó
    let lock = LockedSlotDto { role: req.roles[0].clone(), face: anchor_of(&st, "Playfair Display") };
    let l = f(&st, &SuggestCombosReqDto { locked: vec![lock.clone()], ..req.clone() }).unwrap();
    assert!(l.iter().all(|c| c.slots[0].face == lock.face && c.slots[0].locked));
    // lỗi đầu vào
    assert!(f(&st, &SuggestCombosReqDto { roles: vec![], ..req.clone() }).is_err());
    assert!(f(&st, &SuggestCombosReqDto { scope: "case".into(), ..req.clone() }).is_err());
    assert!(f(&st, &SuggestCombosReqDto { roles: vec![RoleRefDto { name: "Zzz lạ".into(), profile: None, size: None }], ..req }).is_err());
}

#[test]
fn six_fixture_library_gives_real_partners_and_combos() {
    let (_d, st) = setup();
    let a = anchor_of(&st, "Playfair Display");
    let p = app_lib::services::suggest_pair::suggest_partners(&st, &a, &SuggestPartnersReqDto { limit: 100, ..Default::default() }).unwrap();
    assert!(p.total >= 1, "Playfair Display (serif tương phản) phải có đối tác body trong 6 font mẫu");
    let c = app_lib::services::suggest_pair::suggest_combos(&st, &SuggestCombosReqDto { k: 5, seed: 7, ..Default::default() }).unwrap();
    assert!(!c.is_empty());
}

/// Thư viện lớn dựng từ 6 font mẫu (thêm vài byte cuối tệp để mỗi bản có hash riêng).
fn big(root: &Path, n: usize) -> Arc<AppState> {
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = root.join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    for i in 0..n {
        let name = SIX[i % 6];
        let mut bytes = std::fs::read(fixture(name)).unwrap();
        bytes.extend_from_slice(&(i as u64).to_le_bytes());
        let (stem, ext) = name.split_once('.').unwrap();
        std::fs::write(dir.join(format!("{stem}_{i}.{ext}")), bytes).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(300)));
    assert!(wait_rebuilt(&st, Duration::from_secs(300)));
    st
}

#[test]
fn fits_role_offset_beyond_100_pages_and_total_excludes_the_anchor() {
    let d = tempfile::tempdir().unwrap();
    let st = big(d.path(), 360);
    let f = app_lib::services::suggest_pair::desk_suggest;
    let a = anchor_of(&st, "Roboto");
    let base = DeskSuggestReqDto { anchor: Some(a.clone()), limit: 100, ..Default::default() };
    let p0 = f(&st, &base).unwrap();
    assert!(p0.total > 200, "bộ thử phải có >200 font hợp Body, có {}", p0.total);
    let p2 = f(&st, &DeskSuggestReqDto { offset: 200, ..base.clone() }).unwrap();
    assert!(!p2.items.is_empty(), "offset 200 < total {} phải có dữ liệu", p0.total);
    // gom mọi trang: đủ đúng total, không lặp, không có anchor
    let mut seen = std::collections::HashSet::new();
    let mut off = 0;
    loop {
        let p = f(&st, &DeskSuggestReqDto { offset: off, ..base.clone() }).unwrap();
        if p.items.is_empty() {
            break;
        }
        for i in &p.items {
            assert!(i.face != a, "anchor không được xuất hiện");
            assert!(seen.insert((i.face.hash_hex.clone(), i.face.face_index)), "lặp giữa các trang");
        }
        off += p.items.len() as u32;
    }
    assert_eq!(seen.len() as u64, p0.total, "total phải bằng số font thực sự có thể phân trang (đã trừ anchor)");
}

#[test]
fn combos_never_put_one_face_in_two_slots_even_with_locks() {
    let d = tempfile::tempdir().unwrap();
    let st = big(d.path(), 60);
    let f = app_lib::services::suggest_pair::suggest_combos;
    let r = |n: &str| RoleRefDto { name: n.into(), profile: None, size: None };
    // font đối tác tốt nhất của Playfair cho Body: khoá nó vào vai thứ ba rồi xem vai thứ hai có chọn trùng không
    let a = anchor_of(&st, "Playfair Display");
    let best = app_lib::services::suggest_pair::suggest_partners(&st, &a, &SuggestPartnersReqDto::default()).unwrap().items[0].face.clone();
    let req = SuggestCombosReqDto { roles: vec![r("heading"), r("body"), r("caption")], locked: vec![LockedSlotDto { role: r("caption"), face: best.clone() }, LockedSlotDto { role: r("heading"), face: a.clone() }], k: 5, seed: 3, ..Default::default() };
    let out = f(&st, &req).unwrap();
    assert!(!out.is_empty());
    for c in &out {
        let mut s = std::collections::HashSet::new();
        for sl in &c.slots {
            assert!(s.insert((sl.face.hash_hex.clone(), sl.face.face_index)), "một font nằm ở hai slot: {:?}", sl.row.family);
        }
    }
    // anchor tự chọn không được trùng font đã khoá ở vai khác
    let req2 = SuggestCombosReqDto { roles: vec![r("heading"), r("body")], locked: vec![LockedSlotDto { role: r("body"), face: a.clone() }], k: 5, seed: 1, ..Default::default() };
    for c in f(&st, &req2).unwrap() {
        assert_ne!(c.slots[0].face, c.slots[1].face);
    }
    // cùng một font khoá ở hai vai: lỗi rõ ràng
    let dup = SuggestCombosReqDto { locked: vec![LockedSlotDto { role: r("heading"), face: a.clone() }, LockedSlotDto { role: r("body"), face: a }], ..Default::default() };
    assert_eq!(f(&st, &dup).unwrap_err().code, "locked_duplicate");
}

#[test]
fn input_errors_carry_codes_not_vietnamese_text() {
    let (_d, st) = setup();
    let a = anchor_of(&st, "Roboto");
    let ps = app_lib::services::suggest_pair::suggest_partners;
    let e = ps(&st, &a, &SuggestPartnersReqDto { styles: vec!["nope".into()], ..Default::default() }).unwrap_err();
    assert_eq!((e.code.as_str(), e.message.as_str()), ("style_unknown", "style_unknown"));
    assert_eq!(e.detail.as_ref().and_then(|d| d.get("value")).and_then(|v| v.as_str()), Some("nope"));
    let ds = app_lib::services::suggest_pair::desk_suggest;
    assert_eq!(ds(&st, &DeskSuggestReqDto { source: "zzz".into(), ..Default::default() }).unwrap_err().code, "source_unknown");
    let cs = app_lib::services::suggest_pair::suggest_combos;
    let r = |n: &str| RoleRefDto { name: n.into(), profile: None, size: None };
    assert_eq!(cs(&st, &SuggestCombosReqDto { roles: vec![r("Zzz lạ")], ..Default::default() }).unwrap_err().code, "role_unknown");
    assert_eq!(cs(&st, &SuggestCombosReqDto { roles: vec![], ..Default::default() }).unwrap_err().code, "roles_invalid");
    assert_eq!(cs(&st, &SuggestCombosReqDto { scope: "x".into(), ..Default::default() }).unwrap_err().code, "scope_unknown");
    assert_eq!(cs(&st, &SuggestCombosReqDto { scope: "case".into(), ..Default::default() }).unwrap_err().code, "case_required");
}

#[test]
fn body_notes_incomplete_family_but_variable_weight_family_is_complete() {
    let (_d, st) = setup();
    // Roboto fixture chỉ có một face Regular → thiếu Bold; Public Sans VF phủ 400 và 700 bằng trục wght.
    let single = suggest::role_fit(&st, &key(&find(&st, "Roboto")), &role("Body"), false).unwrap();
    assert!(single.reasons.iter().any(|r| r.code == "family_incomplete"), "{:?}", single.reasons);
    assert!(!matches!(single.fit, FitDto::Good));
    let vf = suggest::role_fit(&st, &key(&find(&st, "Public Sans")), &role("Body"), false).unwrap();
    assert!(vf.reasons.iter().all(|r| r.code != "family_incomplete"), "{:?}", vf.reasons);
}

#[test]
fn combo_score_orders_by_fit_and_penalises_warnings() {
    use app_lib::services::suggest_pair::combo_score;
    use fontatlas_core::pairing::Fit;
    let s = |f: &[Fit], st: Fit, w: usize| combo_score(f.iter().copied(), st, f.len() > 1, w);
    assert_eq!(s(&[Fit::Good, Fit::Good], Fit::Good, 0), 100);
    assert!(s(&[Fit::Good, Fit::Ok], Fit::Good, 0) < 100);
    assert!(s(&[Fit::Good, Fit::Ok], Fit::Good, 0) > s(&[Fit::Good, Fit::Weak], Fit::Good, 0));
    assert!(s(&[Fit::Good, Fit::Good], Fit::Good, 2) < 100);
    assert_eq!(s(&[Fit::Good, Fit::Good], Fit::Good, 9), s(&[Fit::Good, Fit::Good], Fit::Good, 3), "trần phạt");
}

#[test]
fn v2_roles_ui_mono_logo_accent_are_understood_by_services() {
    let (_d, st) = setup();
    for name in ["ui", "mono", "logo", "accent", "subheading"] {
        let x = suggest::role_fit(&st, &key(&find(&st, "Roboto")), &role(name), false).unwrap();
        assert_ne!(x.profile, None, "{name} phải có hồ sơ vai");
        assert!(x.reasons.iter().all(|r| r.code != "role_unknown"), "{name}");
    }
    // Source Code Pro là mono: hợp vai mono; Roboto thì không
    let code = suggest::role_fit(&st, &key(&find(&st, "Source Code Pro")), &role("mono"), false).unwrap();
    let prop = suggest::role_fit(&st, &key(&find(&st, "Roboto")), &role("mono"), false).unwrap();
    assert!(!matches!(code.fit, FitDto::Weak | FitDto::Unknown), "{:?}", code);
    assert_eq!(prop.fit, FitDto::Weak);
    // gợi ý combo nhận vai mới mà không lỗi
    let r = |n: &str| RoleRefDto { name: n.into(), profile: None, size: None };
    let req = SuggestCombosReqDto { roles: vec![r("heading"), r("body"), r("ui")], seed: 1, ..Default::default() };
    assert!(app_lib::services::suggest_pair::suggest_combos(&st, &req).is_ok());
}

#[test]
fn mmr_select_prefers_diverse_sets_and_never_repeats_an_identical_one() {
    use app_lib::services::suggest_pair::mmr_select;
    let f = |a: &str, b: &str| vec![a.to_string(), b.to_string()];
    // 0 và 1 giống hệt nhau; 2 cùng họ tiêu đề với 0; 3 hoàn toàn khác nhưng điểm thấp hơn
    let items = vec![(90, f("a", "x")), (89, f("a", "x")), (88, f("a", "y")), (70, f("b", "z"))];
    let pick = mmr_select(&items, 3, 0.7);
    assert_eq!(pick[0], 0);
    assert!(!pick.contains(&1), "không chọn bộ trùng hệt: {pick:?}");
    assert!(pick.contains(&3), "bộ khác hẳn được ưu tiên hơn bộ cùng họ tiêu đề: {pick:?}");
    // hết bộ khác nhau thì dừng sớm, không đệm bằng bộ trùng
    assert_eq!(mmr_select(&[(90, f("a", "x")), (80, f("a", "x"))], 4, 0.7), vec![0]);
}

#[test]
fn combos_report_soft_family_rules_without_dropping_the_set() {
    let (_d, st) = setup();
    let r = |n: &str| RoleRefDto { name: n.into(), profile: None, size: None };
    let roles = vec![r("display"), r("heading"), r("body"), r("caption")];
    let f = app_lib::services::suggest_pair::suggest_combos;
    let tight = f(&st, &SuggestCombosReqDto { roles: roles.clone(), seed: 5, template: Some("brand".into()), ..Default::default() }).unwrap();
    let loose = f(&st, &SuggestCombosReqDto { roles, seed: 5, template: Some("editorial".into()), ..Default::default() }).unwrap();
    assert!(!tight.is_empty(), "luật mềm không loại hẳn bộ nào");
    let lvl = |c: &app_lib::dto::suggest::ComboSuggestionDto| c.warnings.iter().find(|w| w.code == "family_count").map(|w| w.params.iter().find(|p| p.key == "level").unwrap().value);
    for c in &tight {
        assert_eq!(lvl(c), Some(2.0), "4 họ ở template brand (≤2) là phạt mạnh: {:?}", c.warnings);
        assert!(c.score <= 75);
    }
    for c in &loose {
        assert_eq!(lvl(c), Some(1.0), "4 họ ở template editorial (≤3) là phạt nhẹ: {:?}", c.warnings);
    }
}

/// Owner phàn nàn "lặp lại vài font an toàn": đo trên output THẬT với 13 family.
#[test]
fn suggested_combos_spread_partners_across_families() {
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = d.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    for name in [
        "bebas_neue.ttf", "chonburi.ttf", "dancing_script_vf.ttf", "dm_serif_display.ttf", "fira_sans_regular.ttf", "libre_baskerville.ttf",
        "miltonian.ttf", "open_sans.ttf", "oswald_vf.ttf", "playfair_display.ttf", "public_sans_vf.ttf", "roboto.ttf", "source_code_pro.ttf",
    ] {
        std::fs::copy(fixture(name), dir.join(name)).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(120)));
    assert!(wait_rebuilt(&st, Duration::from_secs(120)));
    let r = |n: &str| RoleRefDto { name: n.into(), profile: None, size: None };
    for seed in 1..=5u64 {
        let req = SuggestCombosReqDto { roles: vec![r("heading"), r("body")], k: 5, seed, ..Default::default() };
        let out = app_lib::services::suggest_pair::suggest_combos(&st, &req).unwrap();
        assert!(out.len() >= 4, "seed {seed}: {} bộ", out.len());
        let partners: Vec<&str> = out.iter().map(|c| c.slots[1].row.family.as_str()).collect();
        let mut count = std::collections::HashMap::new();
        for p in &partners {
            *count.entry(*p).or_insert(0usize) += 1;
        }
        assert!(count.len() >= 3, "seed {seed}: {partners:?}");
        assert!(count.values().all(|n| *n * 2 <= out.len()), "seed {seed}: {partners:?}");
        for c in &out {
            assert!(c.slots.iter().all(|s| s.reasons.iter().all(|w| !w.code.contains(' '))));
            assert!(c.slots[1].row.family != "Dancing Script" && c.slots[1].row.family != "Bebas Neue", "body không nhận script/display: {partners:?}");
        }
        assert!(out.iter().any(|c| !c.slots[1].reasons.is_empty()), "mỗi vai có lý do riêng");
    }
    // gợi ý đối tác: mỗi family nhiều nhất một ứng viên
    let a = anchor_of(&st, "Playfair Display");
    let page = app_lib::services::suggest_pair::suggest_partners(&st, &a, &SuggestPartnersReqDto { limit: 100, ..Default::default() }).unwrap();
    let mut seen = std::collections::HashSet::new();
    assert!(page.items.iter().all(|i| seen.insert(i.row.family.clone())));
}

/// Đổi tên họ trong bản sao fixture (cùng độ dài, cả bản ghi UTF-16BE lẫn ASCII).
fn renamed(name: &str, from: &str, to: &str, dest: &Path) {
    assert_eq!(from.len(), to.len());
    let mut data = std::fs::read(fixture(name)).unwrap();
    let wide = |s: &str| s.encode_utf16().flat_map(u16::to_be_bytes).collect::<Vec<u8>>();
    for (a, b) in [(wide(from), wide(to)), (from.as_bytes().to_vec(), to.as_bytes().to_vec())] {
        let mut i = 0;
        while i + a.len() <= data.len() {
            if data[i..i + a.len()] == a[..] {
                data[i..i + a.len()].copy_from_slice(&b);
                i += a.len();
            } else {
                i += 1;
            }
        }
    }
    std::fs::write(dest, data).unwrap();
}

#[test]
fn partners_keep_siblings_of_the_anchors_own_superfamily() {
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = d.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::copy(fixture("roboto.ttf"), dir.join("roboto.ttf")).unwrap();
    renamed("libre_baskerville.ttf", "Libre Baskerville", "Roboto Serif Text", &dir.join("serif.ttf"));
    renamed("open_sans.ttf", "Open Sans", "Roboto UI", &dir.join("ui.ttf"));
    // hai face khác phân loại cùng mang một tên family
    renamed("miltonian.ttf", "Miltonian", "Roboto UI", &dir.join("ui_display.ttf"));
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));
    let a = anchor_of(&st, "Roboto");
    let page = app_lib::services::suggest_pair::suggest_partners(&st, &a, &SuggestPartnersReqDto { limit: 100, ..Default::default() }).unwrap();
    let got: Vec<&str> = page.items.iter().map(|i| i.row.family.as_str()).collect();
    assert!(got.contains(&"Roboto Serif Text") && got.contains(&"Roboto UI"), "{got:?}");
    // vai heading: cả hai face "Roboto UI" đều đủ điều kiện, danh sách chỉ được giữ một
    let req = SuggestPartnersReqDto { limit: 100, target_role: role("heading"), ..Default::default() };
    let page = app_lib::services::suggest_pair::suggest_partners(&st, &a, &req).unwrap();
    let got: Vec<&str> = page.items.iter().map(|i| i.row.family.as_str()).collect();
    let mut seen = std::collections::HashSet::new();
    assert!(got.contains(&"Roboto UI") && got.iter().all(|f| seen.insert(*f)), "không family nào xuất hiện hai lần: {got:?}");
}

#[test]
fn a_width_variant_anchor_still_sees_its_base_family() {
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = d.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    // neo "Roboto UI Narrow", họ gốc "Roboto UI"
    renamed("libre_baskerville.ttf", "Libre Baskerville", "Roboto Serif Text", &dir.join("serif.ttf"));
    renamed("open_sans.ttf", "Open Sans", "Roboto UI", &dir.join("base.ttf"));
    renamed("playfair_display.ttf", "Playfair Display", "Roboto UI Narrow", &dir.join("narrow.ttf"));
    // chị em cùng phân loại, cùng bậc với họ gốc: không có luật riêng thì hai họ tranh một chỗ
    renamed("open_sans.ttf", "Open Sans", "Roboto 42", &dir.join("sib.ttf"));
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));
    let a = anchor_of(&st, "Roboto UI Narrow");
    let req = SuggestPartnersReqDto { limit: 100, target_role: role("body"), ..Default::default() };
    let page = app_lib::services::suggest_pair::suggest_partners(&st, &a, &req).unwrap();
    let got: Vec<&str> = page.items.iter().map(|i| i.row.family.as_str()).collect();
    assert!(got.contains(&"Roboto UI") && got.contains(&"Roboto 42"), "{got:?}");
}

/// Bản sao Roboto với OS/2 usWeightClass khác: cùng họ, khác weight (không cần thêm fixture).
fn with_weight(src: &Path, dst: &Path, weight: u16) {
    let mut b = std::fs::read(src).unwrap();
    let tables = u16::from_be_bytes([b[4], b[5]]) as usize;
    let rec = (0..tables).map(|i| 12 + i * 16).find(|r| &b[*r..*r + 4] == b"OS/2").expect("OS/2");
    let at = u32::from_be_bytes(b[rec + 8..rec + 12].try_into().unwrap()) as usize + 4;
    b[at..at + 2].copy_from_slice(&weight.to_be_bytes());
    std::fs::write(dst, b).unwrap();
}

fn weights_library(root: &Path) -> Arc<AppState> {
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = root.join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::copy(fixture("roboto.ttf"), dir.join("roboto.ttf")).unwrap();
    for w in [600u16, 700, 900] {
        with_weight(&fixture("roboto.ttf"), &dir.join(format!("roboto_{w}.ttf")), w);
    }
    std::fs::copy(fixture("playfair_display.ttf"), dir.join("playfair_display.ttf")).unwrap();
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));
    st
}

fn roboto_regular(st: &AppState) -> FaceKeyDto {
    let q = FaceQueryDto { text: Some("Roboto".into()), limit: 50, ..Default::default() };
    key(library::query_faces(st, &q).unwrap().items.iter().find(|r| r.weight_class == Some(400) && r.family == "Roboto").expect("Roboto 400"))
}

#[test]
fn weight_width_returns_several_faces_of_the_anchor_family() {
    use app_lib::services::suggest_pair::suggest_partners;
    let d = tempfile::tempdir().unwrap();
    let st = weights_library(d.path());
    let a = roboto_regular(&st);
    let req = SuggestPartnersReqDto {
        anchor_role: role("body"),
        target_role: role("heading"),
        styles: vec!["weight_width".into()],
        limit: 100,
        ..Default::default()
    };
    let p = suggest_partners(&st, &a, &req).unwrap();
    let mut weights: Vec<u16> = p.items.iter().map(|i| i.row.weight_class.unwrap()).collect();
    weights.sort_unstable();
    assert_eq!(weights, [600, 700, 900], "mỗi weight một face, không gộp về một face mỗi họ: {:?}", p.items.iter().map(|i| &i.reasons).collect::<Vec<_>>());
    assert!(p.items.iter().all(|i| i.row.family == "Roboto" && i.styles == ["weight_width"]));
    assert!(p.items.iter().all(|i| i.reasons[0].code == "weight_contrast"));
    // chế độ Tự động giữ một face mỗi họ, và nhãn đầu là kiểu cụ thể nhất
    let auto = suggest_partners(&st, &a, &SuggestPartnersReqDto { styles: vec![], ..req.clone() }).unwrap();
    let roboto: Vec<_> = auto.items.iter().filter(|i| i.row.family == "Roboto").collect();
    assert_eq!(roboto.len(), 1);
    assert_eq!(roboto[0].styles[0], "weight_width", "{:?}", roboto[0].styles);
}

#[test]
fn harmony_says_why_it_cannot_run_instead_of_returning_silently() {
    use app_lib::services::suggest_pair::suggest_partners;
    let (_d, st) = setup();
    let a = anchor_of(&st, "Playfair Display");
    let req = SuggestPartnersReqDto { styles: vec!["harmony".into()], limit: 20, ..Default::default() };
    let p = suggest_partners(&st, &a, &req).unwrap();
    assert_eq!(p.total, 0);
    let u: Vec<(&str, &str)> = p.unavailable.iter().map(|u| (u.style.as_str(), u.code.as_str())).collect();
    assert_eq!(u, [("harmony", "harmony_no_model")]);
    // lượt Tự động cũng báo, để UI khoá lựa chọn kèm lý do
    let auto = suggest_partners(&st, &a, &SuggestPartnersReqDto { limit: 20, ..Default::default() }).unwrap();
    assert_eq!(auto.unavailable.len(), 1);
}

#[test]
fn mono_companion_reaches_a_real_mono_through_role_and_gate() {
    use app_lib::services::suggest_pair::suggest_partners;
    let (_d, st) = setup();
    let ask = |anchor: &str| {
        let req = SuggestPartnersReqDto {
            anchor_role: role("body"),
            target_role: role("mono"),
            styles: vec!["mono_companion".into()],
            limit: 20,
            ..Default::default()
        };
        suggest_partners(&st, &anchor_of(&st, anchor), &req).unwrap()
    };
    let p = ask("Public Sans");
    assert_eq!(p.items.iter().map(|i| i.row.family.as_str()).collect::<Vec<_>>(), ["Source Code Pro"]);
    assert_eq!(p.items[0].reasons[0].code, "mono_companion_match");
    // mono là vai phụ trợ, không phải cặp chữ chính: không bị chế độ "safe" của Pairing lọc mất
    assert_eq!(p.items[0].gate, "safe");
    // x-height Roboto 0,528 và Source Code Pro 0,486 lệch 0,042 > 0,041: không gợi ý
    assert_eq!(ask("Roboto").total, 0);
}

#[test]
fn partners_carry_basis_and_contrast_axes_filter_by_level() {
    use app_lib::dto::suggest::{ContrastAxesDto, ContrastLevelDto};
    let (_d, st) = setup();
    let a = anchor_of(&st, "Playfair Display");
    let ps = app_lib::services::suggest_pair::suggest_partners;
    let all = ps(&st, &a, &SuggestPartnersReqDto { limit: 100, ..Default::default() }).unwrap();
    assert!(!all.items.is_empty());
    assert_eq!(all.applied.anchor_role, "heading");
    assert_eq!(all.applied.target_role, "body");
    assert!(all.applied.unavailable_axes.is_empty());
    // mọi mục mang cơ sở; số đi kèm hợp lệ; lý do số có mã/đơn vị cố định
    let units = ["bool", "pct", "units", "deg", "count"];
    assert!(all.items.iter().flat_map(|i| &i.basis.reasons).all(|r| units.contains(&r.unit.as_str()) && r.value.is_finite() && r.value >= 0.0));
    for it in &all.items {
        if let Some(w) = it.basis.weight {
            assert!(w.value.is_some_and(|v| v >= 0.0));
        }
    }
    // lọc theo lớp tương phản: mọi kết quả đều đạt đúng mức đó, và là tập con của kết quả không lọc
    let want = ContrastAxesDto { class: Some(ContrastLevelDto::Contrast), ..Default::default() };
    let f = ps(&st, &a, &SuggestPartnersReqDto { limit: 100, contrast_axes: Some(want.clone()), ..Default::default() }).unwrap();
    assert!(f.items.iter().all(|i| i.basis.class.is_some_and(|c| c.level == ContrastLevelDto::Contrast)));
    assert!(f.total <= all.total);
    assert_eq!(f.applied.contrast_axes, want);
    // personality: chỉ giữ đối tác đạt mức cao ở chiều đó (chưa face nào có điểm → rỗng)
    let pw = ContrastAxesDto { personality: Some(ContrastPersonalityDto { dim: PersonalityDimDto::Competence }), ..Default::default() };
    let req = SuggestPartnersReqDto { limit: 100, contrast_axes: Some(pw), ..Default::default() };
    let p = ps(&st, &a, &req).unwrap();
    assert!(p.applied.unavailable_axes.is_empty());
    assert_eq!(p.total, 0);
    let pick = all.items[0].face.clone();
    let hash = blake3::Hash::from_hex(&pick.hash_hex).unwrap().as_bytes().to_vec();
    st.with_store(|s| {
        s.conn()
            .execute(
                "INSERT INTO face_personality(hash,face_index,dim,score,confidence,level,model_version,source)
                 VALUES (?1,?2,'competence',0.9,0.9,'high','t','head')",
                rusqlite::params![hash, pick.face_index],
            )
            .unwrap();
        Ok(())
    })
    .unwrap();
    let p = ps(&st, &a, &req).unwrap();
    assert_eq!(p.items.iter().map(|i| i.face.clone()).collect::<Vec<_>>(), [pick]);
}

#[test]
fn partners_languages_validate_script_codes_and_limit_pages_past_100() {
    let (_d, st) = setup();
    let a = anchor_of(&st, "Playfair Display");
    let ps = app_lib::services::suggest_pair::suggest_partners;
    let bad = ps(&st, &a, &SuggestPartnersReqDto { languages: Some(vec!["Zzzz".into()]), ..Default::default() }).unwrap_err();
    assert_eq!(bad.code, "script_unknown");
    // Latn không lọc thêm
    let latn = ps(&st, &a, &SuggestPartnersReqDto { limit: 100, languages: Some(vec!["Latn".into()]), ..Default::default() }).unwrap();
    let none = ps(&st, &a, &SuggestPartnersReqDto { limit: 100, ..Default::default() }).unwrap();
    assert_eq!(latn.total, none.total);
    let cyr = ps(&st, &a, &SuggestPartnersReqDto { limit: 100, languages: Some(vec!["Cyrl".into()]), ..Default::default() }).unwrap();
    assert!(cyr.total <= none.total);
    assert_eq!(cyr.applied.languages, vec!["Cyrl".to_string()]);
    // limit lớn hơn 100 không bị cắt về 100; trang bằng offset khớp trang liền
    let big = ps(&st, &a, &SuggestPartnersReqDto { limit: 500, ..Default::default() }).unwrap();
    assert_eq!(big.items.len() as u64, big.total.min(500));
    let first = ps(&st, &a, &SuggestPartnersReqDto { limit: 2, offset: 0, ..Default::default() }).unwrap();
    let second = ps(&st, &a, &SuggestPartnersReqDto { limit: 2, offset: 2, ..Default::default() }).unwrap();
    let ids: Vec<_> = big.items.iter().take(4).map(|i| i.face.clone()).collect();
    let paged: Vec<_> = first.items.iter().chain(second.items.iter()).map(|i| i.face.clone()).collect();
    assert_eq!(ids, paged);
}

#[test]
fn combos_slots_carry_basis_against_the_anchor() {
    let (_d, st) = setup();
    let c = app_lib::services::suggest_pair::suggest_combos(&st, &SuggestCombosReqDto { k: 5, seed: 7, ..Default::default() }).unwrap();
    assert!(!c.is_empty());
    for combo in &c {
        assert!(combo.slots[0].basis.is_none());
        assert!(combo.slots.iter().skip(1).all(|s| s.basis.is_some()));
    }
}
