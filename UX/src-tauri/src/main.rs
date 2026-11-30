// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Tiến trình con của probe sức khoẻ nguồn font request: hỏi một font rồi thoát, không khởi động app.
    if app_lib::services::fontreq::run_probe_child_if_asked() {
        return;
    }
    // `--mcp`: server đọc qua stdio, không khởi tạo giao diện.
    if std::env::args().skip(1).any(|a| a == app_lib::mcp::MCP_FLAG) {
        if let Err(e) = app_lib::mcp::run() {
            eprintln!("fontatlas mcp: {e}");
            std::process::exit(1);
        }
        return;
    }
    app_lib::run();
}
