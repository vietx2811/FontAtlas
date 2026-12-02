//! Giải quyết trùng lặp end-to-end: quét thật → xem trước → áp dụng (ẩn / Thùng rác giả) → hoàn tác.
mod common;
use common::nz;

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use app_lib::dto::dup_resolve::*;
use app_lib::dto::library::*;
use app_lib::index_bundle::wait_rebuilt;
use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, dup_resolve, duplicates, library, sources};
use app_lib::state::{AppDirs, AppState};

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name)
}

fn patch_name(bytes: &[u8], from: &str, to: &str) -> Vec<u8> {
    assert_eq!(from.len(), to.len());
    let u16be = |s: &str| s.encode_utf16().flat_map(|c| c.to_be_bytes()).collect::<Vec<u8>>();
    let mut out = bytes.to_vec();
    for (a, b) in [(from.as_bytes().to_vec(), to.as_bytes().to_vec()), (u16be(from), u16be(to))] {
        let mut i = 0;
        while i + a.len() <= out.len() {
            if out[i..i + a.len()] == a[..] {
                out[i..i + a.len()].copy_from_slice(&b);
                i += a.len();
            } else {
                i += 1;
            }
        }
    }
    out
}

fn patch_revision(bytes: &[u8], revision: f64) -> Vec<u8> {
    let mut out = bytes.to_vec();
    let n = u16::from_be_bytes([out[4], out[5]]) as usize;
    for i in 0..n {
        let rec = 12 + i * 16;
        if &out[rec..rec + 4] == b"head" {
            let off = u32::from_be_bytes(out[rec + 8..rec + 12].try_into().unwrap()) as usize;
            out[off + 4..off + 8].copy_from_slice(&((revision * 65536.0).round() as u32).to_be_bytes());
            return out;
        }
    }
    panic!("không có bảng head");
}

fn state_with(root: &Path, files: &[(&str, Vec<u8>)]) -> Arc<AppState> {
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = root.join("Fonts");
    for (rel, bytes) in files {
        let p = dir.join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, bytes).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));
    st
}

static SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());
fn serial() -> std::sync::MutexGuard<'static, ()> {
    SERIAL.lock().unwrap_or_else(|e| e.into_inner())
}

fn all() -> FaceQueryDto {
    FaceQueryDto::default()
}

fn total(st: &AppState) -> u64 {
    library::query_faces(st, &FaceQueryDto { limit: 100, ..Default::default() }).unwrap().total
}

fn req(plan: &ResolvePlanDto, action: ResolveActionDto) -> ResolveRequestDto {
    ResolveRequestDto {
        items: plan
            .items
            .iter()
            .map(|i| ResolveItemDto {
                kind: i.kind,
                key: i.key.clone(),
                keeper_path: i.keeper.path.clone(),
                loser_paths: i.losers.iter().map(|l| l.path.clone()).collect(),
                member_paths: i.member_paths.clone(),
            })
            .collect(),
        action,
        explicit_trash_paths: vec![],
        mode: ResolveModeDto::Chosen,
        join_batch: None,
    }
}

/// Thùng rác giả: chuyển vào thư mục riêng của test.
fn fake_trash(dir: &Path) -> impl Fn(&Path) -> Result<PathBuf, String> + '_ {
    move |p: &Path| {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        let to = dir.join(format!("{}-{}", dir.read_dir().unwrap().count(), p.file_name().unwrap().to_string_lossy()));
        std::fs::rename(p, &to).map_err(|e| e.to_string())?;
        Ok(to)
    }
}

fn no_trash(_: &Path) -> Result<PathBuf, String> {
    Err("không được gọi".into())
}

#[test]
fn same_file_copies_hide_one_path_keep_the_other_and_never_touch_files() {
    let _g = serial();
    let td = tempfile::tempdir().unwrap();
    let roboto = std::fs::read(fixture("roboto.ttf")).unwrap();
    let st = state_with(td.path(), &[("a/roboto.ttf", roboto.clone()), ("b/Roboto (1).ttf", roboto)]);

    let plan = dup_resolve::resolve_preview(&st, &ResolveScopeDto::AllSafe, &all()).unwrap();
    assert_eq!(plan.items.len(), 1);
    let it = &plan.items[0];
    assert!(it.auto_safe);
    assert!(nz(&it.keeper.path).ends_with("a/roboto.ttf"), "giữ tên sạch: {}", it.keeper.path);
    assert_eq!(it.reason.code, "same_content_tidiest_path");
    assert_eq!((plan.keep_count, plan.hide_count), (1, 1));

    let r = dup_resolve::resolve_apply(&st, &req(&plan, ResolveActionDto::Hide), &no_trash, 1000).unwrap();
    assert!(r.failed.is_empty(), "{:?}", r.failed);
    assert_eq!(r.done.len(), 1);
    assert!(Path::new(&it.losers[0].path).is_file(), "ẩn không đụng tệp");
    assert_eq!(total(&st), 1, "font vẫn hiện một lần");
    assert!(duplicates::duplicate_groups(&st, &all()).unwrap().is_empty(), "nhóm biến mất");
    assert_eq!(duplicates::duplicate_summary(&st, &all()).unwrap().total, 0);

    let u = dup_resolve::resolve_undo(&st, &[r.done[0].id], 2000).unwrap();
    assert!(u.failed.is_empty() && !u.needs_rescan);
    assert_eq!(duplicates::duplicate_groups(&st, &all()).unwrap().len(), 1, "hoàn tác: nhóm trở lại");
}

