mod common;
use common::*;
use fontatlas_store::{FaceKey, Rule, RuleOp, StoreError, parse_rules, rules_to_json};

fn rules(body: &str) -> String {
    format!(r#"{{"v":1,{body}}}"#)
}

const SIMPLE: &str = r#"{"v":1,"match":"all","rules":[{"field":"foundry","op":"is","value":"monotype"}]}"#;

fn key(n: u8) -> FaceKey {
    FaceKey { hash: [n; 32], face_index: 0 }
}

fn invalid(json: &str) -> String {
    match parse_rules(json) {
        Err(StoreError::Invalid(m)) => m,
        other => panic!("phải bị từ chối: {json} -> {other:?}"),
    }
}

#[test]
fn rules_round_trip_including_nested_groups() {
    let json = rules(
        r#""match":"any","rules":[
            {"field":"tag","op":"is","value":3},
            {"match":"all","rules":[{"field":"name","op":"not_begins_with","value":"Đỗ"},{"field":"weight","op":"gte","value":600}]},
            {"field":"unsupported","op":"is","value":"RightFont: glyph count > 500"}]"#,
    );
    let g = parse_rules(&json).unwrap();
    assert_eq!(g.rules.len(), 3);
    match &g.rules[1] {
        Rule::Group(inner) => match &inner.rules[0] {
            Rule::Cond(c) => assert_eq!((c.field.as_str(), c.op), ("name", RuleOp::NotBeginsWith)),
            x => panic!("{x:?}"),
        },
        x => panic!("{x:?}"),
    }
    assert_eq!(parse_rules(&rules_to_json(&g)).unwrap(), g);
}

#[test]
fn unknown_version_field_op_or_value_is_rejected() {
    invalid(r#"{"v":2,"match":"all","rules":[]}"#);
    invalid(r#"{"match":"all","rules":[]}"#);
    invalid(&rules(r#""match":"some","rules":[]"#));
    invalid(&rules(r#""match":"all","rules":[{"field":"glyphs","op":"is","value":1}]"#));
    invalid(&rules(r#""match":"all","rules":[{"field":"favorite","op":"contains","value":true}]"#));
    invalid(&rules(r#""match":"all","rules":[{"field":"favorite","op":"is","value":"yes"}]"#));
    invalid(&rules(r#""match":"all","rules":[{"field":"tag","op":"is","value":"3"}]"#));
    invalid(&rules(r#""match":"all","rules":[{"field":"weight","op":"is_not","value":400}]"#));
    invalid(&rules(r#""match":"all","rules":[{"field":"name","op":"contains","value":"  "}]"#));
    invalid("không phải json");
}

#[test]
fn groups_nest_one_level_only() {
    let inner = r#"{"match":"all","rules":[{"field":"italic","op":"is","value":true}]}"#;
    let two = format!(r#""match":"all","rules":[{{"match":"any","rules":[{inner}]}}]"#);
    invalid(&rules(&two));
}

#[test]
fn a_smart_set_stores_its_rules_and_is_flagged() {
    let d = tmp();
    let mut s = open_store(d.path());
    let plain = s.create_collection("Thường", None).unwrap();
    let smart = s.create_smart_set("Monotype", Some("#f00"), &parse_rules(SIMPLE).unwrap()).unwrap();
    let list = s.collections().unwrap();
    assert!(list.iter().any(|c| c.id == smart && c.smart));
    assert!(list.iter().any(|c| c.id == plain && !c.smart));
    assert_eq!(s.smart_rules(smart).unwrap(), Some(parse_rules(SIMPLE).unwrap()));
    assert_eq!(s.smart_rules(plain).unwrap(), None);
    // đặt luật lên Set thường sẽ biến nó thành Set thông minh và xoá thành viên tay ở lần đồng bộ: từ chối
    assert_eq!(s.set_smart_rules(plain, &parse_rules(SIMPLE).unwrap()).unwrap_err().code(), "not_found");
}

#[test]
fn set_field_may_only_reference_a_static_set() {
    let d = tmp();
    let mut s = open_store(d.path());
    let plain = s.create_collection("Thường", None).unwrap();
    let smart = s.create_smart_set("A", None, &parse_rules(SIMPLE).unwrap()).unwrap();
    let refer = |id: i64| parse_rules(&rules(&format!(r#""match":"all","rules":[{{"field":"set","op":"is","value":{id}}}]"#))).unwrap();
    s.create_smart_set("B", None, &refer(plain)).unwrap();
    assert!(matches!(s.create_smart_set("C", None, &refer(smart)), Err(StoreError::Invalid(_))));
    assert!(matches!(s.set_smart_rules(smart, &refer(smart)), Err(StoreError::Invalid(_))));
}

#[test]
fn add_or_remove_faces_on_a_smart_set_is_rejected() {
    let d = tmp();
    let mut s = open_store(d.path());
    let smart = s.create_smart_set("A", None, &parse_rules(SIMPLE).unwrap()).unwrap();
    assert!(matches!(s.add_to_collection(smart, &[key(1)]), Err(StoreError::Invalid(_))));
    assert!(matches!(s.remove_from_collection(smart, &[key(1)]), Err(StoreError::Invalid(_))));
}

#[test]
fn delete_then_undo_restores_rules() {
    let d = tmp();
    let mut s = open_store(d.path());
    let g = parse_rules(SIMPLE).unwrap();
    let smart = s.create_smart_set("A", None, &g).unwrap();
    let snap = s.delete_collection_for_undo(smart).unwrap();
    assert_eq!(s.smart_rules(smart).unwrap(), None);
    s.restore_collection(&snap).unwrap();
    assert_eq!(s.smart_rules(smart).unwrap(), Some(g));
    assert!(s.collections().unwrap().iter().any(|c| c.id == smart && c.smart));
}
