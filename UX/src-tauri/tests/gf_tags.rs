//! Tag Google Fonts trên app: khớp 3 mức (đúng file / trùng họ + PostScript / chỉ trùng tên thì không gắn), facet, lọc.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use app_lib::dto::family_cards::{FamilyQueryDto, FamilySourceDto};
use app_lib::dto::gf::GfSearchDto;
use app_lib::dto::library::{FaceKeyDto, FaceQueryDto};
use app_lib::services::activation::NoActivation;
use app_lib::services::{analysis, boot, family_cards, gf, gf_tags, library, sources};
use app_lib::state::{AppDirs, AppState};
use fontatlas_gfonts::catalog::{Catalog, Family, FileEntry, Style};
use sha2::{Digest, Sha256};

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name)
}

fn family(name: &str, ps: &str, sha256: String, size: u64) -> Family {
    let file = format!("ofl/{}/f.ttf", name.replace(' ', ""));
    Family {
        family: name.into(),
        dir: format!("ofl/{}", name.replace(' ', "")),
        category: "SANS_SERIF".into(),
        designers: vec![],
        license: "OFL".into(),
        date_added: None,
        axes: vec![],
        subsets: vec!["latin".into()],
        vietnamese: false,
        styles: vec![Style { style: "normal".into(), weight: 400, post_script_name: ps.into(), full_name: name.into(), file: file.clone() }],
        files: vec![FileEntry { path: file, sha256, size, version: None, blob_id: None }],
        license_file: None,
    }
}

const CSV: &str = "Roboto,,/Sans/Geometric,90\nRoboto,,/Expressive/Calm,60\nRoboto,,/Quality/Drawing,99\n\
Open Sans,,/Sans/Humanist,80\nPlayfair Display,,/Serif/Didone,95\nAlpha Only Online,,/Theme/Brush,70\n";

struct Lib {
    _d: tempfile::TempDir,
    st: Arc<AppState>,
    /// (tên họ, khoá face)
    faces: Vec<(String, FaceKeyDto)>,
}

fn lib() -> Lib {
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = d.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    for n in ["roboto.ttf", "open_sans.ttf", "playfair_display.ttf"] {
        std::fs::copy(fixture(n), dir.join(n)).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    let rows = library::query_faces(&st, &FaceQueryDto { limit: 100, ..Default::default() }).unwrap().items;
    let faces: Vec<_> = rows.iter().map(|r| (r.family.clone(), FaceKeyDto { hash_hex: r.hash_hex.clone(), face_index: r.face_index })).collect();
    // Hàng đợi quét rỗng chưa có nghĩa chỉ mục trong bộ nhớ đã nạp đủ face (đôi khi trễ khi máy tải nặng).
    let deadline = std::time::Instant::now() + Duration::from_secs(60);
    let lang = app_lib::dto::analysis::LangDto::En;
    while faces.len() < 3 || faces.iter().any(|(_, k)| app_lib::services::analysis::get_face(&st, k, lang).is_err()) {
        assert!(std::time::Instant::now() < deadline, "chỉ mục chưa nạp đủ face: {faces:?}");
        std::thread::sleep(Duration::from_millis(20));
    }
    let ps = |file: &str| fontatlas_core::analyze_path(&fixture(file)).unwrap().faces[0].metadata.postscript_name.clone().unwrap();
    let bytes = std::fs::read(fixture("roboto.ttf")).unwrap();
    let sha: String = Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
    let mut families = vec![
        family("Alpha Only Online", "Alpha-Regular", "1".repeat(64), 10),
        family("Open Sans", &ps("open_sans.ttf"), "2".repeat(64), 10),
        family("Playfair Display", "PlayfairDisplay-KhacHan", "3".repeat(64), 10),
        family("Roboto", "Roboto-KhacPostScript", sha, bytes.len() as u64),
    ];
    families[1].designers = vec!["Not Applied".into()]; // Open Sans: chỉ trùng tên, không phải đúng file
    families[3].designers = vec!["Gf Person A".into(), "Gf Person B".into()]; // Roboto: đúng file
    gf::set_catalog_for_test(&st, Catalog { schema_version: 1, repo_commit: "0".repeat(40), families });
    Lib { _d: d, st, faces }
}

impl Lib {
    fn key(&self, family: &str) -> &FaceKeyDto {
        &self.faces.iter().find(|f| f.0 == family).unwrap().1
    }
    fn write_tags(&self) {
        let dir = self.st.dirs.cache.join("gf");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(fontatlas_gfonts::tags::FILE), CSV).unwrap();
        gf::forget_tags_for_test(&self.st);
    }
    fn facets(&self, tags: &[&str]) -> Vec<(String, u32)> {
        gf_tags::facets(&self.st, &query(tags)).unwrap().into_iter().map(|f| (f.path, f.count)).collect()
    }
    fn families(&self, tags: &[&str]) -> Vec<String> {
        library::query_faces(&self.st, &query(tags)).unwrap().items.into_iter().map(|r| r.family).collect()
    }
}