#[test]
fn newer_version_is_kept_older_goes_to_trash_and_undo_puts_the_file_back() {
    let _g = serial();
    let td = tempfile::tempdir().unwrap();
    let base = std::fs::read(fixture("playfair_display.ttf")).unwrap();
    let v_old = patch_revision(&base, 1.203);
    let v_new = patch_revision(&patch_name(&base, "Version 1.203", "Version 1.204"), 1.204);
    let st = state_with(td.path(), &[("old/playfair.ttf", v_old.clone()), ("new/playfair.ttf", v_new)]);

    let plan = dup_resolve::resolve_preview(&st, &ResolveScopeDto::AllSafe, &all()).unwrap();
    let it = &plan.items[0];
    assert!(nz(&it.keeper.path).ends_with("new/playfair.ttf"));
    assert_eq!(it.reason.code, "newer_version");
    assert_eq!(it.reason.args["keep"], "Version 1.204");
    assert!(it.warnings.iter().any(|w| w.code == "may_reflow"));
    let loser = it.losers[0].path.clone();
    assert!(it.losers[0].trash.allowed);

    let trash_dir = td.path().join("trash");
    let r = dup_resolve::resolve_apply(&st, &req(&plan, ResolveActionDto::Trash), &fake_trash(&trash_dir), 1000).unwrap();
    assert!(r.failed.is_empty(), "{:?}", r.failed);
    assert!(!Path::new(&loser).exists(), "tệp cũ đã vào Thùng rác");
    let t = r.done[0].trash_path.clone().unwrap();
    assert!(Path::new(&t).exists());
    assert_eq!(r.done[0].action, ResolveActionDto::Trash);
    assert_eq!(total(&st), 1);

    let list = dup_resolve::resolve_list(&st, false).unwrap();
    assert_eq!(list.len(), 1);
    assert!(list[0].can_undo);
    assert_eq!(list[0].family.as_deref(), Some("Playfair Display"));

    let u = dup_resolve::resolve_undo(&st, &[r.done[0].id], 2000).unwrap();
    assert!(u.failed.is_empty(), "{:?}", u.failed);
    assert!(u.needs_rescan);
    assert!(Path::new(&loser).is_file(), "tệp về đúng chỗ cũ");
    assert!(!Path::new(&t).exists());
    assert_eq!(std::fs::read(&loser).unwrap(), v_old, "nội dung nguyên vẹn");
    assert!(dup_resolve::resolve_list(&st, false).unwrap().is_empty());
}

#[test]
fn undo_fails_cleanly_when_the_trash_was_emptied_or_the_old_place_is_taken() {
    let _g = serial();
    let td = tempfile::tempdir().unwrap();
    let base = std::fs::read(fixture("playfair_display.ttf")).unwrap();
    let v_new = patch_revision(&patch_name(&base, "Version 1.203", "Version 1.204"), 1.204);
    let st = state_with(td.path(), &[("old/playfair.ttf", patch_revision(&base, 1.203)), ("new/playfair.ttf", v_new)]);
    let plan = dup_resolve::resolve_preview(&st, &ResolveScopeDto::AllSafe, &all()).unwrap();
    let loser = plan.items[0].losers[0].path.clone();
    let trash_dir = td.path().join("trash");
    let r = dup_resolve::resolve_apply(&st, &req(&plan, ResolveActionDto::Trash), &fake_trash(&trash_dir), 1000).unwrap();
    let id = r.done[0].id;

    std::fs::write(&loser, b"tep khac").unwrap();
    let u = dup_resolve::resolve_undo(&st, &[id], 2000).unwrap();
    assert_eq!(u.failed[0].code, "path_occupied");
    assert_eq!(std::fs::read(&loser).unwrap(), b"tep khac", "không ghi đè tệp khác");
    std::fs::remove_file(&loser).unwrap();

    std::fs::remove_file(r.done[0].trash_path.as_ref().unwrap()).unwrap();
    let u = dup_resolve::resolve_undo(&st, &[id], 2000).unwrap();
    assert_eq!(u.failed[0].code, "trash_emptied");
    assert_eq!(dup_resolve::resolve_list(&st, false).unwrap().len(), 1, "quyết định vẫn còn, không nửa vời");
}

#[test]
fn links_follow_the_keeper_when_an_older_version_is_hidden() {
    let _g = serial();
    let td = tempfile::tempdir().unwrap();
    let base = std::fs::read(fixture("playfair_display.ttf")).unwrap();
    let v_new = patch_revision(&patch_name(&base, "Version 1.203", "Version 1.204"), 1.204);
    let st = state_with(td.path(), &[("old/playfair.ttf", patch_revision(&base, 1.203)), ("new/playfair.ttf", v_new)]);
    let plan = dup_resolve::resolve_preview(&st, &ResolveScopeDto::AllSafe, &all()).unwrap();
    let (keep, lose) = (plan.items[0].keeper.face.clone(), plan.items[0].losers[0].face.clone());
    library::set_favorite(&st, &lose, true).unwrap();

    let r = dup_resolve::resolve_apply(&st, &req(&plan, ResolveActionDto::Hide), &no_trash, 1000).unwrap();
    assert_eq!(r.done[0].links_moved, 1);
    let fav = library::query_faces(&st, &FaceQueryDto { favorites_only: true, limit: 10, ..Default::default() }).unwrap();
    assert_eq!(fav.items.len(), 1, "yêu thích không biến mất khỏi thư viện");
    assert_eq!(fav.items[0].hash_hex, keep.hash_hex);
    dup_resolve::resolve_undo(&st, &[r.done[0].id], 2000).unwrap();
    let fav = library::query_faces(&st, &FaceQueryDto { favorites_only: true, limit: 10, ..Default::default() }).unwrap();
    assert_eq!(fav.items.len(), 1);
    assert_eq!(fav.items[0].hash_hex, lose.hash_hex, "hoàn tác trả yêu thích về bản cũ");
}

