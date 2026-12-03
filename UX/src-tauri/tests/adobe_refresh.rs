//! Adobe Fonts: làm mới danh sách (bộ liệt kê giả, thư mục tạm; không đụng Creative Cloud).
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use app_lib::dto::events::ActivationEvent;
use app_lib::services::activation::NoActivation;
use app_lib::services::{adobe_watch, gf};
use app_lib::state::{AppDirs, AppState};

fn font(family: &str) -> gf::AdobeFont {
    gf::AdobeFont { postscript_name: format!("{family}-Regular"), family: family.into(), style: "Regular".into() }
}

fn setup() -> (tempfile::TempDir, Arc<AppState>, Arc<AtomicUsize>) {
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    let events = Arc::new(AtomicUsize::new(0));
    let n = events.clone();
    st.hubs.activation.subscribe(Box::new(move |e| {
        if matches!(e, ActivationEvent::AdobeChanged) {
            n.fetch_add(1, Ordering::SeqCst);
        }
    }));
    (d, st, events)
}

fn families(st: &AppState) -> Vec<String> {
    gf::adobe_state(st).families.into_iter().map(|f| f.family).collect()
}

#[test]
fn font_activated_after_boot_appears_on_the_next_refresh_and_announces_only_changes() {
    let (_d, st, events) = setup();
    let cc = Arc::new(Mutex::new(vec![font("Acumin")]));
    let src = cc.clone();
    st.gf.set_adobe_provider(Box::new(move || src.lock().unwrap().clone()));
    gf::adobe_refresh(&st); // lượt lúc mở app
    assert_eq!((families(&st), events.load(Ordering::SeqCst)), (vec!["Acumin".to_string()], 1));
    gf::adobe_refresh(&st);
    assert_eq!(events.load(Ordering::SeqCst), 1, "không đổi thì không phát");
    cc.lock().unwrap().push(font("Proxima Nova")); // người dùng bật thêm trong Creative Cloud
    gf::adobe_refresh(&st);
    assert_eq!(families(&st), ["Acumin", "Proxima Nova"]);
    assert_eq!(events.load(Ordering::SeqCst), 2);
    cc.lock().unwrap().clear();
    gf::adobe_refresh(&st);
    assert!(families(&st).is_empty());
    assert_eq!(events.load(Ordering::SeqCst), 3);
}

#[test]
fn page_opened_before_the_first_read_sees_scanning_then_gets_an_event() {
    let (_d, st, events) = setup();
    assert!(gf::adobe_state(&st).scanning, "chưa đọc lượt nào");
    let (go, wait) = mpsc::channel::<()>();
    let wait = Mutex::new(wait);
    st.gf.set_adobe_provider(Box::new(move || {
        let _ = wait.lock().unwrap().recv_timeout(Duration::from_secs(20));
        vec![font("Acumin")]
    }));
    gf::adobe_refresh_in_background(&st);
    std::thread::sleep(Duration::from_millis(100));
    let s = gf::adobe_state(&st);
    assert!(s.scanning && s.families.is_empty());
    go.send(()).unwrap();
    let t = Instant::now();
    while events.load(Ordering::SeqCst) == 0 && t.elapsed() < Duration::from_secs(10) {
        std::thread::sleep(Duration::from_millis(10));
    }
    assert_eq!(events.load(Ordering::SeqCst), 1);
    let s = gf::adobe_state(&st);
    assert!(!s.scanning, "cờ phải hạ trước khi phát sự kiện");
    assert_eq!(s.families.len(), 1);
}

#[test]
fn bursts_of_requests_are_coalesced_at_least_two_seconds_apart_without_losing_the_last_one() {
    let (_d, st, _events) = setup();
    let calls = Arc::new(Mutex::new(Vec::<Instant>::new()));
    let c = calls.clone();
    st.gf.set_adobe_provider(Box::new(move || {
        c.lock().unwrap().push(Instant::now());
        vec![]
    }));
    adobe_watch::request_refresh(&st);
    std::thread::sleep(Duration::from_millis(200));
    for _ in 0..20 {
        adobe_watch::request_refresh(&st);
    }
    std::thread::sleep(adobe_watch::MIN_GAP + Duration::from_millis(600));
    let v = calls.lock().unwrap().clone();
    assert_eq!(v.len(), 2, "một lượt ngay, 20 yêu cầu dồn thành một lượt sau");
    assert!(v[1] - v[0] >= adobe_watch::MIN_GAP);
}
