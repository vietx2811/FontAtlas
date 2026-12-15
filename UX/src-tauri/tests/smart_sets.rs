//! Smart Set: tính luật, đồng bộ thành viên, kích hoạt.
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use app_lib::dto::library::{FaceKeyDto, FaceQueryDto};
use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, library, smart_sets, sources};
use app_lib::state::{AppDirs, AppState};
use fontatlas_store::{RuleGroup, parse_rules};
use serde_json::{Value, json};

const FONTS: [&str; 4] = ["roboto.ttf", "open_sans.ttf", "playfair_display.ttf", "libre_baskerville.ttf"];

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name)
}

fn setup(root: &Path, names: &[&str]) -> Arc<AppState> {
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = root.join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    for n in names {
        std::fs::copy(fixture(n), dir.join(n)).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    st
}

fn names(st: &Arc<AppState>, q: FaceQueryDto) -> BTreeSet<String> {
    let q = FaceQueryDto { limit: 500, ..q };
    library::query_faces(st, &q).unwrap().items.into_iter().map(|r| r.family).collect()
}

fn members(st: &Arc<AppState>, id: i64) -> BTreeSet<String> {
    names(st, FaceQueryDto { collection_id: Some(id), include_missing: true, ..Default::default() })
}

fn key_of(st: &Arc<AppState>, family: &str) -> FaceKeyDto {
    let q = FaceQueryDto { limit: 500, ..Default::default() };
    let r = library::query_faces(st, &q).unwrap().items.into_iter().find(|r| r.family == family).unwrap();
    FaceKeyDto { hash_hex: r.hash_hex, face_index: r.face_index }
}

fn group(matching: &str, rules: Vec<Value>) -> RuleGroup {
    parse_rules(&json!({ "v": 1, "match": matching, "rules": rules }).to_string()).unwrap()
}

fn cond(field: &str, op: &str, value: impl Into<Value>) -> Value {
    json!({ "field": field, "op": op, "value": value.into() })
}

fn smart(st: &Arc<AppState>, g: &RuleGroup) -> i64 {
    st.with_store(|s| Ok(s.create_smart_set("S", None, g)?)).unwrap()
}

fn matched(st: &Arc<AppState>, rules: Vec<Value>, matching: &str) -> BTreeSet<String> {
    members(st, smart(st, &group(matching, rules)))
}

fn set(v: &[&str]) -> BTreeSet<String> {
    v.iter().map(|s| s.to_string()).collect()
}

#[test]
fn each_facet_condition_matches_the_library_filter() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), &FONTS);
    let tag = library::create_tag(&st, "Chọn").unwrap().id;
    library::tag_faces(&st, tag, &[key_of(&st, "Roboto")]).unwrap();
    let all = FaceQueryDto::default;
    // fixture là font đã cắt bớt bảng name (không có hãng/designer): ghi thẳng cho Roboto
    st.with_store(|s| {
        for kind in ["foundry", "designer"] {
            s.conn()
                .execute(
                    "INSERT OR REPLACE INTO face_makers(face_id,kind,key,name,source) SELECT face_id, ?1, 'x', 'X', 'file' FROM faces WHERE family_name = 'Roboto'",
                    [kind],
                )
                .unwrap();
        }
        Ok(())
    })
    .unwrap();
    let (foundry, designer) = ("x".to_string(), "x".to_string());
    let cases: Vec<(Value, FaceQueryDto)> = vec![
        (cond("tag", "is", tag), FaceQueryDto { tag_ids: vec![tag], ..all() }),
        (cond("foundry", "is", foundry.clone()), FaceQueryDto { foundries: vec![foundry], ..all() }),
        (cond("designer", "is", designer.clone()), FaceQueryDto { designers: vec![designer], ..all() }),
        (cond("format", "is", "ttf"), FaceQueryDto { formats: vec!["ttf".into()], ..all() }),
        (cond("variable", "is", false), FaceQueryDto { variable: Some(false), ..all() }),
        (cond("italic", "is", false), FaceQueryDto { italic: Some(false), ..all() }),
        (cond("weight", "gte", 400), FaceQueryDto { weight_class: Some([400, 900]), ..all() }),
        (cond("license", "is", "ofl"), FaceQueryDto { license: vec!["ofl".into()], ..all() }),
        (cond("class", "is", "serif"), FaceQueryDto { classes: vec!["serif".into()], ..all() }),
    ];
    for (c, q) in cases {
        assert_eq!(matched(&st, vec![c.clone()], "all"), names(&st, q), "{c}");
    }
}