#[test]
fn apply_revalidates_and_refuses_unsafe_requests() {
    let _g = serial();
    let td = tempfile::tempdir().unwrap();
    let base = std::fs::read(fixture("playfair_display.ttf")).unwrap();
    let v_new = patch_revision(&patch_name(&base, "Version 1.203", "Version 1.204"), 1.204);
    let st = state_with(td.path(), &[("old/playfair.ttf", patch_revision(&base, 1.203)), ("new/playfair.ttf", v_new)]);
    let plan = dup_resolve::resolve_preview(&st, &ResolveScopeDto::AllSafe, &all()).unwrap();
    let it = &plan.items[0];
    let mk = |keeper: &str, losers: Vec<String>| ResolveRequestDto {
        items: vec![ResolveItemDto { kind: it.kind, key: it.key.clone(), keeper_path: keeper.into(), loser_paths: losers, member_paths: it.member_paths.clone() }],
        action: ResolveActionDto::Hide,
        explicit_trash_paths: vec![],
        mode: ResolveModeDto::Chosen,
        join_batch: None,
    };
    // bản giữ không thuộc nhóm / bản thua trùng bản giữ / bản thua lạ
    let r = dup_resolve::resolve_apply(&st, &mk("/khong/co.ttf", vec![it.losers[0].path.clone()]), &no_trash, 1).unwrap();
    assert_eq!(r.failed[0].code, "keeper_not_in_group");
    let r = dup_resolve::resolve_apply(&st, &mk(&it.keeper.path, vec![it.keeper.path.clone()]), &no_trash, 1).unwrap();
    assert_eq!(r.failed[0].code, "not_allowed");
    let r = dup_resolve::resolve_apply(&st, &mk(&it.keeper.path, vec!["/la.ttf".into()]), &no_trash, 1).unwrap();
    assert_eq!(r.failed[0].code, "loser_not_in_group");
    // bản giữ mất khỏi đĩa → không ẩn gì
    std::fs::remove_file(&it.keeper.path).unwrap();
    let r = dup_resolve::resolve_apply(&st, &mk(&it.keeper.path, vec![it.losers[0].path.clone()]), &no_trash, 1).unwrap();
    assert_eq!(r.failed[0].code, "keeper_missing");
    assert!(r.done.is_empty());
    assert!(dup_resolve::resolve_list(&st, true).unwrap().is_empty());
}

#[test]
fn trash_is_refused_for_paths_outside_user_folders_but_hide_is_allowed() {
    let _g = serial();
    let td = tempfile::tempdir().unwrap();
    let base = std::fs::read(fixture("playfair_display.ttf")).unwrap();
    let v_new = patch_revision(&patch_name(&base, "Version 1.203", "Version 1.204"), 1.204);
    let st = state_with(td.path(), &[("old/playfair.ttf", patch_revision(&base, 1.203)), ("new/playfair.ttf", v_new)]);
    let plan = dup_resolve::resolve_preview(&st, &ResolveScopeDto::AllSafe, &all()).unwrap();
    // đổi nguồn thành "system": chỉ ẩn được, không Thùng rác
    st.with_user(|s| {
        s.conn().execute("UPDATE u.sources SET kind='system'", []).unwrap();
        Ok(())
    })
    .unwrap();
    let r = dup_resolve::resolve_apply(&st, &req(&plan, ResolveActionDto::Trash), &no_trash, 1).unwrap();
    assert_eq!(r.failed[0].code, "not_allowed");
    assert!(Path::new(&plan.items[0].losers[0].path).is_file());
    let r = dup_resolve::resolve_apply(&st, &req(&plan, ResolveActionDto::Hide), &no_trash, 2).unwrap();
    assert!(r.failed.is_empty() && r.done.len() == 1);
}

