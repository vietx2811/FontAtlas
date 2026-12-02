//! Tải một file: nguồn chính + dự phòng + backoff + kiểm sha256 + song song, với máy chủ giả (không mạng thật).

use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use fontatlas_gfonts::fetch::{FetchError, Fetcher};
use fontatlas_gfonts::install::{self, InstallError, Installer};
use fontatlas_gfonts::{FileEntry, Family, Style};
use sha2::{Digest, Sha256};

const COMMIT: &str = "47d54ca1ebb14fd864695f1d39dc734f39017c33";

#[derive(Clone, Copy, PartialEq, Debug)]
enum B {
    Ok,
    Status(u16),
    FlippedByte,
}

struct Mock {
    base: String,
    behave: Arc<Mutex<[B; 2]>>, // [chính (/raw), dự phòng (/cdn@)]
    hits: [Arc<AtomicUsize>; 2],
    delay_ms: Arc<AtomicUsize>,
    inflight: Arc<AtomicUsize>,
    max_inflight: Arc<AtomicUsize>,
    body: Arc<Mutex<Vec<u8>>>,
}

fn sha(b: &[u8]) -> String {
    Sha256::digest(b).iter().map(|x| format!("{x:02x}")).collect()
}

fn mock() -> Mock {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let base = format!("http://127.0.0.1:{}", server.server_addr().to_ip().unwrap().port());
    let m = Mock {
        base,
        behave: Arc::new(Mutex::new([B::Ok, B::Ok])),
        hits: [Arc::default(), Arc::default()],
        delay_ms: Arc::default(),
        inflight: Arc::default(),
        max_inflight: Arc::default(),
        body: Arc::new(Mutex::new(b"the-font-bytes".to_vec())),
    };
    let (behave, hits, delay, infl, maxi, body) = (m.behave.clone(), m.hits.clone(), m.delay_ms.clone(), m.inflight.clone(), m.max_inflight.clone(), m.body.clone());
    std::thread::spawn(move || {
        for req in server.incoming_requests() {
            let (behave, hits, delay, infl, maxi, body) = (behave.clone(), hits.clone(), delay.clone(), infl.clone(), maxi.clone(), body.clone());
            // mỗi yêu cầu một luồng: đo được số yêu cầu đồng thời
            std::thread::spawn(move || {
                let src = if req.url().starts_with("/raw/") { 0 } else { 1 };
                hits[src].fetch_add(1, Ordering::SeqCst);
                let now = infl.fetch_add(1, Ordering::SeqCst) + 1;
                maxi.fetch_max(now, Ordering::SeqCst);
                std::thread::sleep(Duration::from_millis(delay.load(Ordering::SeqCst) as u64));
                let b = behave.lock().unwrap()[src];
                let mut data = body.lock().unwrap().clone();
                let _ = match b {
                    B::Ok => req.respond(tiny_http::Response::from_data(data)),
                    B::Status(c) => req.respond(tiny_http::Response::empty(c)),
                    B::FlippedByte => {
                        data[0] ^= 1;
                        req.respond(tiny_http::Response::from_data(data))
                    }
                };
                infl.fetch_sub(1, Ordering::SeqCst);
            });
        }
    });
    m
}

fn entry(body: &[u8]) -> FileEntry {
    FileEntry { path: "ofl/x/X[wght].ttf".into(), sha256: sha(body), size: body.len() as u64, version: None, blob_id: None }
}

fn fetcher(m: &Mock, fallback: bool) -> Fetcher {
    let mut f = Fetcher::new(fontatlas_gfonts::http::client(true).unwrap(), &format!("{}/raw", m.base), fallback.then(|| format!("{}/cdn@", m.base)).as_deref(), true);
    f.backoff = [Duration::from_millis(5), Duration::from_millis(5)];
    f
}

fn rt() -> tokio::runtime::Runtime {
    tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap()
}

fn names(d: &Path) -> Vec<String> {
    let mut v: Vec<_> = std::fs::read_dir(d).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    v.sort();
    v
}

fn run(m: &Mock, fallback: bool, dir: &Path) -> Result<(), FetchError> {
    let e = entry(&m.body.lock().unwrap());
    rt().block_on(fetcher(m, fallback).fetch_to(COMMIT, &e, &dir.join("out.ttf"), &AtomicBool::new(false)))
}

#[test]
fn primary_ok_never_touches_the_fallback_and_leaves_no_part_file() {
    let m = mock();
    let d = tempfile::tempdir().unwrap();
    run(&m, true, d.path()).unwrap();
    assert_eq!((m.hits[0].load(Ordering::SeqCst), m.hits[1].load(Ordering::SeqCst)), (1, 0));
    assert_eq!(names(d.path()), ["out.ttf"]);
    assert_eq!(std::fs::read(d.path().join("out.ttf")).unwrap(), b"the-font-bytes");
}

#[test]
fn server_errors_wrong_bytes_and_404_fall_back_to_the_second_source() {
    for primary in [B::Status(503), B::Status(429), B::Status(404), B::FlippedByte] {
        let m = mock();
        m.behave.lock().unwrap()[0] = primary;
        let d = tempfile::tempdir().unwrap();
        run(&m, true, d.path()).unwrap_or_else(|e| panic!("{primary:?}: {e}"));
        assert_eq!((m.hits[0].load(Ordering::SeqCst), m.hits[1].load(Ordering::SeqCst)), (1, 1), "{primary:?}");
        assert_eq!(names(d.path()), ["out.ttf"]);
    }
}

