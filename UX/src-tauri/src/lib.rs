//! FontAtlas: lớp lệnh Tauri mỏng trên các crate `fontatlas-*`.
pub mod bindings;
pub mod boot_trace;
pub mod commands;
pub mod dto;
pub mod error;
pub mod hub;
pub mod index_bundle;
pub mod mcp;
pub mod services;
pub mod signals;
pub mod state;
pub mod glass;
pub mod trash;

use tauri::Manager;

use crate::services::activation::platform_api;
use crate::state::{AppDirs, AppState, choose_dirs};

/// Thư mục dữ liệu. Bản debug: `FONTATLAS_DATA_DIR` (test, smoke), không có thì thư mục hậu tố `-dev`; không bao giờ dữ liệu của bản phát hành.
fn resolve_dirs(app: &tauri::AppHandle) -> Result<AppDirs, tauri::Error> {
    let env = std::env::var_os("FONTATLAS_DATA_DIR");
    Ok(choose_dirs(cfg!(debug_assertions), env.as_deref(), app.path().app_data_dir()?, app.path().app_cache_dir()?))
}

/// Nhật ký. Bản debug ghi tệp riêng (`fontatlas-dev.log`) để không trộn vào nhật ký của bản phát hành.
fn log_plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    let b = tauri_plugin_log::Builder::new();
    #[cfg(debug_assertions)]
    let b = {
        use tauri_plugin_log::{Target, TargetKind};
        b.clear_targets().targets([Target::new(TargetKind::Stdout), Target::new(TargetKind::LogDir { file_name: Some("fontatlas-dev".into()) })])
    };
    b.build()
}

/// Xử lý yêu cầu scheme trong `spawn_blocking` (đọc file, vẽ PNG, SQLite).
fn scheme(app: &tauri::AppHandle, request: tauri::http::Request<Vec<u8>>, responder: tauri::UriSchemeResponder, font: bool) {
    let uri = request.uri().to_string();
    let origin = request.headers().get("origin").and_then(|v| v.to_str().ok()).map(String::from);
    let state = app.try_state::<std::sync::Arc<AppState>>().map(|s| s.inner().clone());
    tauri::async_runtime::spawn_blocking(move || {
        let http = match state {
            Some(st) if font => crate::services::preview::serve_font(&st, &uri, origin.as_deref()),
            Some(st) => crate::services::preview::serve_preview(&st, &uri, origin.as_deref()),
            None => fontatlas_preview::PreviewHttp {
                status: 503,
                content_type: "text/plain",
                cache_control: "no-store",
                allow_origin: None,
                vary: "Origin",
                extra: Vec::new(),
                body: b"store_unavailable".to_vec(),
            },
        };
        responder.respond(crate::services::preview::to_http(http));
    });
}

/// QA bản debug: sự kiện `qa-snap` (payload = tên) → ảnh TIFF của webview vào FONTATLAS_DATA_DIR.
/// Dùng `WKWebView.takeSnapshot`, chỉ chụp nội dung của chính app.
#[cfg(all(debug_assertions, target_os = "macos"))]
mod qa_snapshot {
    use tauri::{Listener, Manager};