#[test]
fn ignoring_a_group_hides_it_everywhere_and_unignoring_brings_it_back() {
    let _g = serial();
    let td = tempfile::tempdir().unwrap();
    let base = std::fs::read(fixture("playfair_display.ttf")).unwrap();
    let v_new = patch_revision(&patch_name(&base, "Version 1.203", "Version 1.204"), 1.204);
    let st = state_with(td.path(), &[("old/playfair.ttf", patch_revision(&base, 1.203)), ("new/playfair.ttf", v_new)]);
    let g = app_lib::services::duplicates::duplicate_groups(&st, &all()).unwrap();
    assert_eq!(g.len(), 1);
    let (kind, key) = (g[0].kind, g[0].key.clone());

    app_lib::services::duplicates::duplicate_ignore(&st, kind, &key, 5).unwrap();
    assert!(app_lib::services::duplicates::duplicate_groups(&st, &all()).unwrap().is_empty());
    assert_eq!(app_lib::services::duplicates::duplicate_summary(&st, &all()).unwrap().total, 0);
    let plan = dup_resolve::resolve_preview(&st, &ResolveScopeDto::All, &all()).unwrap();
    assert!(plan.items.is_empty() && plan.needs_review == 0, "nhóm đã bỏ qua không vào 'giải quyết tất cả'");
    let ig = app_lib::services::duplicates::duplicate_ignored(&st).unwrap();
    assert_eq!(ig.len(), 1);
    assert_eq!((ig[0].group.key.as_str(), ig[0].ignored_at), (key.as_str(), 5));
    assert_eq!(ig[0].group.faces.len(), 2);

    app_lib::services::duplicates::duplicate_unignore(&st, kind, &key).unwrap();
    assert_eq!(app_lib::services::duplicates::duplicate_groups(&st, &all()).unwrap().len(), 1);
    assert!(app_lib::services::duplicates::duplicate_ignored(&st).unwrap().is_empty());
}

#[test]
fn source_priority_decides_which_copy_is_kept() {
    let _g = serial();
    let td = tempfile::tempdir().unwrap();
    let roboto = std::fs::read(fixture("roboto.ttf")).unwrap();
    let st = state_with(td.path(), &[("a/roboto.ttf", roboto.clone())]);
    // nguồn thứ hai có bản sao cùng nội dung
    let dir2 = td.path().join("Second");
    std::fs::create_dir_all(&dir2).unwrap();
    std::fs::write(dir2.join("roboto.ttf"), roboto).unwrap();
    sources::add_source(&st, dir2.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));

    let all_order = dup_resolve::source_priority(&st).unwrap();
    assert_eq!(all_order.len(), 3, "Library (luôn có) + hai thư mục");
    let lib = st.with_store(|s| Ok(s.library_source()?.unwrap().id)).unwrap();
    // font chưa có bản Library: chỉ hai thư mục tranh nhau
    let order: Vec<i64> = all_order.into_iter().filter(|id| *id != lib).collect();
    let plan = dup_resolve::resolve_preview(&st, &ResolveScopeDto::AllSafe, &all()).unwrap();
    assert_eq!(plan.items[0].reason.code, "preferred_source");
    assert_eq!(plan.items[0].keeper.source_id, order[0], "mặc định: nguồn thêm trước");

    let flipped = dup_resolve::set_source_priority(&st, &[order[1]]).unwrap();
    assert_eq!(flipped[0], order[1]);
    let plan = dup_resolve::resolve_preview(&st, &ResolveScopeDto::AllSafe, &all()).unwrap();
    assert_eq!(plan.items[0].keeper.source_id, order[1], "đổi thứ tự → đổi bản giữ");
    assert!(dup_resolve::set_source_priority(&st, &[9999]).is_err());
}

fn item_of(it: &PlanItemDto, keeper: &str, losers: &[&str], members: Vec<String>) -> ResolveItemDto {
    let p = |n: &str| it.member_paths.iter().find(|m| nz(m).contains(&format!("/{n}/"))).unwrap().clone();
    ResolveItemDto { kind: it.kind, key: it.key.clone(), keeper_path: p(keeper), loser_paths: losers.iter().map(|l| p(l)).collect(), member_paths: members }
}

#[test]
fn a_second_request_can_join_the_batch_of_the_first_and_one_undo_reverts_both() {
    let _g = serial();
    let td = tempfile::tempdir().unwrap();
    let base = std::fs::read(fixture("playfair_display.ttf")).unwrap();
    let st = state_with(td.path(), &[("v1/playfair.ttf", patch_revision(&base, 1.1)), ("v2/playfair.ttf", patch_revision(&base, 1.2)), ("v3/playfair.ttf", patch_revision(&base, 1.3))]);
    let plan = dup_resolve::resolve_preview(&st, &ResolveScopeDto::All, &all()).unwrap();
    let it = &plan.items[0];
    let all_members = it.member_paths.clone();
    let trash_dir = td.path().join("trash");

    // yêu cầu 1: Thùng rác v2
    let r1 = dup_resolve::resolve_apply(
        &st,
        &ResolveRequestDto { items: vec![item_of(it, "v3", &["v2"], all_members.clone())], action: ResolveActionDto::Trash, explicit_trash_paths: vec![], mode: ResolveModeDto::Chosen, join_batch: None },
        &fake_trash(&trash_dir),
        1000,
    )
    .unwrap();
    assert!(r1.failed.is_empty(), "{:?}", r1.failed);
    // yêu cầu 2: chỉ ẩn v1, vào CÙNG mẻ (nhóm giờ chỉ còn v1, v3)
    let members2: Vec<String> = all_members.iter().filter(|m| !nz(m).contains("/v2/")).cloned().collect();
    let r2 = dup_resolve::resolve_apply(
        &st,
        &ResolveRequestDto { items: vec![item_of(it, "v3", &["v1"], members2)], action: ResolveActionDto::Hide, explicit_trash_paths: vec![], mode: ResolveModeDto::Chosen, join_batch: Some(r1.batch_id.clone()) },
        &no_trash,
        2000,
    )
    .unwrap();
    assert!(r2.failed.is_empty(), "{:?}", r2.failed);
    assert_eq!(r2.batch_id, r1.batch_id, "cùng một batchId");
    let live = dup_resolve::resolve_list(&st, false).unwrap();
    assert_eq!(live.len(), 2);
    assert!(live.iter().all(|r| r.batch_id == r1.batch_id));

    // hoàn tác cả mẻ một lần
    let ids: Vec<i64> = live.iter().map(|r| r.id).collect();
    let u = dup_resolve::resolve_undo(&st, &ids, 3000).unwrap();
    assert!(u.failed.is_empty(), "{:?}", u.failed);
    assert!(dup_resolve::resolve_list(&st, false).unwrap().is_empty());
}

