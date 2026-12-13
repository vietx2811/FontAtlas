//! Tag Google Fonts cho font trên máy: bảng dẫn xuất trong library.db, dựng lại được, không đụng user.db.
mod common;
use common::*;
use fontatlas_store::{FaceKey, FaceQuery, GfFaceTags};

fn tags(list: &[(&str, u8)]) -> Vec<(String, u8)> {
    list.iter().map(|(p, s)| (p.to_string(), *s)).collect()
}

fn gf(list: &[&str]) -> FaceQuery {
    FaceQuery { gf_tags: list.iter().map(|s| s.to_string()).collect(), ..Default::default() }
}

#[test]
fn matched_faces_keep_tags_and_filter_or_within_a_group_and_across_groups() {
    let d = tmp();
    let mut s = open_store(d.path());
    let (rb, os) = (report("roboto.ttf"), report("open_sans.ttf"));
    s.ingest(vec![item(1, "/lib/roboto.ttf", &rb), item(1, "/lib/open_sans.ttf", &os)], 10).unwrap();
    let key = |r| FaceKey { hash: hash_of(r), face_index: 0 };

    let c = s.gf_candidates().unwrap();
    assert_eq!(c.len(), 2);
    let roboto = c.iter().find(|c| c.key == key(&rb)).unwrap();
    assert_eq!((roboto.family.as_str(), roboto.size, roboto.path.as_str(), roboto.sha256.as_deref()), ("Roboto", 1, "/lib/roboto.ttf", None));
    assert!(roboto.postscript_name.as_deref().unwrap().starts_with("Roboto"));
    s.gf_set_sha(&key(&rb).hash, "ab").unwrap();
    assert!(s.gf_candidates().unwrap().iter().any(|c| c.sha256.as_deref() == Some("ab")));

    assert_eq!(s.gf_tags_sig().unwrap(), None);
    s.gf_replace_tags("v1", &[
        (key(&rb), GfFaceTags { exact: true, tags: tags(&[("/Expressive/Calm", 80), ("/Sans/Geometric", 60)]) }),
        (key(&os), GfFaceTags { exact: false, tags: tags(&[("/Sans/Humanist", 90)]) }),
    ]).unwrap();
    assert_eq!(s.gf_tags_sig().unwrap().as_deref(), Some("v1"));
    let got = s.gf_face_tags(&key(&rb)).unwrap().unwrap();
    assert_eq!((got.exact, got.tags), (true, tags(&[("/Expressive/Calm", 80), ("/Sans/Geometric", 60)])));
    assert!(!s.gf_face_tags(&key(&os)).unwrap().unwrap().exact);
    assert_eq!(s.gf_tag_faces().unwrap().len(), 3);

    let total = |q: &FaceQuery| s.query_faces(q).unwrap().total;
    assert_eq!(total(&gf(&["/Sans/Geometric"])), 1);
    assert_eq!(total(&gf(&["/Sans/Geometric", "/Sans/Humanist"])), 2, "cùng nhóm: hoặc");
    assert_eq!(total(&gf(&["/Sans/Geometric", "/Expressive/Calm"])), 1, "khác nhóm: và");
    assert_eq!(total(&gf(&["/Sans/Humanist", "/Expressive/Calm"])), 0);
    assert_eq!(total(&gf(&["/Theme/Brush"])), 0);

    s.gf_replace_tags("v2", &[(key(&os), GfFaceTags { exact: true, tags: tags(&[("/Theme/Brush", 55)]) })]).unwrap();
    assert!(s.gf_face_tags(&key(&rb)).unwrap().is_none(), "dựng lại thay toàn bộ");
    assert_eq!(total(&gf(&["/Theme/Brush"])), 1);
}