    pub fn listen(app: &tauri::AppHandle) {
        // Cửa sổ QA bị che khi người dùng đang làm việc: App Nap hãm timer JS, kịch bản
        // dừng giữa chừng (từng treo ở bước dark-snapshots). Giữ app thức trong suốt lượt QA.
        {
            use objc2_foundation::{NSActivityOptions, NSProcessInfo, NSString};
            let token = NSProcessInfo::processInfo().beginActivityWithOptions_reason(
                NSActivityOptions::UserInitiated | NSActivityOptions::LatencyCritical,
                &NSString::from_str("FontAtlas QA"),
            );
            std::mem::forget(token);
        }
        // App Nap chỉ giữ tiến trình app; nội dung web chạy ở tiến trình WebContent riêng và
        // bị WebKit hãm/treo timer khi cửa sổ bị che. Tắt hãm cho webview QA (macOS 14+).
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.with_webview(|wv| unsafe {
                let wk: &objc2_web_kit::WKWebView = &*(wv.inner() as *const objc2_web_kit::WKWebView);
                wk.configuration()
                    .preferences()
                    .setInactiveSchedulingPolicy(objc2_web_kit::WKInactiveSchedulingPolicy::None);
            });
        }
        let Some(dir) = std::env::var_os("FONTATLAS_DATA_DIR") else { return };
        let dir = std::path::PathBuf::from(dir);
        // QA kích hoạt lại cửa sổ trước khi thử lại một bước hỏng do mất focus/bị che (main_flows.js, focusStep).
        let h_front = app.clone();
        app.listen("qa-activate", move |_| {
            if let Some(w) = h_front.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        });
        let h = app.clone();
        app.listen("qa-snap", move |ev| {
            let name: String = serde_json::from_str(ev.payload()).unwrap_or_else(|_| "snap".into());
            let name: String = name.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
            let path = dir.join(format!("snap-{name}.tiff"));
            let Some(w) = h.get_webview_window("main") else { return };
            let _ = w.with_webview(move |wv| unsafe {
                let wk: &objc2_web_kit::WKWebView = &*(wv.inner() as *const objc2_web_kit::WKWebView);
                let block = block2::RcBlock::new(move |img: *mut objc2_app_kit::NSImage, _e: *mut objc2_foundation::NSError| {
                    if let Some(img) = img.as_ref()
                        && let Some(data) = img.TIFFRepresentation()
                    {
                        let _ = std::fs::write(&path, data.to_vec());
                    }
                });
                wk.takeSnapshotWithConfiguration_completionHandler(None, &block);
            });
        });
    }
}

#[cfg(debug_assertions)]
mod qa {
    use std::sync::OnceLock;
    use std::sync::atomic::{AtomicBool, Ordering};
    pub static SCRIPT: OnceLock<String> = OnceLock::new();
    pub static PAGE_LOADED: AtomicBool = AtomicBool::new(false);
    static RAN: AtomicBool = AtomicBool::new(false);
    /// Chạy script QA đúng một lần, khi đã có script và trang đã load.
    /// `eval` lỗi (webview chưa sẵn sàng) thì ghi log và thử lại một lần; vẫn lỗi thì thả cờ để lần trang tải xong sau thử tiếp.
    pub fn run_if_ready<R: tauri::Runtime>(w: &tauri::WebviewWindow<R>) {
        if !PAGE_LOADED.load(Ordering::SeqCst) {
            return;
        }
        if let Some(js) = SCRIPT.get()
            && !RAN.swap(true, Ordering::SeqCst)
        {
            let w = w.clone();
            std::thread::spawn(move || {
                let ok = run_with_retry(|| w.eval(js).map_err(|e| e.to_string()), std::time::Duration::from_secs(1), |m| log::warn!("{m}"));
                if !ok {
                    RAN.store(false, Ordering::SeqCst);
                }
            });
        }
    }

    /// Hai lần thử; mỗi lần lỗi đều được ghi lại. Trả về true nếu một lần thành công.
    pub(crate) fn run_with_retry(mut eval: impl FnMut() -> Result<(), String>, wait: std::time::Duration, log: impl Fn(&str)) -> bool {
        for attempt in 1..=2 {
            match eval() {
                Ok(()) => return true,
                Err(e) => {
                    log(&format!("QA: eval script lần {attempt} lỗi: {e}"));
                    if attempt == 1 {
                        std::thread::sleep(wait);
                    }
                }
            }
        }
        false
    }

    #[cfg(test)]
    mod tests {
        use super::run_with_retry;
        use std::cell::{Cell, RefCell};
        use std::time::Duration;