#[test]
fn all_any_negation_and_favorites() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), &FONTS);
    library::set_favorite(&st, &key_of(&st, "Roboto"), true).unwrap();
    let fav = cond("favorite", "is", true);
    let open = cond("family", "begins_with", "open");
    assert_eq!(matched(&st, vec![fav.clone(), open.clone()], "all"), set(&[]));
    assert_eq!(matched(&st, vec![fav, open.clone()], "any"), set(&["Open Sans", "Roboto"]));
    assert_eq!(
        matched(&st, vec![cond("favorite", "is", false), cond("family", "not_begins_with", "open")], "all"),
        set(&["Libre Baskerville", "Playfair Display"])
    );
    // nhóm con: (yêu thích HOẶC bắt đầu "open") VÀ không chứa "sans"
    let sub = json!({ "match": "any", "rules": [cond("favorite", "is", true), open] });
    assert_eq!(matched(&st, vec![sub, cond("family", "not_contains", "sans")], "all"), set(&["Roboto"]));
}

#[test]
fn text_conditions_fold_case_and_vietnamese() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), &["roboto.ttf"]);
    st.with_store(|s| Ok(s.conn().execute("UPDATE faces SET family_name = 'Đỗ Quyên'", []).unwrap())).unwrap();
    for (op, v) in [("contains", "do quyen"), ("begins_with", "ĐỖ"), ("ends_with", "Quyên")] {
        assert_eq!(matched(&st, vec![cond("family", op, v)], "all"), set(&["Đỗ Quyên"]), "{op} {v}");
    }
    assert_eq!(matched(&st, vec![cond("path", "ends_with", "ROBOTO.TTF")], "all"), set(&["Đỗ Quyên"]));
}

#[test]
fn members_follow_tag_changes_and_new_scans() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), &["roboto.ttf"]);
    let tag = library::create_tag(&st, "T").unwrap().id;
    let by_tag = smart(&st, &group("all", vec![cond("tag", "is", tag)]));
    let by_name = smart(&st, &group("all", vec![cond("family", "contains", "o")]));
    assert_eq!(members(&st, by_tag), set(&[]));
    let roboto = key_of(&st, "Roboto");
    library::tag_faces(&st, tag, std::slice::from_ref(&roboto)).unwrap();
    assert_eq!(members(&st, by_tag), set(&["Roboto"]));
    library::untag_faces(&st, tag, &[roboto]).unwrap();
    assert_eq!(members(&st, by_tag), set(&[]));
    std::fs::copy(fixture("open_sans.ttf"), d.path().join("Fonts/open_sans.ttf")).unwrap();
    sources::rescan_sources(&st, None).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert_eq!(members(&st, by_name), set(&["Open Sans", "Roboto"]));
    let count = library::list_collections(&st).unwrap().into_iter().find(|c| c.id == by_name).unwrap().item_count;
    assert_eq!(count, 2);
}

#[test]
fn missing_files_stay_members() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    let id = smart(&st, &group("all", vec![cond("family", "contains", "o")]));
    assert_eq!(members(&st, id).len(), 2);
    std::fs::rename(d.path().join("Fonts"), d.path().join("Ổ đã rút")).unwrap();
    std::fs::create_dir(d.path().join("Fonts")).unwrap();
    sources::rescan_sources(&st, None).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert_eq!(members(&st, id).len(), 2);
}

#[test]
fn empty_or_unsupported_only_rules_match_nothing() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), &["roboto.ttf"]);
    let un = cond("unsupported", "is", "RightFont: glyph count > 500");
    for matching in ["all", "any"] {
        assert_eq!(matched(&st, vec![], matching), set(&[]));
        assert_eq!(matched(&st, vec![un.clone()], matching), set(&[]));
    }
    // điều kiện không hỗ trợ bị bỏ khỏi phép tính, không làm rỗng phần còn lại
    assert_eq!(matched(&st, vec![un, cond("family", "contains", "rob")], "all"), set(&["Roboto"]));
}

