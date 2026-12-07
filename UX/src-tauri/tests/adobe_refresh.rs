//! Adobe Fonts: làm mới danh sách (bộ liệt kê giả, thư mục tạm; không đụng Creative Cloud).
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use app_lib::dto::events::ActivationEvent;
use app_lib::dto::tasks::{TaskKind, TaskOutcome, TaskState};
use app_lib::services::activation::NoActivation;
use app_lib::services::tasks::TaskSpec;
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
    st.gf.set_adobe_provider(Box::new(move || Some(src.lock().unwrap().clone())));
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
        Some(vec![font("Acumin")])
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

/// Chờ tới khi điều kiện đúng (tối đa 20 s).
fn wait(what: &str, f: impl Fn() -> bool) {
    let t = Instant::now();
    while !f() {
        assert!(t.elapsed() < Duration::from_secs(20), "hết giờ chờ: {what}");
        std::thread::sleep(Duration::from_millis(10));
    }
}

#[test]
fn bursts_of_requests_are_coalesced_and_spaced_after_the_previous_run_ends() {
    let (_d, st, _events) = setup();
    let calls = Arc::new(Mutex::new(Vec::<Instant>::new()));
    let c = calls.clone();
    st.gf.set_adobe_provider(Box::new(move || {
        c.lock().unwrap().push(Instant::now());
        Some(vec![])
    }));
    adobe_watch::request_refresh(&st);
    wait("lượt đầu", || !gf::adobe_state(&st).scanning);
    for _ in 0..20 {
        adobe_watch::request_refresh(&st);
    }
    wait("lượt dồn", || calls.lock().unwrap().len() == 2);
    std::thread::sleep(adobe_watch::MIN_GAP + Duration::from_millis(500));
    let v = calls.lock().unwrap().clone();
    assert_eq!(v.len(), 2, "20 yêu cầu dồn thành một lượt");
    assert!(v[1] - v[0] >= adobe_watch::MIN_GAP - Duration::from_millis(100));
}

#[test]
fn a_request_arriving_during_a_read_gets_one_more_run() {
    let (_d, st, _events) = setup();
    let n = Arc::new(AtomicUsize::new(0));
    let (go, gate) = mpsc::channel::<()>();
    let gate = Mutex::new(gate);
    let c = n.clone();
    st.gf.set_adobe_provider(Box::new(move || {
        // lượt đầu đứng chờ; trong lúc đó Creative Cloud bật thêm font
        if c.fetch_add(1, Ordering::SeqCst) == 0 {
            let _ = gate.lock().unwrap().recv_timeout(Duration::from_secs(20));
            Some(vec![])
        } else {
            Some(vec![font("Apotek")])
        }
    }));
    adobe_watch::request_refresh(&st);
    wait("lượt đầu bắt đầu", || n.load(Ordering::SeqCst) == 1);
    adobe_watch::request_refresh(&st);
    go.send(()).unwrap();
    wait("lượt cuối", || families(&st) == ["Apotek"]);
    assert_eq!(n.load(Ordering::SeqCst), 2);
}

#[test]
fn a_failed_read_keeps_the_old_list_and_announces_nothing() {
    let (_d, st, events) = setup();
    let fail = Arc::new(Mutex::new(false));
    let f = fail.clone();
    st.gf.set_adobe_provider(Box::new(move || (!*f.lock().unwrap()).then(|| vec![font("Acumin")])));
    gf::adobe_refresh(&st);
    *fail.lock().unwrap() = true;
    gf::adobe_refresh(&st);
    assert_eq!(families(&st), ["Acumin"]);
    assert_eq!(events.load(Ordering::SeqCst), 1);
    assert!(!gf::adobe_state(&st).scanning);
}

#[test]
fn a_panicking_read_does_not_leave_the_page_scanning_forever() {
    let (_d, st, _events) = setup();
    let first = Arc::new(AtomicUsize::new(0));
    let c = first.clone();
    st.gf.set_adobe_provider(Box::new(move || {
        assert!(c.fetch_add(1, Ordering::SeqCst) > 0, "lượt đầu panic");
        Some(vec![font("Acumin")])
    }));
    let s = st.clone();
    assert!(std::thread::spawn(move || gf::adobe_refresh(&s)).join().is_err());
    assert!(!gf::adobe_state(&st).scanning);
    gf::adobe_refresh(&st);
    assert_eq!(families(&st), ["Acumin"]);
}

