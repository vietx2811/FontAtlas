//! classify_faces <thư-mục-hoặc-file>... — in kết quả `classify_v2` của MỌI mặt (kể cả italic/condensed) và tín hiệu Script.
//! Dùng để đo lỗi phân loại ngoài mặt Regular; chỉ đọc file, không ghi gì. TSV ra stdout.
use std::path::{Path, PathBuf};

use fontatlas_core::classify::{Class, ClassifyInput, classify_v2};

fn files(p: &Path, out: &mut Vec<PathBuf>) {
    if p.is_dir() {
        let mut es: Vec<_> = std::fs::read_dir(p).into_iter().flatten().flatten().map(|e| e.path()).collect();
        es.sort();
        es.iter().for_each(|e| files(e, out));
    } else if p.extension().and_then(|e| e.to_str()).is_some_and(|e| matches!(e.to_lowercase().as_str(), "ttf" | "otf" | "ttc")) {
        out.push(p.to_path_buf());
    }
}

fn main() {
    let mut list = Vec::new();
    for a in std::env::args().skip(1) {
        files(Path::new(&a), &mut list);
    }
    println!("file\tclass\tsub\tconf\tcandidate\tlikely\titalic\tslant\tspacing\tconnect\tbounce\txh\twidth\tscript_signals");
    for f in list {
        let Ok(r) = fontatlas_core::analyze_path(&f) else { continue };
        for face in &r.faces {
        let (Ok(md), Ok(an)) = (serde_json::to_value(&face.metadata), serde_json::to_value(&face.anatomy)) else { continue };
        let i = ClassifyInput::from_json(&md, &an);
        let c = classify_v2(&i);
        let m = &i.m;
        let n = |x: Option<f32>| x.map_or("-".into(), |v| format!("{v:.3}"));
        let sig: Vec<String> = c.signals.iter().filter(|s| s.vote == Some(Class::Script)).map(|s| format!("{}:{:.1}", if s.key.is_empty() { s.source.as_str() } else { s.key.as_str() }, s.weight)).collect();
        println!(
            "{}#{}\t{}\t{}\t{:.2}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}",
            f.file_name().and_then(|x| x.to_str()).unwrap_or(""),
            md.get("full_name").and_then(|v| v.as_str()).unwrap_or(""),
            c.class.label(),
            c.subclass.clone().unwrap_or_default(),
            c.confidence,
            c.candidate.map_or("-", |x| x.label()),
            c.likely().map_or("-", |x| x.label()),
            i.italic,
            n(m.slant_abs),
            n(m.spacing),
            n(m.connect),
            n(m.bounce),
            n(m.x_height_em),
            n(m.width),
            sig.join(",")
        );
        }
    }
}
