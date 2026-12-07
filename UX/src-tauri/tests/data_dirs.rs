//! Chọn thư mục dữ liệu: bản debug không bao giờ được rơi về thư mục của bản phát hành.
use std::ffi::OsStr;
use std::path::PathBuf;

use app_lib::state::{choose_dirs, dev_identifier, private_data_run};

fn base() -> (PathBuf, PathBuf) {
    (PathBuf::from("/h/Library/Application Support/com.x.app"), PathBuf::from("/h/Library/Caches/com.x.app"))
}

#[test]
fn debug_without_override_uses_dev_suffixed_dirs_never_the_release_ones() {
    let (data, cache) = base();
    for none in [None, Some(OsStr::new(""))] {
        let d = choose_dirs(true, none, data.clone(), cache.clone());
        assert_eq!(d.data, PathBuf::from("/h/Library/Application Support/com.x.app-dev"));
        assert_eq!(d.cache, PathBuf::from("/h/Library/Caches/com.x.app-dev"));
        assert_eq!(d.models, d.data.join("models"));
        for p in [&d.data, &d.cache, &d.models] {
            assert!(!p.starts_with(&data) && !p.starts_with(&cache), "{p:?} nằm trong thư mục phát hành");
        }
    }
}

#[test]
fn debug_with_override_keeps_everything_under_it() {
    let (data, cache) = base();
    let d = choose_dirs(true, Some(OsStr::new("/tmp/qa")), data, cache);
    assert!([&d.data, &d.cache, &d.models].iter().all(|p| p.starts_with("/tmp/qa")));
}

#[test]
fn release_paths_are_unchanged_and_ignore_the_override() {
    let (data, cache) = base();
    for env in [None, Some(OsStr::new("/tmp/qa"))] {
        let d = choose_dirs(false, env, data.clone(), cache.clone());
        assert_eq!((d.data, d.cache, d.models), (data.clone(), cache.clone(), data.join("models")));
    }
}

#[test]
fn debug_runs_are_private_so_they_never_take_over_shared_machine_state() {
    assert!(private_data_run(true, false), "debug không biến: không nhận font request, không cài vào Adobe");
    assert!(private_data_run(true, true));
    assert!(private_data_run(false, true), "giữ hành vi cũ của release khi có biến");
    assert!(!private_data_run(false, false), "release bình thường không bị coi là cô lập");
}

/// Bản debug mang identifier riêng (`….dev`) để WebKit/LocalStorage và Logs không dùng chung với bản cài.
#[test]
fn debug_builds_get_their_own_identifier() {
    assert_eq!(dev_identifier("com.x.app"), "com.x.app.dev");
    assert_eq!(dev_identifier("com.x.app.dev"), "com.x.app.dev", "build bằng --config đã có .dev thì không nối thêm");
}

/// GUI (identifier `….dev`) và `app --mcp` (đọc identifier phát hành từ tauri.conf.json) phải ra CÙNG thư mục dữ liệu debug.
#[test]
fn debug_data_dir_is_the_same_with_or_without_the_dev_identifier() {
    let (data, cache) = base();
    let plain = choose_dirs(true, None, data, cache);
    let dev = choose_dirs(true, None, "/h/Library/Application Support/com.x.app.dev".into(), "/h/Library/Caches/com.x.app.dev".into());
    assert_eq!((dev.data, dev.cache, dev.models), (plain.data, plain.cache, plain.models));
}
