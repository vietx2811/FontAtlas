//! Đo truy vấn thẻ family chung: Library dựng từ 6 font mẫu (mỗi bản sao thêm vài byte) + danh mục Google giả (~1800 họ × 8 style).
//!   FA_BENCH_N=10000 cargo test --release -p app --test family_cards_bench -- --ignored --nocapture
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use app_lib::dto::family_cards::*;
use app_lib::index_bundle::wait_rebuilt;
use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, family_cards, gf, sources};
use app_lib::state::{AppDirs, AppState};
use fontatlas_gfonts::catalog::{Axis, Catalog, FileEntry, Family, Style};

const SIX: [&str; 6] = ["roboto.ttf", "open_sans.ttf", "playfair_display.ttf", "libre_baskerville.ttf", "source_code_pro.ttf", "public_sans_vf.ttf"];

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name)
}

fn time<F: FnMut()>(mut f: F) -> (f64, f64) {
    f();
    let mut xs: Vec<f64> = (0..7)
        .map(|_| {
            let t = Instant::now();
            f();
            t.elapsed().as_secs_f64() * 1e3
        })
        .collect();
    xs.sort_by(|a, b| a.partial_cmp(b).unwrap());
    (xs[3], xs[6])
}

fn catalogue(n: usize) -> Catalog {
    let cats = ["SANS_SERIF", "SERIF", "DISPLAY", "HANDWRITING", "MONOSPACE"];
    let families = (0..n)
        .map(|i| {
            let name = format!("Bench Family {i}");
            let files: Vec<FileEntry> = (0..8).map(|j| FileEntry { path: format!("ofl/b{i}/F{j}.ttf"), sha256: format!("{i:032x}{j:032x}"), size: 100_000, version: None, blob_id: None }).collect();
            let styles = (0..8)
                .map(|j| Style { style: if j % 2 == 1 { "italic".into() } else { "normal".into() }, weight: 100 * (1 + j as u32 / 2 * 2), post_script_name: format!("Bench{i}-{j}"), full_name: format!("{name} {j}"), file: files[j].path.clone() })
                .collect();
            Family {
                family: name,
                dir: format!("ofl/b{i}"),
                category: cats[i % 5].into(),
                designers: vec![format!("Designer {}", i % 97)],
                license: if i % 7 == 0 { "APACHE2".into() } else { "OFL".into() },
                date_added: Some(format!("20{:02}-0{}-1{}", 10 + i % 15, 1 + i % 9, i % 9)),
                axes: if i % 3 == 0 { vec![Axis { tag: "wght".into(), min: 100.0, max: 900.0 }] } else { vec![] },
                subsets: vec!["latin".into(), "vietnamese".into()],
                vietnamese: i % 2 == 0,
                styles,
                files,
                license_file: None,
            }
        })
        .collect();
    Catalog { schema_version: 1, repo_commit: "0".repeat(40), families }
}

#[test]
#[ignore = "bench: chạy tay với --release --nocapture"]
fn family_cards_bench() {
    let n: usize = std::env::var("FA_BENCH_N").ok().and_then(|s| s.parse().ok()).unwrap_or(10_000);
    let d = tempfile::tempdir().unwrap();
    let st: Arc<AppState> = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = d.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    for i in 0..n {
        let name = SIX[i % 6];
        let mut bytes = std::fs::read(fixture(name)).unwrap();
        bytes.extend_from_slice(&(i as u64).to_le_bytes());
        let (stem, ext) = name.split_once('.').unwrap();
        std::fs::write(dir.join(format!("{stem}_{i}.{ext}")), bytes).unwrap();
    }
    let t = Instant::now();
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(3600)));
    assert!(wait_rebuilt(&st, Duration::from_secs(600)));
    println!("dựng thư viện {n} face: {:.1}s", t.elapsed().as_secs_f64());
    gf::set_catalog_for_test(&st, catalogue(1800));

    family_cards::invalidate();
    let t = Instant::now();
    family_cards::query_families(&st, &FamilyQueryDto::default()).unwrap();
    println!("N={n} query_families LẠNH (dựng lại thẻ)  {:8.1}ms", t.elapsed().as_secs_f64() * 1e3);
    let page = family_cards::query_families(&st, &FamilyQueryDto::default()).unwrap();
    println!("tổng họ: {} (Library + Google)", page.total);
    let (a, b) = time(|| {
        family_cards::query_families(&st, &FamilyQueryDto::default()).unwrap();
    });
    println!("N={n} query_families(mặc định, 100)     p50={a:8.1}ms p95={b:8.1}ms");
    // người dùng ngừng tay rồi gõ tiếp: đo lượt đầu sau 2,5 s không gọi
    let mut idle: Vec<f64> = (0..3)
        .map(|_| {
            std::thread::sleep(Duration::from_millis(2500));
            let t = Instant::now();
            family_cards::query_families(&st, &FamilyQueryDto::default()).unwrap();
            t.elapsed().as_secs_f64() * 1e3
        })
        .collect();
    idle.sort_by(|a, b| a.partial_cmp(b).unwrap());
    println!("N={n} query_families sau 2,5 s nghỉ       p50={:8.1}ms", idle[1]);
    // gõ tìm kiếm: giao diện vừa lưu trạng thái của nó rồi hỏi tiếp
    let (mut s, _) = fontatlas_store::Store::open(&st.dirs.data).unwrap();
    let mut i = 0;
    let (a, b) = time(|| {
        i += 1;
        s.set_setting("ui.state", &i.to_string()).unwrap();
        family_cards::query_families(&st, &FamilyQueryDto::default()).unwrap();
    });
    println!("N={n} query_families sau khi lưu ui.state p50={a:8.1}ms p95={b:8.1}ms (gồm cả lượt ghi)");
    let q = FamilyQueryDto { text: Some("bench family 17".into()), categories: vec!["serif".into()], ..Default::default() };
    let (a, b) = time(|| {
        family_cards::query_families(&st, &q).unwrap();
    });
    println!("N={n} query_families(text+category)     p50={a:8.1}ms p95={b:8.1}ms");
    let (a, b) = time(|| {
        family_cards::facets_families(&st, &FamilyQueryDto::default()).unwrap();
    });
    println!("N={n} facets_families(mặc định, 10 facet) p50={a:8.1}ms p95={b:8.1}ms");
    let key = FamilyKeyDto { source: FamilySourceDto::Google, family: "Bench Family 3".into() };
    let (a, b) = time(|| {
        family_cards::get_family_card(&st, &key).unwrap();
    });
    println!("N={n} get_family_card                   p50={a:8.1}ms p95={b:8.1}ms");
}