#[test]
fn joining_an_invalid_batch_is_rejected_without_changing_anything() {
    let _g = serial();
    let td = tempfile::tempdir().unwrap();
    let base = std::fs::read(fixture("playfair_display.ttf")).unwrap();
    let st = state_with(td.path(), &[("old/playfair.ttf", patch_revision(&base, 1.1)), ("new/playfair.ttf", patch_revision(&base, 1.2))]);
    let plan = dup_resolve::resolve_preview(&st, &ResolveScopeDto::All, &all()).unwrap();
    let join = |b: &str| {
        let mut r = req(&plan, ResolveActionDto::Hide);
        r.join_batch = Some(b.to_string());
        dup_resolve::resolve_apply(&st, &r, &no_trash, 9)
    };
    // không tồn tại
    assert_eq!(join("dup-1-1").unwrap_err().code, "batch_not_found");
    assert_eq!(join("").unwrap_err().code, "batch_not_found");
    // mẻ của phiên khác (pid khác)
    let it = &plan.items[0];
    let foreign = fontatlas_store::NewResolution {
        kind: "versions".into(),
        group_key: it.key.clone(),
        keeper: fontatlas_store::FaceKey::from_hex(&it.keeper.face.hash_hex, it.keeper.face.face_index).unwrap(),
        keeper_path: it.keeper.path.clone(),
        loser: fontatlas_store::FaceKey::from_hex(&it.losers[0].face.hash_hex, it.losers[0].face.face_index).unwrap(),
        loser_path: it.losers[0].path.clone(),
        action: "hide".into(),
        trash_path: None,
        reason: "{}".into(),
        was_active: false,
        loser_scope: None,
    };
    let id = st.with_store(|s| Ok(s.begin_resolution("dup-5-1", &foreign, 5)?)).unwrap();
    st.with_store(|s| Ok(s.complete_resolution(id, None)?)).unwrap();
    assert_eq!(join("dup-5-1").unwrap_err().code, "batch_other_session");
    // mẻ của phiên này nhưng đã hoàn tác hết
    let mine = format!("dup-6-{}", std::process::id());
    st.with_store(|s| Ok(s.undo_resolution(id, 6).map(|_| ())?)).unwrap();
    let id2 = st.with_store(|s| Ok(s.begin_resolution(&mine, &foreign, 7)?)).unwrap();
    st.with_store(|s| Ok(s.undo_resolution(id2, 8).map(|_| ())?)).unwrap();
    assert_eq!(join(&mine).unwrap_err().code, "batch_undone");
    assert!(dup_resolve::resolve_list(&st, false).unwrap().is_empty(), "không đổi gì");
}

#[test]
fn groups_that_need_a_human_are_not_in_all_safe_but_are_counted() {
    let _g = serial();
    let td = tempfile::tempdir().unwrap();
    let base = std::fs::read(fixture("playfair_display.ttf")).unwrap();
    // cùng revision và cùng ngày head, chỉ khác chuỗi version → không phân biệt được bản mới hơn → cần người xem
    let st = state_with(td.path(), &[("a/p.ttf", patch_revision(&base, 1.2)), ("b/p.ttf", patch_revision(&patch_name(&base, "Version 1.203", "Version 1.204"), 1.2))]);
    let safe = dup_resolve::resolve_preview(&st, &ResolveScopeDto::AllSafe, &all()).unwrap();
    let every = dup_resolve::resolve_preview(&st, &ResolveScopeDto::All, &all()).unwrap();
    assert_eq!(safe.needs_review, 1);
    assert!(safe.items.is_empty(), "không tự quyết khi không biết bản nào mới hơn");
    assert_eq!(every.items.len(), 1);
    let item = &every.items[0];
    assert!(!item.auto_safe && item.review.is_some());
    let one = dup_resolve::resolve_preview(&st, &ResolveScopeDto::Group { kind: item.kind, key: item.key.clone() }, &all()).unwrap();
    assert_eq!(one.items.len(), 1, "xem trước từng nhóm vẫn có quyết định mặc định để người dùng đổi");
}