#[test]
fn requests_wait_while_the_app_is_activating_fonts_then_read_once() {
    let (_d, st, _events) = setup();
    let n = Arc::new(AtomicUsize::new(0));
    let c = n.clone();
    st.gf.set_adobe_provider(Box::new(move || {
        c.fetch_add(1, Ordering::SeqCst);
        Some(vec![])
    }));
    let task = st.tasks.begin(None, TaskSpec::new(TaskKind::Activation, "task.activate"), TaskState::Running);
    for _ in 0..10 {
        adobe_watch::request_refresh(&st);
    }
    std::thread::sleep(Duration::from_millis(600));
    assert_eq!(n.load(Ordering::SeqCst), 0, "đang bật font thì chưa đọc");
    st.tasks.finish(&task, TaskOutcome::Done, None);
    wait("đọc sau khi xong", || n.load(Ordering::SeqCst) == 1);
}

#[test]
fn added_list_marks_apps_only_families_merges_installed_ones_and_fails_closed() {
    use app_lib::dto::gf::AdobeAvailabilityDto::{AdobeAppsOnly, Installed};
    let (_d, st, events) = setup();
    st.gf.set_adobe_provider(Box::new(|| Some(vec![font("Fake Sans")])));
    let only = |f: &str, s: &str| fontatlas_activate::AdobeAppsOnlyStyle { family: f.into(), style: s.into(), family_has_installed: false };
    let added = Arc::new(Mutex::new(Some(vec![only("Fake Sans", "Bold"), only("Fake Serif", "Italic"), only("Fake Serif", "Regular")])));
    let src = added.clone();
    st.gf.set_adobe_added_provider(Box::new(move || src.lock().unwrap().clone()));
    gf::adobe_refresh(&st);
    let got: Vec<_> = gf::adobe_state(&st).families.into_iter().map(|f| (f.family, f.availability, f.styles.len(), f.apps_only_styles.len())).collect();
    assert_eq!(got, [("Fake Sans".to_string(), Installed, 1, 1), ("Fake Serif".to_string(), AdobeAppsOnly, 0, 2)]);
    assert_eq!(events.load(Ordering::SeqCst), 1);
    gf::adobe_refresh(&st);
    assert_eq!(events.load(Ordering::SeqCst), 1);
    *added.lock().unwrap() = None; // file lạ/mất: chỉ còn font đã cài
    gf::adobe_refresh(&st);
    assert_eq!(families(&st), ["Fake Sans"]);
    assert_eq!(events.load(Ordering::SeqCst), 2);
}

#[test]
fn names_differing_only_in_case_spacing_or_unicode_form_merge_and_installed_styles_are_not_counted_twice() {
    let (_d, st, _) = setup();
    // "é" dạng tổ hợp ở CoreText, dạng dựng sẵn trong file
    st.gf.set_adobe_provider(Box::new(|| Some(vec![font("Cafe\u{301} Fake")])));
    let only = |f: &str, s: &str| fontatlas_activate::AdobeAppsOnlyStyle { family: f.into(), style: s.into(), family_has_installed: false };
    st.gf.set_adobe_added_provider(Box::new(move || Some(vec![only(" caf\u{e9}  FAKE ", "regular"), only("CAF\u{c9} Fake", "Bold")])));
    gf::adobe_refresh(&st);
    let got = gf::adobe_state(&st).families;
    assert_eq!(got.len(), 1, "{got:?}");
    assert_eq!((got[0].family.as_str(), got[0].styles.len(), got[0].apps_only_styles.as_slice()), ("Cafe\u{301} Fake", 1, &["Bold".to_string()][..]));
}

#[test]
fn apps_only_list_is_still_read_when_the_installed_listing_fails() {
    let (_d, st, events) = setup();
    st.gf.set_adobe_provider(Box::new(|| None));
    st.gf.set_adobe_added_provider(Box::new(|| Some(vec![fontatlas_activate::AdobeAppsOnlyStyle { family: "Fake Serif".into(), style: "Italic".into(), family_has_installed: false }])));
    gf::adobe_set(&st, vec![font("Kept Fake")]);
    gf::adobe_refresh(&st);
    assert_eq!(families(&st), ["Fake Serif", "Kept Fake"]);
    assert_eq!(events.load(Ordering::SeqCst), 1);
}