#[test]
fn both_sources_failing_retries_primary_then_fallback_with_backoff_and_reports_the_last_error() {
    let m = mock();
    *m.behave.lock().unwrap() = [B::Status(429), B::Status(503)];
    let d = tempfile::tempdir().unwrap();
    let e = run(&m, true, d.path()).unwrap_err();
    assert!(matches!(e, FetchError::Offline(_)), "{e:?}");
    assert_eq!((m.hits[0].load(Ordering::SeqCst), m.hits[1].load(Ordering::SeqCst)), (2, 2), "chính, dự phòng, chính, dự phòng");
    assert!(names(d.path()).is_empty());
    // không có dự phòng: ba lần ở nguồn chính
    let m = mock();
    *m.behave.lock().unwrap() = [B::Status(503), B::Ok];
    assert!(run(&m, false, d.path()).is_err());
    assert_eq!((m.hits[0].load(Ordering::SeqCst), m.hits[1].load(Ordering::SeqCst)), (3, 0));
}

#[test]
fn wrong_bytes_everywhere_is_a_sha_mismatch_and_leaves_nothing() {
    let m = mock();
    *m.behave.lock().unwrap() = [B::FlippedByte, B::FlippedByte];
    let d = tempfile::tempdir().unwrap();
    assert_eq!(run(&m, true, d.path()).unwrap_err(), FetchError::ShaMismatch);
    assert!(names(d.path()).is_empty());
}

#[test]
fn a_transient_failure_then_success_on_the_retry_of_the_primary() {
    let m = mock();
    *m.behave.lock().unwrap() = [B::Status(503), B::Status(503)];
    let d = tempfile::tempdir().unwrap();
    let flip = m.behave.clone();
    // sau ~30 ms nguồn chính hồi phục: lần thử thứ 3 (chính) thành công
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(1));
        flip.lock().unwrap()[0] = B::Ok;
    });
    let e = entry(b"the-font-bytes");
    let mut f = fetcher(&m, true);
    f.backoff = [Duration::from_millis(80), Duration::from_millis(80)];
    rt().block_on(f.fetch_to(COMMIT, &e, &d.path().join("out.ttf"), &AtomicBool::new(false))).unwrap();
    assert!(d.path().join("out.ttf").is_file());
}

#[test]
fn cancel_stops_before_the_network_and_cleans_up() {
    let m = mock();
    let d = tempfile::tempdir().unwrap();
    let e = entry(b"the-font-bytes");
    let r = rt().block_on(fetcher(&m, true).fetch_to(COMMIT, &e, &d.path().join("out.ttf"), &AtomicBool::new(true)));
    assert_eq!(r.unwrap_err(), FetchError::Cancelled);
    assert!(names(d.path()).is_empty());
}

fn family(m: &Mock, n: usize) -> Family {
    let body = m.body.lock().unwrap().clone();
    let mut files = Vec::new();
    let mut styles = Vec::new();
    for i in 0..n {
        let path = format!("ofl/x/X{i}.ttf");
        files.push(FileEntry { path: path.clone(), sha256: sha(&body), size: body.len() as u64, version: None, blob_id: None });
        styles.push(Style { style: "normal".into(), weight: 400, post_script_name: format!("X{i}"), full_name: format!("X{i}"), file: path });
    }
    Family { family: "X".into(), dir: "ofl/x".into(), category: "SANS_SERIF".into(), designers: vec![], license: "OFL".into(), date_added: None, axes: vec![], subsets: vec![], vietnamese: false, styles, files, license_file: None }
}

#[test]
fn a_family_downloads_up_to_three_files_at_once_and_is_much_faster_than_one_by_one() {
    let m = mock();
    m.delay_ms.store(250, Ordering::SeqCst);
    let fam = family(&m, 6);
    let managed = tempfile::tempdir().unwrap();
    let ins = Installer { fetcher: fetcher(&m, true) };
    let t = Instant::now();
    let staged = rt().block_on(ins.download(&fam, COMMIT, managed.path(), 1, &|_, _| {}, &AtomicBool::new(false))).unwrap();
    let took = t.elapsed();
    assert_eq!(m.max_inflight.load(Ordering::SeqCst), 3);
    // 6 file × 250 ms: tuần tự ≥ 1500 ms; 3 một lúc ≈ 500 ms
    assert!(took < Duration::from_millis(1100), "{took:?}");
    install::commit(staged, managed.path()).unwrap();
    assert_eq!(names(&managed.path().join("X")).len(), 7);
}

#[test]
fn install_falls_back_per_file_and_still_verifies_everything() {
    let m = mock();
    *m.behave.lock().unwrap() = [B::Status(503), B::Ok];
    let fam = family(&m, 2);
    let managed = tempfile::tempdir().unwrap();
    let ins = Installer { fetcher: fetcher(&m, true) };
    let staged = rt().block_on(ins.download(&fam, COMMIT, managed.path(), 1, &|_, _| {}, &AtomicBool::new(false))).unwrap();
    assert!(staged.provenance.files.iter().all(|f| f.url.contains("/raw/")), "provenance ghi nguồn chính (URL gốc của danh mục)");
    // cả hai nguồn sai byte → cả họ bị bỏ
    *m.behave.lock().unwrap() = [B::FlippedByte, B::FlippedByte];
    let managed2 = tempfile::tempdir().unwrap();
    let e = rt().block_on(ins.download(&fam, COMMIT, managed2.path(), 1, &|_, _| {}, &AtomicBool::new(false))).unwrap_err();
    assert!(matches!(e, InstallError::ShaMismatch(_)));
    assert!(names(managed2.path()).is_empty());
}