/// TaskHub: huỷ giữa chừng một mẻ Thùng rác. Bản thua đã làm xong vẫn có sổ + hoàn tác, bản chưa làm giữ nguyên tệp,
/// việc biến mất khỏi khay với kết quả "cancelled".
#[test]
fn cancelling_a_trash_batch_midway_keeps_what_was_done_undoable_and_leaves_the_rest_untouched() {
    use app_lib::dto::tasks::{TaskEvent, TaskOutcome, TaskState};
    let _g = serial();
    let td = tempfile::tempdir().unwrap();
    let base = std::fs::read(fixture("playfair_display.ttf")).unwrap();
    let st = state_with(td.path(), &[("v1/playfair.ttf", patch_revision(&base, 1.1)), ("v2/playfair.ttf", patch_revision(&base, 1.2)), ("v3/playfair.ttf", patch_revision(&base, 1.3))]);
    let plan = dup_resolve::resolve_preview(&st, &ResolveScopeDto::All, &all()).unwrap();
    let it = &plan.items[0];
    let evs: Arc<std::sync::Mutex<Vec<TaskEvent>>> = Arc::new(std::sync::Mutex::new(Vec::new()));
    let e2 = evs.clone();
    st.tasks.events.subscribe(Box::new(move |e| e2.lock().unwrap().push(e)));
    let trash_dir = td.path().join("trash");
    let inner = fake_trash(&trash_dir);
    // trasher huỷ việc ngay sau khi chuyển tệp đầu tiên vào Thùng rác
    let st2 = st.clone();
    let trasher = move |p: &Path| {
        let r = inner(p);
        let l = st2.tasks.list();
        assert_eq!(l.tasks.len(), 1);
        assert_eq!(l.tasks[0].state, TaskState::Running);
        assert!(l.tasks[0].cancel_confirm_key.is_some(), "huỷ một phần phải có xác nhận");
        assert!(st2.tasks.cancel(&l.tasks[0].id));
        r
    };
    let r = dup_resolve::resolve_apply(
        &st,
        &ResolveRequestDto { items: vec![item_of(it, "v3", &["v1", "v2"], it.member_paths.clone())], action: ResolveActionDto::Trash, explicit_trash_paths: vec![], mode: ResolveModeDto::Chosen, join_batch: None },
        &trasher,
        1000,
    )
    .unwrap();
    assert!(r.failed.is_empty(), "{:?}", r.failed);
    assert_eq!(r.done.len(), 1, "chỉ bản thua đầu tiên được làm");
    let (done_path, untouched) = {
        let d = nz(&r.done[0].loser_path);
        if d.contains("/v1/") { (it.member_paths.iter().find(|m| nz(m).contains("/v1/")).unwrap().clone(), it.member_paths.iter().find(|m| nz(m).contains("/v2/")).unwrap().clone()) } else { (it.member_paths.iter().find(|m| nz(m).contains("/v2/")).unwrap().clone(), it.member_paths.iter().find(|m| nz(m).contains("/v1/")).unwrap().clone()) }
    };
    assert!(!Path::new(&done_path).exists(), "bản đã làm nằm trong Thùng rác");
    assert!(Path::new(&untouched).is_file(), "bản chưa làm giữ nguyên tệp");
    assert!(st.tasks.list().tasks.is_empty(), "việc phải biến mất khỏi khay");
    let outcomes: Vec<TaskOutcome> = evs.lock().unwrap().iter().filter_map(|e| if let TaskEvent::Removed { outcome, .. } = e { Some(*outcome) } else { None }).collect();
    assert_eq!(outcomes, vec![TaskOutcome::Cancelled]);
    // phần đã làm vẫn hoàn tác được
    let live = dup_resolve::resolve_list(&st, false).unwrap();
    assert_eq!(live.len(), 1);
    assert!(live[0].can_undo);
    let u = dup_resolve::resolve_undo(&st, &[live[0].id], 2000).unwrap();
    assert!(u.failed.is_empty(), "{:?}", u.failed);
    assert!(Path::new(&done_path).is_file(), "hoàn tác đưa tệp về");
}

/// Lỗi giữa chừng (thoát sớm bằng `?`) không để việc kẹt trong khay.
#[test]
fn a_resolve_that_fails_early_leaves_no_task_behind() {
    use app_lib::dto::tasks::{TaskEvent, TaskOutcome};
    let _g = serial();
    let td = tempfile::tempdir().unwrap();
    let base = std::fs::read(fixture("playfair_display.ttf")).unwrap();
    let st = state_with(td.path(), &[("v1/playfair.ttf", patch_revision(&base, 1.1)), ("v2/playfair.ttf", patch_revision(&base, 1.2))]);
    let evs: Arc<std::sync::Mutex<Vec<TaskEvent>>> = Arc::new(std::sync::Mutex::new(Vec::new()));
    let e2 = evs.clone();
    st.tasks.events.subscribe(Box::new(move |e| e2.lock().unwrap().push(e)));
    let r = ResolveRequestDto { items: vec![], action: ResolveActionDto::Hide, explicit_trash_paths: vec![], mode: ResolveModeDto::Chosen, join_batch: Some("dup-1-999999".into()) };
    assert!(dup_resolve::resolve_apply(&st, &r, &no_trash, 5).is_err());
    assert!(st.tasks.list().tasks.is_empty());
    let o: Vec<TaskOutcome> = evs.lock().unwrap().iter().filter_map(|e| if let TaskEvent::Removed { outcome, .. } = e { Some(*outcome) } else { None }).collect();
    assert!(o.is_empty() || o == vec![TaskOutcome::Failed], "{o:?}");
}