#[test]
fn sync_is_a_noop_when_nothing_changed_and_converges_after_a_rule_edit() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    let id = smart(&st, &group("all", vec![cond("family", "contains", "rob")]));
    assert_eq!(smart_sets::sync(&st).unwrap(), vec![id]);
    let stamp = |st: &Arc<AppState>| st.with_store(|s| Ok(s.smart_sets()?[0].synced_stamp.clone())).unwrap();
    let before = stamp(&st);
    assert!(smart_sets::sync(&st).unwrap().is_empty());
    // quét lại không đổi gì: không tính lại
    sources::rescan_sources(&st, None).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert_eq!(stamp(&st), before);
    st.with_store(|s| Ok(s.set_smart_rules(id, &group("all", vec![cond("family", "contains", "open")]))?)).unwrap();
    assert_eq!(smart_sets::sync(&st).unwrap(), vec![id]);
    assert_eq!(members(&st, id), set(&["Open Sans"]));
}

#[test]
fn a_static_set_condition_follows_that_set() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    let plain = library::create_collection(&st, "P", None).unwrap().id;
    let id = smart(&st, &group("all", vec![cond("set", "is", plain)]));
    assert_eq!(members(&st, id), set(&[]));
    library::add_to_collection(&st, plain, &[key_of(&st, "Roboto")]).unwrap();
    assert_eq!(members(&st, id), set(&["Roboto"]));
}

#[test]
fn a_rule_from_a_newer_version_keeps_the_members() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), &["roboto.ttf"]);
    let id = smart(&st, &group("all", vec![cond("family", "contains", "rob")]));
    assert_eq!(members(&st, id), set(&["Roboto"]));
    st.with_store(|s| Ok(s.conn().execute(r#"UPDATE u.smart_rules SET rules = '{"v":9}'"#, []).unwrap())).unwrap();
    assert_eq!(members(&st, id), set(&["Roboto"]));
}

/// Đo trên 10 000 face giả (chèn SQL, đường dẫn không tồn tại). Chạy tay: `cargo test -p app --test smart_sets perf -- --ignored --nocapture`.
#[test]
#[ignore]
fn perf_10k_faces() {
    use std::time::Instant;
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), &["roboto.ttf"]);
    let insert = |from: u32| {
        st.with_store(|s| {
            let range = format!("WITH RECURSIVE n(i) AS (VALUES ({from}) UNION ALL SELECT i+1 FROM n WHERE i < {from} + 9999)");
            let t = Instant::now();
            s.conn()
                .execute_batch(&format!(
                    "BEGIN;
                     {range} INSERT INTO files(file_id,hash,size,container,num_faces,first_seen_at) SELECT i, randomblob(32), 1, 'sfnt', 1, 0 FROM n;
                     {range} INSERT INTO file_locations(file_id,source_id,path,size,mtime_ns,last_seen_at) SELECT i, 1, '/gia/' || i || '.ttf', 1, 0, 0 FROM n;
                     {range} INSERT INTO faces(face_id,file_id,face_index,family_name,outline_format,license_class,vi_status,family_key,search_text,weight_class)
                       SELECT i, i, 0, 'Ho ' || (i % 800), 'glyf', CASE i % 2 WHEN 0 THEN 'ofl' ELSE 'other' END, 'full', 'ho ' || (i % 800), 'ho', 100 * (1 + i % 9) FROM n;
                     COMMIT;"
                ))
                .unwrap();
            Ok(t.elapsed())
        })
        .unwrap()
    };
    let with_triggers = insert(1000);
    let g = group(
        "all",
        vec![cond("license", "is", "ofl"), cond("weight", "gte", 400), cond("variable", "is", false), cond("italic", "is", false), cond("family", "contains", "ho 1")],
    );
    let id = smart(&st, &g);
    let t = Instant::now();
    assert_eq!(smart_sets::sync(&st).unwrap(), vec![id]);
    let first = t.elapsed();
    let t = Instant::now();
    assert!(smart_sets::sync(&st).unwrap().is_empty());
    let noop = t.elapsed();
    st.with_store(|s| {
        let drops: Vec<String> = s
            .conn()
            .prepare("SELECT 'DROP TRIGGER ' || name || ';' FROM sqlite_master WHERE type='trigger' AND name LIKE 'smart_%'")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        s.conn().execute_batch(&drops.concat()).unwrap();
        Ok(())
    })
    .unwrap();
    let without = insert(100_000);
    println!("sync lần đầu {first:?}, không đổi {noop:?}, chèn 10k: có trigger {with_triggers:?}, không {without:?}");
}

