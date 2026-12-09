//! Thông báo macOS: chỉ khi app không ở trước; chữ được cắt gọn; lỗi của hệ thống không làm hỏng lệnh gọi.
use std::cell::RefCell;

use app_lib::services::notify::{notify_with, MAX_BODY, MAX_TITLE};

fn run(focused: Option<bool>, qa: bool, title: &str, body: &str) -> (bool, Vec<(String, String)>) {
    let shown = RefCell::new(Vec::new());
    let did = notify_with(title, body, focused, qa, &|t, b| {
        shown.borrow_mut().push((t.to_string(), b.to_string()));
        Ok(())
    })
    .unwrap();
    (did, shown.into_inner())
}

#[test]
fn shows_only_when_the_app_is_not_in_front() {
    assert_eq!(run(Some(false), false, "Quét xong", "+128 kiểu"), (true, vec![("Quét xong".into(), "+128 kiểu".into())]));
    assert_eq!(run(Some(true), false, "Quét xong", "x"), (false, vec![]), "đang ở trước: không báo");
    assert!(run(None, false, "Quét xong", "x").0, "không biết cửa sổ (chưa dựng): báo, vì người dùng không thấy app");
}

#[test]
fn qa_runs_never_raise_real_notifications() {
    assert_eq!(run(Some(false), true, "t", "b"), (false, vec![]));
}

#[test]
fn clips_long_text_on_char_boundaries() {
    let long_title = "Đ".repeat(MAX_TITLE + 20);
    let long_body = "ễ".repeat(MAX_BODY + 20);
    let (_, shown) = run(Some(false), false, &long_title, &long_body);
    let (t, b) = &shown[0];
    assert_eq!(t.chars().count(), MAX_TITLE);
    assert!(t.ends_with('…'));
    assert_eq!(b.chars().count(), MAX_BODY);
    assert!(b.ends_with('…'));
}

#[test]
fn empty_title_is_not_shown_and_system_errors_surface_as_errors() {
    assert_eq!(run(Some(false), false, "   ", "b"), (false, vec![]));
    let err = notify_with("t", "b", Some(false), false, &|_, _| Err("bị chặn".into())).unwrap_err();
    assert!(format!("{err:?}").contains("bị chặn"));
}

#[test]
fn qa_env_var_exists_only_in_debug_builds() {
    let src = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/src/commands.rs")).unwrap();
    let at = src.find("FONTATLAS_QA_SCRIPT").expect("lệnh system_notify đọc cờ QA");
    let before = &src[..at];
    let attr = before.rfind("#[cfg(").expect("có cfg trước dòng đọc cờ QA");
    assert!(before[attr..].starts_with("#[cfg(debug_assertions)]"), "cờ QA phải nằm sau #[cfg(debug_assertions)], không phải kiểm lúc chạy");
    assert_eq!(src.matches("FONTATLAS_QA_SCRIPT").count(), 1);
}