/// Tiến độ resolveDuplicates tính theo bản thua DUY NHẤT và đi tới total: bản thứ hai thấy done=1/total=2 (đường dẫn trùng không đếm hai lần).
#[test]
fn resolve_progress_counts_unique_losers_and_reaches_the_total() {
    let _g = serial();
    let td = tempfile::tempdir().unwrap();
    let base = std::fs::read(fixture("playfair_display.ttf")).unwrap();
    let st = state_with(td.path(), &[("v1/playfair.ttf", patch_revision(&base, 1.1)), ("v2/playfair.ttf", patch_revision(&base, 1.2)), ("v3/playfair.ttf", patch_revision(&base, 1.3))]);
    let plan = dup_resolve::resolve_preview(&st, &ResolveScopeDto::All, &all()).unwrap();
    let it = &plan.items[0];
    let trash_dir = td.path().join("trash");
    let inner = fake_trash(&trash_dir);
    let seen = std::sync::Mutex::new(Vec::new());
    let st2 = st.clone();
    let trasher = |p: &Path| {
        let l = st2.tasks.list();
        let t = l.tasks.iter().find(|t| t.title_key == "task.resolveDuplicates").unwrap();
        seen.lock().unwrap().push((t.done, t.total));
        inner(p)
    };
    let r = dup_resolve::resolve_apply(
        &st,
        &ResolveRequestDto { items: vec![item_of(it, "v3", &["v1", "v2", "v2"], it.member_paths.clone())], action: ResolveActionDto::Trash, explicit_trash_paths: vec![], mode: ResolveModeDto::Chosen, join_batch: None },
        &trasher,
        1000,
    )
    .unwrap();
    assert!(r.failed.is_empty(), "{:?}", r.failed);
    assert_eq!(r.done.len(), 2);
    assert_eq!(*seen.lock().unwrap(), vec![(0, Some(2)), (1, Some(2))], "total đếm duy nhất; done tăng sau mỗi đơn vị");
}

/// Lỗi sau commit (đọc lại dòng sổ) KHÔNG làm mất kết quả: trả Ok kèm batch_id, lỗi nằm trong `failed`, phần đã commit vẫn hoàn tác được.
#[test]
fn a_failure_after_the_commit_keeps_the_batch_id_reports_the_error_and_the_work_stays_undoable() {
    use std::sync::atomic::Ordering;
    let _g = serial();
    let td = tempfile::tempdir().unwrap();
    let base = std::fs::read(fixture("playfair_display.ttf")).unwrap();
    let st = state_with(td.path(), &[("v1/playfair.ttf", patch_revision(&base, 1.1)), ("v2/playfair.ttf", patch_revision(&base, 1.2)), ("v3/playfair.ttf", patch_revision(&base, 1.3))]);
    let plan = dup_resolve::resolve_preview(&st, &ResolveScopeDto::All, &all()).unwrap();
    let it = &plan.items[0];
    let trash_dir = td.path().join("trash");
    st.faults.resolution_readback.store(true, Ordering::SeqCst);
    let r = dup_resolve::resolve_apply(
        &st,
        &ResolveRequestDto { items: vec![item_of(it, "v3", &["v1", "v2"], it.member_paths.clone())], action: ResolveActionDto::Trash, explicit_trash_paths: vec![], mode: ResolveModeDto::Chosen, join_batch: None },
        &fake_trash(&trash_dir),
        1000,
    )
    .expect("lỗi sau commit không được trả Err");
    st.faults.resolution_readback.store(false, Ordering::SeqCst);
    assert!(r.batch_id.starts_with("dup-"), "vẫn có batch_id: {}", r.batch_id);
    assert!(r.done.is_empty(), "không đọc lại được nên không có dòng trong done");
    assert_eq!(r.failed.iter().filter(|f| f.code == "db_error").count(), 2, "{:?}", r.failed);
    // việc đã commit thật: tệp nằm trong Thùng rác, sổ có 2 dòng hoàn tác được
    let live = dup_resolve::resolve_list(&st, false).unwrap();
    assert_eq!(live.len(), 2);
    assert!(live.iter().all(|x| x.can_undo && x.batch_id == r.batch_id));
    let ids: Vec<i64> = live.iter().map(|x| x.id).collect();
    let u = dup_resolve::resolve_undo(&st, &ids, 2000).unwrap();
    assert!(u.failed.is_empty(), "{:?}", u.failed);
    assert!(st.tasks.list().tasks.is_empty(), "việc phải gỡ khỏi khay");
}