// ---------- Task 7: kích hoạt ----------

use app_lib::services::activation;
use fontatlas_activate::{ActivationService, FakeEngine};

fn setup_live(root: &Path, names: &[&str]) -> Arc<AppState> {
    let st = AppState::new(AppDirs::under(&root.join("data")), Box::new(ActivationService::new(FakeEngine::new())));
    boot::run_boot(&st);
    let dir = root.join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    for n in names {
        std::fs::copy(fixture(n), dir.join(n)).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    st
}

fn active(st: &Arc<AppState>) -> BTreeSet<String> {
    let q = FaceQueryDto { limit: 500, ..Default::default() };
    let rows = library::query_faces(st, &q).unwrap().items;
    let on: BTreeSet<String> = activation::state_list(st).unwrap().into_iter().filter(|s| !s.reasons.is_empty()).map(|s| s.hash_hex).collect();
    rows.into_iter().filter(|r| on.contains(&r.hash_hex)).map(|r| r.family).collect()
}

fn dto(st: &Arc<AppState>, id: i64) -> app_lib::dto::library::CollectionDto {
    library::list_collections(st).unwrap().into_iter().find(|c| c.id == id).unwrap()
}

/// Bộ Smart Set theo tag, Roboto đã gắn tag và đã bật.
fn tagged_and_on(root: &Path) -> (Arc<AppState>, i64, i64) {
    let st = setup_live(root, &["roboto.ttf", "open_sans.ttf"]);
    let tag = library::create_tag(&st, "T").unwrap().id;
    library::tag_faces(&st, tag, &[key_of(&st, "Roboto")]).unwrap();
    let id = smart(&st, &group("all", vec![cond("tag", "is", tag)]));
    assert_eq!(dto(&st, id).new_matches, 0, "set chưa bật không mời 'bật thêm'");
    activation::activate_collection(&st, id, None, false, &mut |_| {}).unwrap();
    assert_eq!(active(&st), set(&["Roboto"]));
    (st, id, tag)
}

#[test]
fn activating_a_smart_set_takes_a_snapshot() {
    let d = tempfile::tempdir().unwrap();
    let (st, id, tag) = tagged_and_on(d.path());
    // font rời khỏi set: VẪN bật (không được tự tắt vì lý do collection), kể cả sau reconcile
    library::untag_faces(&st, tag, &[key_of(&st, "Roboto")]).unwrap();
    assert_eq!(members(&st, id), set(&[]));
    activation::reconcile_now(&st, true);
    assert_eq!(active(&st), set(&["Roboto"]));
    // font mới khớp KHÔNG tự bật, chỉ được đếm
    library::tag_faces(&st, tag, &[key_of(&st, "Open Sans")]).unwrap();
    assert_eq!(dto(&st, id).new_matches, 1);
    activation::reconcile_now(&st, true);
    assert_eq!(active(&st), set(&["Roboto"]));
    activation::activate_collection(&st, id, None, false, &mut |_| {}).unwrap();
    assert_eq!(active(&st), set(&["Open Sans", "Roboto"]));
    assert_eq!(dto(&st, id).new_matches, 0);
}

#[test]
fn deactivating_releases_every_face_it_turned_on_even_after_it_left_the_set() {
    let d = tempfile::tempdir().unwrap();
    let (st, id, tag) = tagged_and_on(d.path());
    library::untag_faces(&st, tag, &[key_of(&st, "Roboto")]).unwrap();
    assert_eq!(members(&st, id), set(&[]));
    activation::deactivate_collection(&st, id, &mut |_| {}).unwrap();
    assert_eq!(active(&st), set(&[]));
}

#[test]
fn deleting_a_smart_set_releases_its_fonts() {
    let d = tempfile::tempdir().unwrap();
    let (st, id, tag) = tagged_and_on(d.path());
    library::untag_faces(&st, tag, &[key_of(&st, "Roboto")]).unwrap();
    assert_eq!(members(&st, id), set(&[]));
    library::delete_collection(&st, id).unwrap();
    assert_eq!(active(&st), set(&[]));
}

#[test]
fn preview_counts_without_creating_a_set() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    let n = smart_sets::preview(&st, &group("all", vec![cond("family", "contains", "rob")])).unwrap();
    assert_eq!((n.faces, n.families), (1, 1));
    assert!(library::list_collections(&st).unwrap().is_empty());
}

