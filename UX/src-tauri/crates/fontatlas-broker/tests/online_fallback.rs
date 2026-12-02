//! Font thư viện không có: nguồn trực tuyến nhận tải ngầm → `fetching` (không chặn, không đoán), còn lại giữ nguyên `missing`.
mod common;
use common::*;
use fontatlas_broker::{EnsureRequest, FontReq, FontStatus, OnlineFallback, ensure_in_library_with};
use fontatlas_store::AutoApp;
use std::sync::Mutex;

struct Fake {
    accept: Vec<&'static str>,
    seen: Mutex<Vec<Vec<String>>>,
}
impl OnlineFallback for Fake {
    fn fetch_in_background(&self, _: AutoApp, _: Option<&str>, missing: &[FontReq]) -> Vec<bool> {
        self.seen.lock().unwrap().push(missing.iter().map(|m| m.family.clone().or(m.ps.clone()).unwrap()).collect());
        missing.iter().map(|m| self.accept.contains(&m.family.as_deref().unwrap_or(""))).collect()
    }
}
fn fam(f: &str, miss: Option<bool>) -> FontReq {
    FontReq { family: Some(f.into()), style: Some("Regular".into()), miss, ..Default::default() }
}
fn req(fonts: Vec<FontReq>) -> EnsureRequest {
    EnsureRequest { v: 1, app: "illustrator".into(), doc: Some("a.ai".into()), retry: None, fonts }
}

#[test]
fn missing_font_on_google_becomes_fetching_and_is_logged() {
    let (_e, b) = backend(&[LIBRE]);
    let on = Fake { accept: vec!["Inter"], seen: Mutex::default() };
    let r = ensure_in_library_with(&b.service, &b.store, &req(vec![fam("Inter", None), fam("Proxima Nova", None)]), Some(&on)).unwrap();
    assert_eq!(r.results[0].status, FontStatus::Fetching);
    assert_eq!(r.results[1].status, FontStatus::Missing, "không có trên Google → vẫn missing");
    assert!(!FontStatus::Fetching.usable());
    assert_eq!(r.missing.len(), 2, "chưa dùng được cho tới khi tải xong");
    let log = b.store.lock().unwrap().recent_auto_log(10).unwrap();
    assert!(log.iter().any(|l| l.outcome == "fetching" && l.requested.contains("Inter")));
}

#[test]
fn only_fonts_the_app_reported_missing_are_offered() {
    let (_e, b) = backend(&[LIBRE]);
    let on = Fake { accept: vec!["Inter", "Roboto"], seen: Mutex::default() };
    let r = ensure_in_library_with(&b.service, &b.store, &req(vec![fam("Inter", Some(false)), fam("Roboto", Some(true))]), Some(&on)).unwrap();
    assert_eq!(r.results[0].status, FontStatus::Missing, "app thấy font này rồi (miss=false): không tải");
    assert_eq!(r.results[1].status, FontStatus::Fetching);
    assert_eq!(*on.seen.lock().unwrap(), vec![vec!["Roboto".to_string()]]);
}

#[test]
fn library_hits_and_internal_names_never_reach_online() {
    let (_e, b) = backend(&[LIBRE]);
    let on = Fake { accept: vec!["Libre Baskerville"], seen: Mutex::default() };
    let hit = FontReq { ps: Some(LIBRE_PS.into()), ..Default::default() };
    let r = ensure_in_library_with(&b.service, &b.store, &req(vec![hit, fam(".AppleSystemUIFont", None)]), Some(&on)).unwrap();
    assert_eq!(r.results[0].status, FontStatus::Activated);
    assert!(on.seen.lock().unwrap().is_empty(), "không gọi hook khi không có font thiếu thật");
}

#[test]
fn without_online_nothing_changes() {
    let (_e, b) = backend(&[LIBRE]);
    let r = ensure_in_library_with(&b.service, &b.store, &req(vec![fam("Inter", None)]), None).unwrap();
    assert_eq!(r.results[0].status, FontStatus::Missing);
}

#[test]
fn requests_without_a_document_never_trigger_downloads() {
    let (_e, b) = backend(&[LIBRE]);
    let on = Fake { accept: vec!["Inter"], seen: Mutex::default() };
    let mut r = req(vec![fam("Inter", None)]);
    r.doc = None;
    let res = ensure_in_library_with(&b.service, &b.store, &r, Some(&on)).unwrap();
    assert_eq!(res.results[0].status, FontStatus::Missing, "font request hệ thống không kèm tài liệu: không tải");
    assert!(on.seen.lock().unwrap().is_empty());
}

#[test]
fn retry_number_is_visible_in_the_auto_log() {
    let (_e, b) = backend(&[LIBRE]);
    let mut r = req(vec![fam("Inter", None)]);
    r.retry = Some(3);
    ensure_in_library_with(&b.service, &b.store, &r, None).unwrap();
    let log = b.store.lock().unwrap().recent_auto_log(10).unwrap();
    assert!(log.iter().any(|l| l.requested.contains("↻3")), "{log:?}");
    let mut bad = req(vec![]);
    bad.retry = Some(1000);
    assert!(ensure_in_library_with(&b.service, &b.store, &bad, None).is_err());
}
