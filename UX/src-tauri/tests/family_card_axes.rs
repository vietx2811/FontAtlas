//! Thẻ họ mang toạ độ trục biến, named instance và cỡ file cho từng style (giao diện tween và tính ngân sách bộ nhớ).
use std::path::{Path, PathBuf};
use std::time::Duration;

use app_lib::dto::family_cards::*;
use app_lib::index_bundle::wait_rebuilt;
use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, family_cards, sources};
use app_lib::state::{AppDirs, AppState};

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures").join(name)
}

#[test]
fn variable_styles_carry_coords_and_instances_static_ones_do_not() {
    let td = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&td.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let dir = td.path().join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    for f in ["public_sans_vf.ttf", "source_code_pro.ttf"] {
        std::fs::copy(fixture(f), dir.join(f)).unwrap();
    }
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    assert!(wait_rebuilt(&st, Duration::from_secs(60)));

    let cards = family_cards::query_families(&st, &FamilyQueryDto::default()).unwrap().items;
    let style = |family: &str| cards.iter().find(|c| c.family.contains(family)).unwrap_or_else(|| panic!("{family}")).styles[0].clone();

    let vf = style("Public Sans");
    let tags: Vec<&str> = vf.coords.iter().map(|c| c.tag.as_str()).collect();
    assert_eq!(tags, ["wght"]);
    assert!(vf.instances.len() > 1 && vf.instances.len() <= 32, "{}", vf.instances.len());
    assert!(vf.instances.iter().all(|i| i.coords.len() == 1 && i.coords[0].tag == "wght" && !i.name.is_empty()));
    assert_eq!(vf.file_size, Some(std::fs::metadata(fixture("public_sans_vf.ttf")).unwrap().len()));

    let fixed = style("Source Code Pro");
    assert!(fixed.coords.is_empty() && fixed.instances.is_empty(), "font tĩnh");
    assert_eq!(fixed.file_size, Some(std::fs::metadata(fixture("source_code_pro.ttf")).unwrap().len()));
}