fn stored_items(st: &Arc<AppState>, id: i64) -> i64 {
    st.with_store(|s| Ok(s.conn().query_row("SELECT count(*) FROM u.collection_items WHERE collection_id = ?1", [id], |r| r.get(0)).unwrap())).unwrap()
}

#[test]
fn a_resolved_duplicate_stays_out_of_text_rules() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    st.with_store(|s| {
        s.conn()
            .execute(
                "INSERT INTO u.dup_resolutions(batch_id,kind,group_key,keeper_hash,keeper_face,keeper_path,loser_hash,loser_face,loser_path,action,reason,created_at)
                 SELECT 'b','versions','g', zeroblob(32), 0, '/keep.ttf', fi.hash, f.face_index, l.path, 'hide', 'x', 1
                 FROM faces f JOIN files fi ON fi.file_id = f.file_id JOIN file_locations l ON l.file_id = f.file_id WHERE f.family_name = 'Roboto'",
                [],
            )
            .unwrap();
        Ok(())
    })
    .unwrap();
    let id = smart(&st, &group("all", vec![cond("family", "contains", "o")]));
    assert_eq!(members(&st, id), set(&["Open Sans"]));
    assert_eq!(stored_items(&st, id), 1, "bản thua không được ghi vào set (bật set sẽ bật nó)");
}

#[test]
fn turning_on_or_opening_a_normal_set_leaves_smart_sets_alone() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    let id = smart(&st, &group("all", vec![cond("family", "contains", "roboto")]));
    let plain = library::create_collection(&st, "Thường", None).unwrap().id;
    library::add_to_collection(&st, plain, &[key_of(&st, "Open Sans")]).unwrap();
    assert_eq!(members(&st, plain), set(&["Open Sans"]));
    let _ = app_lib::services::activation::activate_collection(&st, plain, None, false, &mut |_| {});
    assert_eq!(stored_items(&st, id), 0, "không tính lại Smart Set khác (lỗi của nó sẽ chặn Set thường)");
}

#[test]
fn a_maker_rule_accepts_the_display_name() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    st.with_store(|s| {
        s.conn()
            .execute("INSERT OR REPLACE INTO face_makers(face_id,kind,key,name,source) SELECT face_id,'designer','do van','Đỗ Văn','file' FROM faces WHERE family_name = 'Roboto'", [])
            .unwrap();
        Ok(())
    })
    .unwrap();
    assert_eq!(matched(&st, vec![cond("designer", "is", "Đỗ Văn")], "all"), set(&["Roboto"]));
}

// ---- sửa trước 1.0: nhóm lồng chỉ có điều kiện chưa hiểu, Undo xoá Set được tham chiếu, "Bật thêm" sau khi có font bị bỏ qua, weight/width ngoài dải ----

#[test]
fn a_nested_group_of_only_unsupported_conditions_is_ignored_not_empty() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    let nested = json!({ "match": "any", "rules": [cond("unsupported", "is", "RightFont: glyph count > 500")] });
    // All: nhóm lồng không tính được thì bị bỏ qua, phần còn lại vẫn quyết định
    assert_eq!(matched(&st, vec![cond("family", "contains", "rob"), nested.clone()], "all"), set(&["Roboto"]));
    // Any: cũng không thêm gì
    assert_eq!(matched(&st, vec![cond("family", "contains", "rob"), nested.clone()], "any"), set(&["Roboto"]));
    // chỉ có nhóm đó: vẫn rỗng, không bao giờ là cả thư viện
    assert_eq!(matched(&st, vec![nested], "all"), set(&[]));
}

