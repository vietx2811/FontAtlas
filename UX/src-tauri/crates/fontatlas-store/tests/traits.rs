mod common;
use common::*;
use fontatlas_core::Quality;
use fontatlas_core::anatomy2::TraitValue;
use fontatlas_store::FaceKey;

fn t(id: &'static str, code: Option<&'static str>, num: Option<f32>, reason: Option<&'static str>) -> TraitValue {
    TraitValue { id, code, num, quality: Quality::Estimated, reason }
}

#[test]
fn face_traits_replace_per_face_and_version_and_report_pending() {
    let d = tmp();
    let mut s = open_store(d.path());
    let r = report("roboto.ttf");
    s.ingest(vec![item(1, "/lib/roboto.ttf", &r)], 10).unwrap();
    let key = FaceKey { hash: hash_of(&r), face_index: 0 };
    assert_eq!(s.traits_pending("anatomy2-1", 10).unwrap().len(), 1);
    s.put_face_traits(&key, "anatomy2-1", &[t("zero_style", Some("plain"), None, None), t("apex_a", None, None, Some("low_confidence"))]).unwrap();
    assert!(s.traits_pending("anatomy2-1", 10).unwrap().is_empty());
    assert_eq!(s.traits_pending("anatomy2-2", 10).unwrap().len(), 1, "phiên bản mới phải đo lại");
    s.put_face_traits(&key, "anatomy2-1", &[t("o_overshoot_xh", None, Some(0.02), None)]).unwrap();
    let got = s.face_traits(&key, "anatomy2-1").unwrap();
    assert_eq!(got.len(), 1, "ghi lại thay toàn bộ");
    assert_eq!((got[0].id.as_str(), got[0].num, got[0].quality.as_str()), ("o_overshoot_xh", Some(0.02), "estimated"));
}
