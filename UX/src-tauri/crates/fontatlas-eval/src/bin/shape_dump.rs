//! Đo trục hình dáng cho danh sách file (stdin: "family<TAB>path"), in CSV ra stdout. Dùng để kiểm tương quan với tag GF.
use std::io::BufRead;

use fontatlas_core::FontFile;
use fontatlas_core::anatomy2::measure_traits;

fn main() {
    println!("family,round,inflections,extra");
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        let Some((fam, path)) = line.split_once('\t') else { continue };
        let Ok(file) = FontFile::open(std::path::Path::new(path)) else { continue };
        let Ok(faces) = file.faces() else { continue };
        let Some(face) = faces.first() else { continue };
        let t = measure_traits(face.font());
        let v = |id: &str| t.iter().find(|x| x.id == id).and_then(|x| x.num).map(|x| x.to_string()).unwrap_or_default();
        println!("{fam},{},{},{}", v("shape_round"), v("shape_inflections"), v("shape_extra_contours"));
    }
}
