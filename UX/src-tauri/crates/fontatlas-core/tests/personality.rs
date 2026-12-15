use fontatlas_core::personality::{DIMS, GfLabels, Model};

#[test]
fn bundled_model_reproduces_the_training_test_vectors() {
    let raw = include_str!("../../../resources/personality-model.json");
    let v: serde_json::Value = serde_json::from_str(raw).unwrap();
    let m = Model::bundled();
    assert_eq!(m.model_version, v["modelVersion"].as_str().unwrap());
    let vectors = v["testVectors"].as_array().unwrap();
    assert!(!vectors.is_empty());
    for t in vectors {
        let x: Vec<f32> = serde_json::from_value(t["embedding"].clone()).unwrap();
        let got = m.score(&x).expect("768 chiều");
        assert_eq!(got.len(), DIMS.len());
        for (i, s) in got.iter().enumerate() {
            assert_eq!(s.dim, DIMS[i]);
            assert!((f64::from(s.score) - t["scores"][i].as_f64().unwrap()).abs() < 1e-4, "{} score {}", s.dim, s.score);
            assert!((f64::from(s.confidence) - t["confidence"][i].as_f64().unwrap()).abs() < 1e-4, "{} conf {}", s.dim, s.confidence);
        }
    }
}

/// Mô hình tí hon 2 chiều đầu vào: x được chuẩn hoá L2 rồi (x-mean)/std.
fn tiny(min_conf: f64, shown: bool) -> Model {
    let dim = |d: &str| {
        format!(
            r#"{{"dim":"{d}","shown":{shown},"validated":false,"extra":1,"layers":[{{"w":[[1.0,0.0]],"b":[0.0],"activation":"none"}}],
            "confidence":{{"kind":"platt","params":{{"a":10.0,"c":-5.0}}}},"levels":{{"high":0.6,"low":-1,"minConfidence":{min_conf}}}}}"#
        )
    };
    Model::parse(&format!(
        r#"{{"format":1,"modelVersion":"t-1","embeddingVersion":"e","inputs":["embedding"],"norm":{{"mean":[0,0],"std":[1,1],"l2":true}},"dims":[{}],"testVectors":[]}}"#,
        dim("sincerity")
    ))
    .unwrap()
}

#[test]
fn high_needs_both_confidence_and_score_and_a_shown_dim() {
    // x=(3,4) → L2 → 0.6,0.8 → score 0.6 → conf sigmoid(1)=0.731
    let high = |m: &Model| m.score(&[3.0, 4.0]).unwrap()[0].high;
    assert!(high(&tiny(0.7, true)));
    assert!(!high(&tiny(0.8, true)), "tin cậy dưới ngưỡng");
    assert!(!high(&tiny(0.7, false)), "chiều không hiển thị");
    assert!(!tiny(0.0, true).score(&[1.0, 2.0]).unwrap()[0].high, "score dưới ngưỡng high");
    assert!(tiny(0.0, true).score(&[1.0]).is_none(), "sai số chiều");
}

#[test]
fn bundled_google_labels_only_call_high_or_none() {
    let g = GfLabels::bundled();
    assert!(g.families.len() > 1800);
    let a = g.family("ABeeZee").unwrap();
    assert!(a.iter().any(|s| s.dim == "sincerity" && s.high));
    assert!(a.iter().any(|s| s.dim == "excitement" && !s.high));
    assert!(g.family("Không có họ này").is_none());
    assert_eq!(g.validated_dims(), ["sincerity"]);
    assert_eq!(g.shown_dims().len(), 5);
}

#[test]
fn unknown_dim_or_wrong_format_is_rejected() {
    assert!(Model::parse(r#"{"format":2}"#).is_err());
    assert!(GfLabels::parse(r#"{"format":1,"modelVersion":"x","shown":{"cuteness":true},"validated":{},"families":{}}"#).is_err());
}
