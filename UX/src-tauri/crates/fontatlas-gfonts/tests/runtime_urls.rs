//! Repo nguồn sẽ chuyển private: lúc chạy, app chỉ được gọi tới repo công khai `FontAtlas-releases`.
use std::path::Path;

use fontatlas_gfonts::http::DEFAULT_CATALOG_URL;

const REPO: &str = "vietx2811/FontAtlas";

#[test]
fn catalog_comes_from_the_public_releases_repo() {
    assert_eq!(DEFAULT_CATALOG_URL, "https://github.com/vietx2811/FontAtlas-releases/releases/download/gf-catalog/gf-catalog.json.gz");
}

fn scan(dir: &Path, bad: &mut Vec<String>, seen: &mut usize) {
    for e in std::fs::read_dir(dir).unwrap().flatten() {
        let (path, name) = (e.path(), e.file_name().to_string_lossy().into_owned());
        let Ok(kind) = e.file_type() else { continue };
        if kind.is_dir() {
            // thư viện ngoài, sản phẩm build và test không nằm trong bản chạy
            if !["node_modules", "target", "dist", "tests", "__tests__", "fixtures"].contains(&name.as_str()) {
                scan(&path, bad, seen);
            }
        } else if kind.is_file()
            && ["rs", "ts", "tsx", "js", "jsx", "mjs", "json", "html", "css", "toml", "plist", "xml", "lua"]
                .iter()
                .any(|x| path.extension().is_some_and(|p| p == *x))
            && let Ok(text) = std::fs::read_to_string(&path)
        {
            *seen += 1;
            for (i, line) in text.lines().enumerate() {
                if line.match_indices(REPO).any(|(at, _)| !line[at + REPO.len()..].starts_with("-releases")) {
                    bad.push(format!("{}:{}: {line}", path.display(), i + 1));
                }
            }
        }
    }
}

#[test]
fn no_runtime_file_points_at_the_source_repo() {
    let ux = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..").canonicalize().unwrap();
    let (mut bad, mut seen) = (Vec::new(), 0);
    scan(&ux, &mut bad, &mut seen);
    assert!(seen > 200, "chỉ quét được {seen} file dưới {}", ux.display());
    assert!(bad.is_empty(), "còn trỏ repo nguồn:\n{}", bad.join("\n"));
}
