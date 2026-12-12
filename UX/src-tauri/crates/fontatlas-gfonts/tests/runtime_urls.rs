//! Lúc chạy, app chỉ gọi tới repo phát hành `FontAtlas-releases`. Ngoại lệ DUY NHẤT (chủ dự án duyệt, từ 0.9.3): endpoint thứ hai của updater
//! trong `tauri.conf.json` trỏ `latest.json` của chính repo nguồn `FontAtlas` (mỗi bản phát hành lên cả hai repo).
use std::path::Path;

use fontatlas_gfonts::http::DEFAULT_CATALOG_URL;

const REPO: &str = "vietx2811/FontAtlas";
/// Endpoint 1 rồi 2 của updater, đúng thứ tự (endpoint 1 chết thì app thử endpoint 2).
const UPDATER_ENDPOINTS: [&str; 2] = [
    "https://github.com/vietx2811/FontAtlas-releases/releases/latest/download/latest.json",
    "https://github.com/vietx2811/FontAtlas/releases/latest/download/latest.json",
];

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
                let allowed = path.file_name().is_some_and(|n| n == "tauri.conf.json") && line.contains(UPDATER_ENDPOINTS[1]);
                if !allowed && line.match_indices(REPO).any(|(at, _)| !line[at + REPO.len()..].starts_with("-releases")) {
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

#[test]
fn updater_has_exactly_the_two_release_repos_in_order() {
    let conf = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tauri.conf.json");
    let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(conf).unwrap()).unwrap();
    let got: Vec<&str> = v["plugins"]["updater"]["endpoints"].as_array().unwrap().iter().map(|x| x.as_str().unwrap()).collect();
    assert_eq!(got, UPDATER_ENDPOINTS);
}