fn query(tags: &[&str]) -> FaceQueryDto {
    FaceQueryDto { gf_tags: tags.iter().map(|s| s.to_string()).collect(), limit: 100, ..Default::default() }
}

fn owned(list: &[(&str, u32)]) -> Vec<(String, u32)> {
    list.iter().map(|(p, n)| (p.to_string(), *n)).collect()
}

#[test]
fn without_the_tag_file_nothing_is_tagged_and_nothing_fails() {
    let l = lib();
    assert!(gf_tags::face_tags(&l.st, l.key("Roboto")).unwrap().is_none());
    assert!(l.facets(&[]).is_empty());
    assert!(gf_tags::family_tags(&l.st, "Roboto").is_empty());
}

#[test]
fn a_face_is_tagged_by_identical_file_or_family_and_postscript_name_but_not_by_name_alone() {
    let l = lib();
    l.write_tags();
    let got = |f: &str| gf_tags::face_tags(&l.st, l.key(f)).unwrap().map(|t| (t.exact, t.tags.into_iter().map(|x| (x.path, x.score)).collect::<Vec<_>>()));
    assert_eq!(got("Roboto"), Some((true, vec![("/Sans/Geometric".into(), 90), ("/Expressive/Calm".into(), 60)])));
    assert_eq!(got("Open Sans"), Some((false, vec![("/Sans/Humanist".into(), 80)])));
    assert_eq!(got("Playfair Display"), None);
}

#[test]
fn facets_count_faces_and_each_group_ignores_its_own_choice() {
    let l = lib();
    l.write_tags();
    assert_eq!(l.facets(&[]), owned(&[("/Expressive/Calm", 1), ("/Sans/Geometric", 1), ("/Sans/Humanist", 1)]));
    assert_eq!(l.facets(&["/Sans/Humanist"]), owned(&[("/Sans/Geometric", 1), ("/Sans/Humanist", 1)]), "nhóm Sans bỏ lựa chọn của chính nó; Calm không đi cùng Humanist");
    assert_eq!(l.families(&["/Sans/Humanist"]), ["Open Sans"]);
    assert_eq!(l.families(&["/Sans/Humanist", "/Sans/Geometric"]).len(), 2);
}

#[test]
fn untagged_count_is_the_local_faces_without_any_tag_within_the_other_filters() {
    let l = lib();
    let count = |q: &FaceQueryDto| gf_tags::untagged_count(&l.st, q).unwrap();
    assert_eq!(count(&query(&[])), 3, "chưa có file tag: mọi face đều chưa có tag");
    l.write_tags();
    // Playfair Display chỉ trùng tên họ → không gắn tag; Roboto và Open Sans có tag
    assert_eq!(count(&query(&[])), 1);
    assert_eq!(count(&query(&["/Sans/Humanist"])), 1, "lựa chọn tag đang bật bị bỏ qua khi đếm");
    let by_name = |t: &str| FaceQueryDto { text: Some(t.into()), ..query(&["/Sans/Humanist"]) };
    assert_eq!(count(&by_name("playfair")), 1);
    assert_eq!(count(&by_name("roboto")), 0, "các bộ lọc khác vẫn áp dụng");
}