        #[test]
        fn a_failed_eval_is_logged_and_retried_once() {
            let calls = Cell::new(0);
            let logs = RefCell::new(Vec::new());
            let ok = run_with_retry(
                || {
                    calls.set(calls.get() + 1);
                    if calls.get() == 1 { Err("webview chưa sẵn sàng".into()) } else { Ok(()) }
                },
                Duration::ZERO,
                |m| logs.borrow_mut().push(m.to_string()),
            );
            assert!(ok);
            assert_eq!(calls.get(), 2);
            assert_eq!(logs.borrow().len(), 1);
            assert!(logs.borrow()[0].contains("webview chưa sẵn sàng"), "lỗi gốc phải có trong log");
        }

        #[test]
        fn two_failures_give_up_and_report_both() {
            let logs = RefCell::new(Vec::new());
            assert!(!run_with_retry(|| Err("x".into()), Duration::ZERO, |m| logs.borrow_mut().push(m.to_string())));
            assert_eq!(logs.borrow().len(), 2);
        }

        #[test]
        fn a_working_eval_runs_once_without_logging() {
            let calls = Cell::new(0);
            assert!(run_with_retry(|| { calls.set(calls.get() + 1); Ok(()) }, Duration::ZERO, |_| panic!("không được log")));
            assert_eq!(calls.get(), 1);
        }
    }
}