/// Hồi quy QA native (duplicates-resolve-hide / duplicates-undo): bản chép nền vào Library KHÔNG được làm đổi nhóm trùng (nó là "đã đồng
/// bộ"). Trước đây mỗi bản chép xong lại thêm thành viên/nhóm mới nên tổng nhóm nhảy giữa lúc thao tác.
#[test]
fn library_copies_never_change_the_duplicate_groups_and_resolving_leaves_them_alone() {
    let _g = serial();
    let td = tempfile::tempdir().unwrap();
    let roboto = std::fs::read(fixture("roboto.ttf")).unwrap();
    let playfair = std::fs::read(fixture("playfair_display.ttf")).unwrap();
    let st = state_with(td.path(), &[("a/roboto.ttf", roboto.clone()), ("b/Roboto (1).ttf", roboto), ("playfair.ttf", playfair)]);
    let hashes: Vec<[u8; 32]> = st
        .with_store(|s| {
            let mut q = s.conn().prepare("SELECT hash FROM files").unwrap();
            Ok(q.query_map([], |r| r.get::<_, Vec<u8>>(0)).unwrap().flatten().filter_map(|h| <[u8; 32]>::try_from(h).ok()).collect())
        })
        .unwrap();
    assert_eq!(hashes.len(), 2);
    let sum0 = duplicates::duplicate_summary(&st, &all()).unwrap().total;
    assert_eq!(sum0, 1, "một nhóm: hai bản roboto; playfair chỉ có một bản");
    let groups0 = duplicates::duplicate_groups(&st, &all()).unwrap();
    // chép CẢ HAI font vào Library (như ghim khi yêu thích/kích hoạt)
    app_lib::services::library_copy::queue(&st, &hashes, true).unwrap();
    let t = std::time::Instant::now();
    while hashes.iter().any(|h| app_lib::services::library_home::library_location(&st, h).is_none()) || !st.tasks.list().tasks.is_empty() {
        assert!(t.elapsed() < Duration::from_secs(20), "chờ bản Library");
        std::thread::sleep(Duration::from_millis(25));
    }
    duplicates::invalidate_cache();
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));
    assert_eq!(duplicates::duplicate_summary(&st, &all()).unwrap().total, sum0, "bản Library không sinh nhóm trùng mới");
    let groups1 = duplicates::duplicate_groups(&st, &all()).unwrap();
    assert_eq!(groups1.len(), groups0.len());
    assert_eq!(groups1[0].faces.len(), 2, "nhóm vẫn chỉ gồm hai bản gốc, không có thành viên Library: {:?}", groups1[0].faces.iter().map(|f| f.path.clone()).collect::<Vec<_>>());

    let plan = dup_resolve::resolve_preview(&st, &ResolveScopeDto::AllSafe, &all()).unwrap();
    assert_eq!(plan.items.len(), 1);
    let r = dup_resolve::resolve_apply(&st, &req(&plan, ResolveActionDto::Hide), &no_trash, 1000).unwrap();
    assert!(r.failed.is_empty(), "{:?}", r.failed);
    assert_eq!(duplicates::duplicate_summary(&st, &all()).unwrap().total, sum0 - 1, "nhóm biến mất sau khi ẩn");
    for h in &hashes {
        assert!(app_lib::services::library_home::library_location(&st, h).is_some_and(|p| p.is_file()), "bản Library còn nguyên");
    }
    let u = dup_resolve::resolve_undo(&st, &r.done.iter().map(|d| d.id).collect::<Vec<_>>(), 2000).unwrap();
    assert!(u.failed.is_empty(), "{:?}", u.failed);
    assert_eq!(duplicates::duplicate_summary(&st, &all()).unwrap().total, sum0, "hoàn tác: nhóm trở lại");
}

/// Bản cũ CHỈ còn trong Library (file gốc đã mất): nhóm phiên bản (Library ↔ thư mục) không tự động ẩn gì; bản Library không bao giờ là bản thua.
#[test]
fn a_version_that_only_survives_in_the_library_needs_review_and_is_never_listed_as_a_loser() {
    let _g = serial();
    let td = tempfile::tempdir().unwrap();
    let base = std::fs::read(fixture("playfair_display.ttf")).unwrap();
    let st = state_with(td.path(), &[("v1/playfair.ttf", patch_revision(&base, 1.1)), ("v2/playfair.ttf", patch_revision(&base, 1.3))]);
    let old: Vec<u8> = st.with_store(|s| Ok(s.conn().query_row("SELECT f.hash FROM files f JOIN file_locations l ON l.file_id=f.file_id WHERE l.path LIKE '%/v1/%'", [], |r| r.get(0)).unwrap())).unwrap();
    let old: [u8; 32] = old.try_into().unwrap();
    app_lib::services::library_copy::queue(&st, &[old], true).unwrap();
    let t = std::time::Instant::now();
    while app_lib::services::library_home::library_location(&st, &old).is_none() || !st.tasks.list().tasks.is_empty() {
        assert!(t.elapsed() < Duration::from_secs(20), "chờ bản Library");
        std::thread::sleep(Duration::from_millis(25));
    }
    // file gốc của bản cũ biến mất khỏi thư mục theo dõi; chỉ còn bản trong Library
    let v1 = td.path().join("Fonts/v1/playfair.ttf");
    std::fs::remove_file(&v1).unwrap();
    st.with_store(|s| Ok(s.forget_locations(std::slice::from_ref(&v1))?)).unwrap(); // vị trí gốc đã bị gỡ khỏi chỉ mục (như sau khi hết thời hạn giữ file mất)
    duplicates::invalidate_cache();
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));

    let all_plan = dup_resolve::resolve_preview(&st, &ResolveScopeDto::All, &all()).unwrap();
    let safe = dup_resolve::resolve_preview(&st, &ResolveScopeDto::AllSafe, &all()).unwrap();
    assert_eq!(all_plan.items.len(), 1, "nhóm phiên bản (cũ ở Library, mới ở thư mục)");
    for it in all_plan.items.iter().chain(safe.items.iter()) {
        assert!(it.losers.iter().all(|l| l.in_library != Some(true)), "Library không bao giờ là bản thua: {it:?}");
    }
    let it = &all_plan.items[0];
    // hai phiên bản cùng chuỗi version → hoà: không tự động an toàn; bản Library thắng nhờ thứ tự nguồn và không bao giờ là bản thua
    assert!(!it.auto_safe, "{it:?}");
    assert_eq!(it.keeper.in_library, Some(true), "{it:?}");
    assert!(safe.items.is_empty(), "không nằm trong 'giải quyết tất cả an toàn'");
}