#[test]
fn online_families_carry_tags_and_can_be_filtered_and_counted() {
    let l = lib();
    l.write_tags();
    let tags: Vec<_> = gf_tags::family_tags(&l.st, "Alpha Only Online").into_iter().map(|t| (t.path, t.score)).collect();
    assert_eq!(tags, [("/Theme/Brush".to_string(), 70)]);
    let page = gf::catalog_search(&l.st, &GfSearchDto { tags: vec!["/Theme/Brush".into()], ..Default::default() }).unwrap();
    assert_eq!((page.total, page.items[0].family.as_str()), (1, "Alpha Only Online"));
    assert_eq!(gf::catalog_status(&l.st).tagged_families, 4);
}

#[test]
fn family_cards_filter_by_tag_for_local_and_online_families() {
    let l = lib();
    l.write_tags();
    let cards = |tag: &str| {
        let q = FamilyQueryDto { measured: Some(query(&[tag])), ..Default::default() };
        let mut v: Vec<_> = family_cards::query_families(&l.st, &q).unwrap().items.into_iter()
            .map(|c| (c.key.source == FamilySourceDto::Google, c.family))
            .collect();
        v.sort();
        v
    };
    assert_eq!(cards("/Sans/Humanist"), [(false, "Open Sans".to_string()), (true, "Open Sans".to_string())]);
    assert_eq!(cards("/Theme/Brush"), [(true, "Alpha Only Online".to_string())]);
}