pub fn run() {
    boot_trace::start();
    #[allow(unused_mut)]
    let mut context = tauri::generate_context!();
    // Lưới an toàn cho bản debug dựng không kèm tauri.dev.conf.json (vd. gõ tay `cargo tauri dev`): thư mục Tauri vẫn theo identifier dev.
    // WebKit thì theo Info.plist của bundle, nên script build vẫn phải truyền --config (tools/ci/test_dev_identifier.sh).
    #[cfg(debug_assertions)]
    {
        let id = crate::state::dev_identifier(&context.config().identifier);
        context.config_mut().identifier = id;
    }
    tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol(fontatlas_preview::PREVIEW_SCHEME, |ctx, request, responder| {
            scheme(ctx.app_handle(), request, responder, false)
        })
        .register_asynchronous_uri_scheme_protocol(fontatlas_preview::FONT_SCHEME, |ctx, request, responder| {
            scheme(ctx.app_handle(), request, responder, true)
        })
        .plugin(log_plugin())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        // chỉ lệnh Rust `system_notify` dùng plugin này; webview không được cấp quyền nào của nó (capabilities không đổi)
        .plugin(tauri_plugin_notification::init())
        // chỉ lệnh Rust của app dùng plugin này; webview không được cấp quyền nào của nó
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            // giờ tường để đối chiếu với lúc bấm mở app (phần trước `run()` không đo được từ trong tiến trình)
            let unix = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
            boot_trace::mark(&format!("setup vào (cửa sổ đã tạo) unix_ms={unix}"));
            let dirs = resolve_dirs(app.handle())?;
            let state = AppState::new(dirs, platform_api());
            app.manage(state.clone());
            crate::signals::install();
            crate::signals::watch(app.handle().clone());
            crate::glass::init(app.handle());
            state.system_hooks.store(true, std::sync::atomic::Ordering::SeqCst);
            state.cloud_watch.enable_real_watchers(); // AppState::new mặc định KHÔNG dựng watcher (test); app thật bật tại đây
            // kênh cho `app --mcp` bật/tắt font (socket 0600 trong thư mục dữ liệu); toast "Hoàn tác" ở giao diện nghe sự kiện này
            {
                use tauri::Emitter;
                let h = app.handle().clone();
                crate::services::ai_socket::start(state.clone(), move |o| {
                    let _ = h.emit("ai-activation", crate::services::ai_control::AiEventDto::from(o));
                });
            }
            // chỉ báo AI đang nối / đang gọi ở góc cửa sổ
            {
                use tauri::Emitter;
                let h = app.handle().clone();
                crate::services::ai_presence::watch(state.clone(), move |p| {
                    let _ = h.emit("ai-presence", p);
                });
            }
            // Creative Cloud bật/gỡ font → đọc lại danh sách Adobe Fonts (gộp yêu cầu, xem `adobe_watch`)
            {
                // Observer đăng ký một lần cho cả tiến trình và không bao giờ gỡ, nên `Arc<AppState>` này cố ý sống tới khi thoát.
                let st = state.clone();
                fontatlas_activate::watch_registered_fonts(move || crate::services::adobe_watch::request_refresh(&st));
            }
            // Danh sách "chỉ trong app Adobe": chỉ đọc MỘT file siêu dữ liệu của Creative Cloud (xem `adobe_manifest`)
            state.gf.set_adobe_added_provider(Box::new(|| {
                fontatlas_activate::read_adobe_apps_only(&fontatlas_activate::adobe_manifest_path(&dirs::home_dir()?))
            }));
            #[cfg(unix)]
            crate::services::update_tauri::attach(app.handle(), &state); // trước boot: boot kiểm bản mới nếu được bật
            crate::services::boot::start(state);
            boot_trace::mark("setup xong");
            // QA nội bộ (chỉ bản debug): chạy một tệp JS trong webview thật để đi các luồng chính
            // trên IPC thật, cùng FONTATLAS_DATA_DIR tạm. Không có trong bản release.
            #[cfg(debug_assertions)]
            if let Some(path) = std::env::var_os("FONTATLAS_QA_SCRIPT") {
                let _ = qa::SCRIPT.set(std::fs::read_to_string(path)?);
                #[cfg(target_os = "macos")]
                qa_snapshot::listen(app.handle());
                // Trang có thể đã load xong trước setup: thử chạy ngay nếu vậy.
                if let Some(w) = app.get_webview_window("main") {
                    qa::run_if_ready(&w);
                }
            }
            Ok(())
        })
        // QA: chạy script khi trang load xong thay vì sau một khoảng chờ cố định
        // (máy bận → trang load > 4 s → script cũ bị mất, QA treo không ghi bước nào).
        .on_page_load(|_webview, _payload| {
            boot_trace::mark(match _payload.event() {
                tauri::webview::PageLoadEvent::Started => "trang bắt đầu tải",
                tauri::webview::PageLoadEvent::Finished => "trang tải xong",
            });
            #[cfg(debug_assertions)]
            if _payload.event() == tauri::webview::PageLoadEvent::Finished {
                qa::PAGE_LOADED.store(true, std::sync::atomic::Ordering::SeqCst);
                if let Some(w) = _webview.app_handle().get_webview_window("main") {
                    qa::run_if_ready(&w);
                }
            }
        })
        // cửa sổ lấy lại focus: người dùng có thể vừa bật font trong Creative Cloud (debounce ≥ 2 s trong `adobe_watch`)
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Focused(focused) = event
                && let Some(state) = window.try_state::<std::sync::Arc<AppState>>()
            {
                // việc nền nặng (đo giải phẫu) chờ khi app đang được dùng
                state.activity.set_focused(*focused);
                if *focused {
                    crate::services::adobe_watch::request_refresh(&state);
                }
            }
        })
        .invoke_handler({
            let handler: Box<dyn Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync> = Box::new(app_handler!());
            move |invoke: tauri::ipc::Invoke<tauri::Wry>| {
                boot_trace::ipc(invoke.message.command());
                handler(invoke)
            }
        })
        .build(context)
        .expect("không dựng được FontAtlas")
        .run(|app, event| {
            if let tauri::RunEvent::Ready = event {
                boot_trace::mark("vòng sự kiện sẵn sàng");
            }
            if let tauri::RunEvent::Exit = event
                && let Some(state) = app.try_state::<std::sync::Arc<AppState>>()
            {
                crate::services::lifecycle::on_exit(&state);
            }
        });
}
