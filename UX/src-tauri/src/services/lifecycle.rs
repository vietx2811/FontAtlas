//! Vòng đời app: thoát gọn (huỷ và chờ quét, tải model, embed; rồi gỡ font session).
use crate::state::AppState;

/// Gọi từ `RunEvent::Exit`; test gọi trực tiếp (không cần webview). Tổng ≈ ≤ 5 s mỗi worker.
pub fn on_exit(state: &AppState) {
    crate::services::ai_socket::stop(&state.dirs.data); // MCP thấy ngay app đã tắt
    // đặt cờ huỷ cho cả ba hàng đợi trước, rồi mới chờ: tổng thời gian ≈ một lượt chờ, không cộng dồn
    crate::services::fontreq::stop(state);
    crate::services::app_sets::stop(state); // trước on_exit: không đồng bộ lại lúc đang gỡ font
    crate::services::broker::stop(state);
    state.cloud_watch.shutdown(); // trước hàng đợi quét: không xếp quét mới khi đang tắt
    state.scans.request_shutdown();
    crate::services::model::cancel_download(state);
    state.embed.request_stop();
    state.langs.request_stop();
    state.scans.shutdown();
    crate::services::model::wait_download(state, std::time::Duration::from_secs(5));
    state.embed.shutdown();
    state.langs.shutdown();
    crate::services::activation::on_exit(state);
}