#[test]
fn undoing_the_delete_of_a_set_a_rule_points_at_brings_the_smart_members_back() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    let plain = library::create_collection(&st, "P", None).unwrap().id;
    library::add_to_collection(&st, plain, &[key_of(&st, "Roboto")]).unwrap();
    let is = smart(&st, &group("all", vec![cond("set", "is", plain)]));
    let is_not = smart(&st, &group("all", vec![cond("set", "is_not", plain)]));
    assert_eq!((members(&st, is), members(&st, is_not)), (set(&["Roboto"]), set(&["Open Sans"])));
    let token = library::delete_font_list(&st, plain).unwrap().token;
    // Set không còn: không ai khớp "là P"; "không là P" là mọi font
    let _ = library::list_collections(&st).unwrap();
    assert_eq!(members(&st, is), set(&[]));
    library::restore_font_list(&st, &token).unwrap();
    assert_eq!((members(&st, is), members(&st, is_not)), (set(&["Roboto"]), set(&["Open Sans"])));
}

#[test]
fn weight_and_width_outside_the_scale_are_rejected_not_clamped() {
    for (field, op, v, ok) in [("weight", "is", 950, false), ("weight", "gte", 1000, false), ("weight", "is", 900, true), ("weight", "is", 0, false), ("width", "is", 10, false), ("width", "lte", 9, true), ("style_count", "gte", 1000, true)] {
        let r = parse_rules(&json!({ "v": 1, "match": "all", "rules": [cond(field, op, v)] }).to_string());
        assert_eq!(r.is_ok(), ok, "{field} {op} {v}");
    }
}

#[test]
fn undoing_the_delete_of_a_smart_set_that_points_at_a_set_restores_it_and_its_members() {
    let d = tempfile::tempdir().unwrap();
    let st = setup(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    let plain = library::create_collection(&st, "P", None).unwrap().id;
    library::add_to_collection(&st, plain, &[key_of(&st, "Roboto")]).unwrap();
    let is = smart(&st, &group("all", vec![cond("set", "is", plain)]));
    assert_eq!(members(&st, is), set(&["Roboto"]));
    let t_smart = library::delete_font_list(&st, is).unwrap().token;
    let t_plain = library::delete_font_list(&st, plain).unwrap().token;
    // hoàn tác theo thứ tự ngược và thứ tự xuôi đều phải ra cùng kết quả
    library::restore_font_list(&st, &t_smart).unwrap();
    assert_eq!(members(&st, is), set(&[]), "P chưa về: không ai khớp");
    library::restore_font_list(&st, &t_plain).unwrap();
    assert_eq!(members(&st, is), set(&["Roboto"]));
}

#[test]
fn fonts_the_activation_could_not_turn_on_do_not_keep_inviting_turn_on_more() {
    let d = tempfile::tempdir().unwrap();
    let st = setup_live(d.path(), &["roboto.ttf", "open_sans.ttf"]);
    let tag = library::create_tag(&st, "T").unwrap().id;
    library::tag_faces(&st, tag, &[key_of(&st, "Roboto"), key_of(&st, "Open Sans")]).unwrap();
    let id = smart(&st, &group("all", vec![cond("tag", "is", tag)]));
    // file đổi nội dung sau khi quét: bật sẽ báo lỗi cho font này (không thể bật được)
    let path = d.path().join("Fonts/open_sans.ttf");
    let mut bytes = std::fs::read(&path).unwrap();
    bytes.push(0);
    std::fs::write(&path, bytes).unwrap();
    let r = activation::activate_collection(&st, id, None, false, &mut |_| {}).unwrap();
    assert_eq!(r.failed, 1, "Open Sans không bật được");
    assert_eq!(active(&st), set(&["Roboto"]));
    assert_eq!(dto(&st, id).new_matches, 0, "font đã thử mà không bật được thì không mời 'bật thêm'");
    // bật lại làm mới danh sách bỏ qua: font hết lỗi thì lại được mời
    std::fs::write(&path, std::fs::read(fixture("open_sans.ttf")).unwrap()).unwrap();
    assert_eq!(dto(&st, id).new_matches, 0, "chưa bấm bật lại thì chưa mời");
    let r = activation::activate_collection(&st, id, None, false, &mut |_| {}).unwrap();
    assert_eq!(r.failed, 0);
    assert_eq!(active(&st), set(&["Roboto", "Open Sans"]));
}
