//! Điểm tính cách: tính từ vector (head), nhãn Claude cho họ Google Fonts, lọc/sắp theo chiều.
mod common;
use common::*;
use fontatlas_core::personality::{Model, Score};
use fontatlas_store::{FaceKey, FaceQuery, SortKey, SourceKind, Store};

const RAW: &str = "emb-1";

fn library(dir: &std::path::Path) -> (Store, Vec<FaceKey>) {
    let mut s = open_store(dir);
    let src = s.add_source(SourceKind::Directory, "x", Some(std::path::Path::new("/x"))).unwrap();
    let base = report("roboto.ttf");
    let items = (0..4).map(|i| item(src, &format!("/x/{i}.ttf"), &fake_report(&base, &format!("f{i}"), &format!("Fam{i}")))).collect();
    s.ingest(items, 1).unwrap();
    let keys = s
        .conn()
        .prepare("SELECT fi.hash, f.face_index FROM faces f JOIN files fi USING(file_id) ORDER BY f.family_name")
        .unwrap()
        .query_map([], |r| Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, u32>(1)?)))
        .unwrap()
        .map(|r| {
            let (h, face_index) = r.unwrap();
            FaceKey { hash: h.try_into().unwrap(), face_index }
        })
        .collect();
    (s, keys)
}

fn embed(s: &Store, k: &FaceKey, v: [f32; 2]) {
    let blob: Vec<u8> = v.iter().flat_map(|x| x.to_le_bytes()).collect();
    s.conn()
        .execute(
            "INSERT OR REPLACE INTO embeddings(hash,face_index,model_version,source,dim,dtype,vec,created_at) VALUES (?1,?2,?3,'local',2,'f32',?4,0)",
            rusqlite::params![&k.hash[..], k.face_index, RAW, blob],
        )
        .unwrap();
}

/// 2 chiều đầu vào; sincerity = x[0], excitement = x[1] sau chuẩn hoá L2.
fn model(version: &str, excitement_shown: bool) -> Model {
    let head = |d: &str, w: &str, shown: bool| {
        format!(
            r#"{{"dim":"{d}","shown":{shown},"layers":[{{"w":[{w}],"b":[0.0],"activation":"none"}}],
            "confidence":{{"kind":"platt","params":{{"a":10.0,"c":-5.0}}}},"levels":{{"high":0.7,"low":-1,"minConfidence":0.5}}}}"#
        )
    };
    Model::parse(&format!(
        r#"{{"format":1,"modelVersion":"{version}","embeddingVersion":"{RAW}","inputs":["embedding"],"norm":{{"mean":[0,0],"std":[1,1],"l2":true}},"dims":[{},{}]}}"#,
        head("sincerity", "[1,0]", true),
        head("excitement", "[0,1]", excitement_shown)
    ))
    .unwrap()
}

fn high(s: &Store, k: &FaceKey) -> Vec<(String, String)> {
    s.face_personality(k).unwrap().into_iter().map(|p| (p.dim, p.source)).collect()
}

fn run(s: &mut Store, m: &Model) -> usize {
    let mut n = 0;
    loop {
        let got = s.personality_step(RAW, m, 2).unwrap();
        if got == 0 {
            return n;
        }
        n += got;
    }
}

fn s2(a: &str, b: &str) -> (String, String) {
    (a.into(), b.into())
}

#[test]
fn head_scores_embedded_faces_once_and_again_when_the_model_changes() {
    let d = tmp();
    let (mut s, k) = library(d.path());
    embed(&s, &k[0], [1.0, 0.0]);
    embed(&s, &k[1], [0.0, 1.0]);
    let m = model("m-1", true);
    assert_eq!(run(&mut s, &m), 2);
    assert_eq!(high(&s, &k[0]), [s2("sincerity", "head")]);
    assert_eq!(high(&s, &k[1]), [s2("excitement", "head")]);
    assert_eq!(run(&mut s, &m), 0, "không tính lại");
    assert_eq!(run(&mut s, &model("m-2", false)), 2, "đổi mô hình thì tính lại");
    assert!(high(&s, &k[1]).is_empty(), "chiều ẩn không xuất");
}

#[test]
fn claude_labels_replace_head_scores_and_head_takes_back_unmatched_faces() {
    let d = tmp();
    let (mut s, k) = library(d.path());
    embed(&s, &k[0], [1.0, 0.0]);
    let m = model("m-1", true);
    run(&mut s, &m);
    let labels = [Score { dim: "sincerity", score: 0.2, confidence: 0.9, high: false }, Score { dim: "ruggedness", score: 0.9, confidence: 0.8, high: true }];
    // cả face chưa có vector cũng nhận nhãn
    s.set_claude_personality("claude-1", &[(k[0], &labels[..]), (k[2], &labels[..])]).unwrap();
    assert_eq!(high(&s, &k[0]), [s2("ruggedness", "claude")]);
    assert_eq!(high(&s, &k[2]), [s2("ruggedness", "claude")]);
    assert_eq!(run(&mut s, &m), 0, "head không đè claude");
    s.set_claude_personality("claude-1", &[]).unwrap();
    assert!(high(&s, &k[2]).is_empty());
    assert_eq!(run(&mut s, &m), 1, "face mất nhãn claude được head tính lại");
    assert_eq!(high(&s, &k[0]), [s2("sincerity", "head")]);
}

#[test]
fn filter_needs_every_chosen_dim_and_sort_puts_unscored_last() {
    let d = tmp();
    let (mut s, k) = library(d.path());
    embed(&s, &k[0], [0.8, 0.0]); // sincerity
    embed(&s, &k[1], [1.0, 1.0]); // cả hai ≈ 0.707
    embed(&s, &k[2], [0.0, 1.0]); // excitement
    run(&mut s, &model("m-1", true));
    let fams = |s: &Store, q: FaceQuery| -> Vec<String> { s.query_faces(&q).unwrap().items.into_iter().map(|f| f.family).collect() };
    let dims = |v: &[&str]| FaceQuery { personality: v.iter().map(|x| x.to_string()).collect(), ..Default::default() };
    assert_eq!(fams(&s, dims(&["sincerity"])), ["Fam0", "Fam1"]);
    assert_eq!(fams(&s, dims(&["sincerity", "excitement"])), ["Fam1"]);
    assert!(fams(&s, dims(&["cuteness"])).is_empty());
    let sorted = |desc| FaceQuery { sort: SortKey::Excitement, descending: desc, ..Default::default() };
    assert_eq!(fams(&s, sorted(true)), ["Fam2", "Fam1", "Fam0", "Fam3"]);
    assert_eq!(fams(&s, sorted(false)), ["Fam0", "Fam1", "Fam2", "Fam3"]);
    let grouped = FaceQuery { group_by_family: true, ..sorted(true) };
    assert_eq!(fams(&s, grouped), ["Fam2", "Fam1", "Fam0", "Fam3"]);
    assert_eq!(s.personality_counts().unwrap(), (3, 4));
}