/// (tên designer, nguồn) của một họ.
fn designers(l: &Lib, family: &str) -> Vec<(String, String)> {
    l.st.with_store(|s| {
        let mut st = s
            .conn()
            .prepare("SELECT m.name, m.source FROM face_makers m JOIN faces f USING(face_id) WHERE f.family_name = ?1 AND m.kind = 'designer' ORDER BY 1")
            .unwrap();
        let rows = st.query_map([family], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().map(Result::unwrap).collect();
        Ok(rows)
    })
    .unwrap()
}

#[test]
fn an_exact_google_fonts_match_uses_the_catalogue_designers_and_others_keep_the_file_ones() {
    let l = lib();
    let (roboto, open) = (designers(&l, "Roboto"), designers(&l, "Open Sans"));
    l.write_tags();
    gf_tags::sync(&l.st).unwrap();
    assert_eq!(designers(&l, "Roboto"), [("Gf Person A".to_string(), "gf".to_string()), ("Gf Person B".to_string(), "gf".to_string())]);
    assert_eq!(designers(&l, "Open Sans"), open);
    // không còn trong danh mục → trở lại designer trong file
    gf::set_catalog_for_test(&l.st, Catalog { schema_version: 1, repo_commit: "1".repeat(40), families: vec![] });
    gf_tags::sync(&l.st).unwrap();
    assert_eq!(designers(&l, "Roboto"), roboto);
}

#[test]
fn maker_facets_search_folds_vietnamese_and_family_cards_filter_online_families_by_designer() {
    use app_lib::dto::library::MakerKindDto;
    let l = lib();
    l.write_tags();
    gf::set_catalog_for_test(&l.st, {
        let mut online = family("Alpha Only Online", "Alpha-Regular", "1".repeat(64), 10);
        online.designers = vec!["Đỗ Văn".into()];
        Catalog { schema_version: 1, repo_commit: "2".repeat(40), families: vec![online] }
    });
    let cards = |foundries: &[&str], designers: &[&str]| -> Vec<String> {
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        let measured = FaceQueryDto { foundries: s(foundries), designers: s(designers), ..Default::default() };
        let q = FamilyQueryDto { measured: Some(measured), limit: Some(100), ..Default::default() };
        family_cards::query_families(&l.st, &q).unwrap().items.into_iter().map(|c| c.family).collect()
    };
    assert_eq!(cards(&[], &["do van"]), ["Alpha Only Online"], "họ online: designer từ danh mục");
    assert!(cards(&["google"], &["do van"]).is_empty(), "họ online chưa tải không có hãng");
    assert_eq!(cards(&[""], &["do van"]), ["Alpha Only Online"]);

    // font fixture không ghi tên hãng (mã vendor thô không còn được hiện) → ghi một hãng cho Roboto
    l.st.with_store(|s| {
        s.conn().execute("INSERT OR REPLACE INTO face_makers(face_id,kind,key,name,source) SELECT face_id,'foundry','do chu','Đỗ Chữ','file' FROM faces WHERE family_name='Roboto'", []).unwrap();
        Ok(())
    })
    .unwrap();
    let all = library::maker_facets(&l.st, &FaceQueryDto::default(), MakerKindDto::Foundry, None).unwrap();
    let name = all.iter().find(|m| !m.key.is_empty()).unwrap().name.clone();
    let found = library::maker_facets(&l.st, &FaceQueryDto::default(), MakerKindDto::Foundry, Some(name.to_uppercase())).unwrap();
    assert!(found.iter().any(|m| m.name == name) && found.iter().all(|m| !m.key.is_empty()));
    let none = library::maker_facets(&l.st, &FaceQueryDto::default(), MakerKindDto::Designer, Some("khong-co-ai".into())).unwrap();
    assert!(none.is_empty());
}

#[test]
fn face_and_gf_details_carry_the_maker_keys_the_filters_use() {
    use app_lib::dto::analysis::LangDto;
    let l = lib();
    l.write_tags();
    gf_tags::sync(&l.st).unwrap();
    let key = l.faces.iter().find(|(f, _)| f == "Roboto").unwrap().1.clone();
    l.st.with_store(|s| {
        s.conn().execute("INSERT OR REPLACE INTO face_makers(face_id,kind,key,name,source) SELECT face_id,'foundry','do chu','Đỗ Chữ','file' FROM faces WHERE family_name='Roboto'", []).unwrap();
        Ok(())
    })
    .unwrap();
    let deadline = std::time::Instant::now() + Duration::from_secs(60);
    let det = loop {
        match app_lib::services::analysis::get_face(&l.st, &key, LangDto::Vi) {
            Ok(d) => break d,
            Err(e) => assert!(std::time::Instant::now() < deadline, "{e:?}"),
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    let pairs = |v: Option<Vec<app_lib::dto::library::MakerRefDto>>| v.unwrap_or_default().into_iter().map(|m| (m.key, m.name)).collect::<Vec<_>>();
    let p = |k: &str, n: &str| (k.to_string(), n.to_string());
    assert_eq!(det.foundry.map(|m| (m.key, m.name)), Some(p("do chu", "Đỗ Chữ")));
    assert_eq!(pairs(det.designers), [p("gf person a", "Gf Person A"), p("gf person b", "Gf Person B")]);
    // họ online chưa tải: khoá designer từ danh mục
    let online = gf::family_detail(&l.st, "Open Sans").unwrap();
    assert_eq!(pairs(online.designers), [p("not applied", "Not Applied")]);
}

#[test]
fn google_fonts_families_get_claude_personality_that_filters_facets_and_smart_sets_use() {
    use app_lib::dto::library::SortKeyDto;
    use app_lib::dto::personality::PersonalityDimDto::{Competence, Sincerity};
    use app_lib::dto::smart::{RuleCondDto, RuleDto, RuleGroupDto, RuleMatchDto, RuleOpDto};
    use app_lib::services::{analysis, personality, smart_sets};
    let l = lib();
    l.write_tags();
    app_lib::services::gf_tags::sync(&l.st).unwrap(); // nhãn Claude (đường chạy thật: sau khi danh mục làm mới)
    personality::run(&l.st).unwrap(); // chưa có vector: chỉ nhãn Claude
    let detail = |f: &str| analysis::get_face(&l.st, l.key(f), app_lib::dto::analysis::LangDto::En).unwrap().personality;
    let roboto = detail("Roboto").expect("Roboto khớp đúng file");
    assert_eq!(roboto.iter().map(|p| (p.dim, p.source.as_str())).collect::<Vec<_>>(), [(Competence, "claude")]);
    assert!(detail("Open Sans").is_some(), "trùng họ và PostScript");
    assert!(detail("Playfair Display").is_none());

    let fams = |q: FaceQueryDto| library::query_faces(&l.st, &q).unwrap().items.into_iter().map(|r| r.family).collect::<Vec<_>>();
    let with = |d| FaceQueryDto { personality: Some(vec![d]), limit: 100, ..Default::default() };
    assert_eq!(fams(with(Competence)), ["Open Sans", "Roboto"]);
    assert!(fams(with(Sincerity)).is_empty());
    let sorted = fams(FaceQueryDto { sort: SortKeyDto::Competence, descending: true, limit: 100, ..Default::default() });
    assert_eq!(sorted.last().unwrap(), "Playfair Display", "chưa có điểm đứng cuối");

    let facets = personality::facets(&l.st, &FaceQueryDto::default()).unwrap();
    assert_eq!(facets.iter().map(|f| (f.dim, f.faces, f.families)).filter(|f| f.1 > 0).collect::<Vec<_>>(), [(Competence, 2, 2)]);
    let info = personality::info(&l.st).unwrap();
    assert_eq!((info.dims.len(), info.scored, info.total), (5, 2, 3));
    assert_eq!(info.dims.iter().filter(|d| d.validated).map(|d| d.dim).collect::<Vec<_>>(), [Sincerity]);

    let rules = |op, value: &str| RuleGroupDto {
        r#match: RuleMatchDto::All,
        rules: vec![RuleDto::Cond(RuleCondDto { field: "competence".into(), op, value: value.into() })],
    };
    let count = |r| smart_sets::preview_dto(&l.st, &r).map(|p| p.faces);
    assert_eq!(count(rules(RuleOpDto::Is, "high")).unwrap(), 2);
    assert_eq!(count(rules(RuleOpDto::IsNot, "high")).unwrap(), 1);
    assert!(count(rules(RuleOpDto::Is, "low")).is_err());
}

#[test]
fn the_head_scores_embedded_faces_that_have_no_claude_label() {
    use app_lib::services::personality;
    let l = lib();
    l.write_tags();
    let raw = fontatlas_embed::raw_version(&fontatlas_embed::bundled_manifest().sha256);
    assert_eq!(fontatlas_core::personality::Model::bundled().embedding_version, raw, "mô hình phải học trên đúng phiên bản vector");
    let blob: Vec<u8> = (0..768).flat_map(|i| ((i as f32 % 7.0) - 3.0).to_le_bytes()).collect();
    l.st.with_store(|s| {
        s.conn().execute(
            "INSERT OR REPLACE INTO embeddings(hash,face_index,model_version,source,dim,dtype,vec,created_at)
             SELECT fi.hash, f.face_index, ?1, 'local', 768, 'f32', ?2, 0 FROM faces f JOIN files fi USING(file_id)",
            rusqlite::params![raw, blob],
        ).unwrap();
        Ok(())
    })
    .unwrap();
    app_lib::services::gf_tags::sync(&l.st).unwrap();
    // Không đếm số `run` trả về: móc sau khi quét (`personality::spawn`) chạy nền và có thể chấm Playfair trước.
    personality::run(&l.st).unwrap();
    assert_eq!(personality::info(&l.st).unwrap().scored, 3);
    // Đọc thẳng bảng: `get_face` chỉ trả mức "high", vector giả có thể không đạt.
    let by_head: Vec<String> = l.st.with_store(|s| {
        let mut st = s.conn().prepare("SELECT DISTINCT lower(hex(hash)) FROM face_personality WHERE source='head'").unwrap();
        Ok(st.query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect())
    })
    .unwrap();
    assert_eq!(by_head, [l.key("Playfair Display").hash_hex.to_lowercase()], "chỉ Playfair; hai họ kia đã có nhãn Claude");
}

/// Ghi file tag riêng cho test (cùng định dạng `families.csv`).
fn write_csv(l: &Lib, csv: &str) {
    let dir = l.st.dirs.cache.join("gf");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join(fontatlas_gfonts::tags::FILE), csv).unwrap();
    gf::forget_tags_for_test(&l.st);
}

fn families_where(l: &Lib, q: FaceQueryDto) -> Vec<String> {
    let mut v: Vec<_> = library::query_faces(&l.st, &FaceQueryDto { limit: 100, ..q }).unwrap().items.into_iter().map(|r| r.family).collect();
    v.sort();
    v
}

// Roboto và Open Sans là font Google (đúng file / trùng tên + PostScript); Playfair Display chỉ trùng tên
const MAPPED: &str = "Roboto,,/Monospace/Monospace,90\nRoboto,,/Expressive/Rugged,80\nRoboto,,/Expressive/Calm,70\n\
Open Sans,,/Slab/Clarendon,70\nOpen Sans,,/Expressive/Calm,60\nPlayfair Display,,/Monospace/Monospace,95\nPlayfair Display,,/Expressive/Rugged,95\n\
Alpha Only Online,,/Sans/Geometric,70\nAlpha Only Online,,/Expressive/Sophisticated,90\n";

#[test]
fn google_tags_set_type_class_and_personality_of_google_fonts_only() {
    use app_lib::dto::personality::PersonalityDimDto::Ruggedness;
    let l = lib();
    write_csv(&l, MAPPED);
    let class = |c: &str| families_where(&l, FaceQueryDto { classes: vec![c.into()], ..Default::default() });
    assert_eq!(class("mono"), ["Roboto"], "Playfair không phải bản Google → giữ số đo của engine");
    assert_eq!(class("slab"), ["Open Sans"]);
    let d = analysis::get_face(&l.st, l.key("Roboto"), app_lib::dto::analysis::LangDto::En).unwrap().classification_info;
    assert_eq!((d.class.as_str(), d.source.as_str()), ("mono", "google"));
    assert_eq!(families_where(&l, FaceQueryDto { personality: Some(vec![Ruggedness]), ..Default::default() }), ["Roboto"]);
    let key = fontatlas_store::FaceKey::try_from(l.key("Roboto")).unwrap();
    let p = l.st.with_store(|s| Ok(s.face_personality(&key)?)).unwrap();
    assert!(p.iter().any(|d| d.dim == "ruggedness" && d.source == "google"), "{p:?}");
}

#[test]
fn online_google_families_filter_by_the_type_class_and_personality_of_their_tags() {
    use app_lib::dto::personality::PersonalityDimDto::{Ruggedness, Sophistication};
    let l = lib();
    // slab khác với category của danh mục, nên chỉ tag mới làm họ này lọt bộ lọc slab
    write_csv(&l, &MAPPED.replace("/Sans/Geometric", "/Slab/Clarendon"));
    let online = |q: FaceQueryDto| {
        let q = FamilyQueryDto { sources: vec![FamilySourceDto::Google], measured: Some(FaceQueryDto { limit: 100, ..q }), ..Default::default() };
        family_cards::query_families(&l.st, &q).unwrap().items.into_iter().map(|c| c.family).filter(|f| f == "Alpha Only Online").count()
    };
    assert_eq!(online(FaceQueryDto { classes: vec!["slab".into()], ..Default::default() }), 1);
    assert_eq!(online(FaceQueryDto { classes: vec!["sans".into()], ..Default::default() }), 0);
    assert_eq!(online(FaceQueryDto { personality: Some(vec![Sophistication]), ..Default::default() }), 1);
    assert_eq!(online(FaceQueryDto { personality: Some(vec![Ruggedness]), ..Default::default() }), 0);
}

#[test]
fn unmapped_google_tags_become_tags_that_stay_as_the_user_left_them() {
    let l = lib();
    let tags = |l: &Lib| -> Vec<(String, String, u32)> {
        library::list_tags(&l.st).unwrap().into_iter().map(|t| (t.name, t.source, t.face_count)).collect()
    };
    let calm = |name: &str, source: &str, n: u32| vec![(name.to_string(), source.to_string(), n)];
    write_csv(&l, MAPPED);
    gf_tags::sync(&l.st).unwrap();
    assert_eq!(tags(&l), calm("Calm", "google", 2), "tag đã ánh xạ không thành tag; Playfair không phải font Google");

    // bỏ tag khỏi một font, rồi file tag đổi → đồng bộ lại không gắn lại và không tạo trùng
    let id = library::list_tags(&l.st).unwrap()[0].id;
    library::untag_faces(&l.st, id, &[l.key("Roboto").clone()]).unwrap();
    write_csv(&l, &format!("{MAPPED}Alpha Only Online,,/Theme/Brush,70\n"));
    gf_tags::sync(&l.st).unwrap();
    assert_eq!(tags(&l), calm("Calm", "google", 1));

    // đổi tên: không tạo lại "Calm"
    library::rename_tag(&l.st, id, "Quiet").unwrap();
    write_csv(&l, MAPPED);
    gf_tags::sync(&l.st).unwrap();
    assert_eq!(tags(&l), calm("Quiet", "google", 1));

    // xoá: ghi nhớ, không tạo lại
    library::delete_tag(&l.st, id).unwrap();
    write_csv(&l, &format!("{MAPPED}Alpha Only Online,,/Theme/Brush,70\n"));
    gf_tags::sync(&l.st).unwrap();
    assert!(tags(&l).is_empty());
}

#[test]
fn a_user_tag_with_the_same_name_is_reused_and_stays_the_users() {
    let l = lib();
    let mine = library::create_tag(&l.st, "calm").unwrap();
    write_csv(&l, MAPPED);
    gf_tags::sync(&l.st).unwrap();
    let got: Vec<_> = library::list_tags(&l.st).unwrap().into_iter().map(|t| (t.id, t.name, t.source, t.face_count)).collect();
    assert_eq!(got, [(mine.id, "calm".to_string(), "user".to_string(), 2)]);
}

/// Số trên chip tag của trang Google Fonts = số thẻ ra khi bấm (mỗi nhóm bỏ lựa chọn của chính nó).
#[test]
fn family_facets_count_google_tags_exactly_as_the_filter_returns() {
    use app_lib::dto::family_cards::{FamilyQueryDto, FamilySourceDto};
    use app_lib::services::family_cards;
    let l = lib();
    l.write_tags();
    let q = |sources: &[FamilySourceDto], tags: &[&str]| FamilyQueryDto { sources: sources.to_vec(), measured: Some(query(tags)), ..Default::default() };
    let counts = |q: &FamilyQueryDto| -> Vec<(String, u32)> {
        let facets = family_cards::facets_families(&l.st, q).unwrap().facets;
        facets.into_iter().filter(|f| f.id == "gfTag").flat_map(|f| f.values).map(|v| (v.value, v.count)).collect()
    };
    use FamilySourceDto::{Google, Library};
    for sources in [vec![Google], vec![Google, Library]] {
        for chosen in [&[][..], &["/Sans/Humanist"][..], &["/Theme/Brush"][..], &["/Sans/Geometric", "/Expressive/Calm"][..]] {
            let got = counts(&q(&sources, chosen));
            let group = |p: &str| p.split('/').nth(1).unwrap().to_string();
            for path in ["/Sans/Geometric", "/Sans/Humanist", "/Serif/Didone", "/Theme/Brush", "/Expressive/Calm", "/Quality/Drawing"] {
                // bấm thêm `path`: giữ lựa chọn nhóm khác, nhóm của nó chỉ tính chính nó
                let mut tags: Vec<&str> = chosen.iter().copied().filter(|t| group(t) != group(path)).collect();
                tags.push(path);
                let want = if fontatlas_gfonts::tags::shown(path) { family_cards::query_families(&l.st, &q(&sources, &tags)).unwrap().total } else { 0 };
                let have = got.iter().find(|g| g.0 == path).map_or(0, |g| g.1);
                assert_eq!(have, want, "{sources:?} {chosen:?} {path}: {got:?}");
            }
        }
    }
    assert!(!counts(&q(&[Google], &[])).is_empty(), "họ chưa tải phải được đếm");
    assert!(counts(&q(&[Google, Library], &[])).iter().any(|c| c.0 == "/Sans/Geometric"));
    assert!(counts(&q(&[Library], &[])).is_empty(), "trang Library không tính");
    assert!(counts(&q(&[], &[])).is_empty());
}

#[test]
fn a_personality_word_in_the_search_box_filters_by_that_dimension_only_when_no_name_matches() {
    use app_lib::services::personality;
    let l = lib();
    l.write_tags();
    app_lib::services::gf_tags::sync(&l.st).unwrap();
    personality::run(&l.st).unwrap();
    let fams = |t: &str| {
        let q = FaceQueryDto { text: Some(t.into()), limit: 100, ..Default::default() };
        library::query_faces(&l.st, &q).unwrap().items.into_iter().map(|r| r.family).collect::<Vec<_>>()
    };
    // Roboto và Open Sans có nhãn Competence; "đáng tin cậy" không nằm trong tên font nào
    assert_eq!(fams("đáng tin cậy"), ["Open Sans", "Roboto"]);
    assert_eq!(fams("DANG TIN CAY"), ["Open Sans", "Roboto"], "không phân biệt hoa thường và dấu");
    // từ không thuộc bảng, hoặc chỉ một phần cụm → vẫn tìm theo tên
    assert!(fams("đáng tin").is_empty());
    // tên font khớp thì giữ nguyên tìm theo tên
    assert_eq!(fams("roboto"), ["Roboto"]);
}

fn scored_lib() -> Lib {
    let l = lib();
    l.write_tags();
    app_lib::services::gf_tags::sync(&l.st).unwrap();
    app_lib::services::personality::run(&l.st).unwrap();
    l
}

fn word(text: &str) -> FaceQueryDto {
    FaceQueryDto { text: Some(text.into()), limit: 100, group_by_family: true, ..Default::default() }
}

#[test]
fn a_personality_word_shows_the_same_families_grouped_as_face_by_face() {
    let l = scored_lib();
    let q = word("đáng tin cậy");
    let mut faces = library::query_faces(&l.st, &q).unwrap().items.into_iter().map(|r| r.family).collect::<Vec<_>>();
    faces.dedup();
    assert_eq!(faces, ["Open Sans", "Roboto"]);
    let groups = library::family_groups(&l.st, &q).unwrap().into_iter().map(|g| g.family).collect::<Vec<_>>();
    assert_eq!(groups, faces);
}

#[test]
fn a_personality_word_counts_facets_over_the_faces_the_grid_shows() {
    use app_lib::dto::personality::PersonalityDimDto;
    let l = scored_lib();
    let by_dim = FaceQueryDto { personality: Some(vec![PersonalityDimDto::Competence]), limit: 100, ..Default::default() };
    let count = |q: &FaceQueryDto| gf_tags::facets(&l.st, q).unwrap().into_iter().map(|f| (f.path, f.count)).collect::<Vec<_>>();
    assert!(!count(&by_dim).is_empty());
    assert_eq!(count(&word("đáng tin cậy")), count(&by_dim));
}
