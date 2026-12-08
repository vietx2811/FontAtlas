//! Cache xem trước: giữ trần dung lượng theo lần dùng gần nhất, không xoá file đang tải dở, và bỏ được lượt tải đang treo.

use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use fontatlas_gfonts::fetch::{FetchError, Fetcher};
use fontatlas_gfonts::preview;
use fontatlas_gfonts::FileEntry;

fn file(dir: &Path, name: &str, len: usize, age: Duration) {
    let p = dir.join(name);
    fs::write(&p, vec![0u8; len]).unwrap();
    fs::File::options().append(true).open(&p).unwrap().set_modified(SystemTime::now() - age).unwrap();
}

#[test]
fn least_recently_used_goes_first_and_a_hit_counts_as_use() {
    let d = tempfile::tempdir().unwrap();
    file(d.path(), "old.ttf", 100, Duration::from_secs(300));
    file(d.path(), "mid.ttf", 100, Duration::from_secs(200));
    file(d.path(), "new.ttf", 100, Duration::from_secs(100));
    preview::touch(&d.path().join("old.ttf"));
    preview::prune(d.path(), 200);
    assert!(d.path().join("old.ttf").exists(), "vừa dùng lại thì giữ");
    assert!(!d.path().join("mid.ttf").exists());
    assert!(d.path().join("new.ttf").exists());
}

#[test]
fn a_download_in_progress_survives_pruning_but_not_clearing() {
    let d = tempfile::tempdir().unwrap();
    file(d.path(), "a.part", 100, Duration::ZERO);
    file(d.path(), "dead.part", 100, Duration::from_secs(2 * 3600));
    file(d.path(), "a.ttf", 100, Duration::from_secs(10));
    preview::prune(d.path(), 10);
    assert!(d.path().join("a.part").exists(), "lượt khác đang ghi");
    assert!(!d.path().join("dead.part").exists());
    assert!(!d.path().join("a.ttf").exists());
    preview::clear(d.path());
    assert!(!d.path().join("a.part").exists());
}

#[test]
fn cancelling_abandons_a_server_that_never_answers() {
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", server.local_addr().unwrap());
    let d = tempfile::tempdir().unwrap();
    let f = Fetcher::new(reqwest::Client::new(), &base, None, true);
    let e = FileEntry { path: "ofl/x/X.ttf".into(), sha256: "a".repeat(64), size: 10, version: None, blob_id: None };
    let cancel = Arc::new(AtomicBool::new(false));
    let c = cancel.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(150));
        c.store(true, Ordering::SeqCst);
    });
    let t = Instant::now();
    let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
    let r = rt.block_on(preview::fetch_one_abortable(&f, "abc", &e, d.path(), &cancel));
    assert!(matches!(r, Err(FetchError::Cancelled)), "{r:?}");
    assert!(t.elapsed() < Duration::from_secs(5));
    assert_eq!(fs::read_dir(d.path()).unwrap().count(), 0, "không để lại file dở");
}
