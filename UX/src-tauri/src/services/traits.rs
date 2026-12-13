//! Job nền đo giải phẫu (anatomy2) vào `face_traits`. Chạy trên cùng luồng nền với độ phủ ngôn ngữ, sau lượt ngôn ngữ; trả luồng ngay khi có yêu cầu ngôn ngữ mới.
//! Chưa có gì đọc ra UI/MCP cho tới khi đạt gold.
use std::sync::Arc;
use std::time::Duration;

use fontatlas_core::anatomy2::{TRAITS_VERSION, TraitValue, measure_traits_for};
use fontatlas_core::{FontFile, pairing};
use fontatlas_store::{Store, is_adobe_cc_path};

use crate::services::activity::LowPriority;
use crate::services::anatomy::{Job, Phase, Why};
use crate::services::langs::Pass;
use crate::state::AppState;

/// Nghỉ giữa hai face khi người dùng đang dùng app.
const IN_USE_PAUSE_MS: u64 = 5;

/// Đo một face; font hỏng/không đọc được trả danh sách rỗng.
fn measure(path: &std::path::Path, face_index: u32) -> Vec<TraitValue> {
    let Ok(report) = fontatlas_core::analyze_path(path) else { return Vec::new() };
    let class = report.faces.get(face_index as usize).and_then(pairing::traits_from_face).map(|t| t.eff());
    let Ok(file) = FontFile::open(path) else { return Vec::new() };
    let Ok(faces) = file.faces() else { return Vec::new() };
    let Some(face) = faces.iter().find(|f| f.index() == face_index) else { return Vec::new() };
    measure_traits_for(face.font(), class.unwrap_or(fontatlas_core::classify::Class::Uncertain))
}

pub fn run_pass(state: &Arc<AppState>) -> Pass {
    let mut pass = Pass::default();
    let _low = LowPriority::enter();
    let failed = Pass { db_error: true, ..Pass::default() };
    let Ok(store) = Store::open_library_only(&state.dirs.data) else { return failed };
    let Ok(pending) = store.traits_pending(TRAITS_VERSION, usize::MAX >> 1) else { return failed };
    let total = store.traits_progress(TRAITS_VERSION).map_or(0, |(_, t)| t);
    let mut job = (!pending.is_empty()).then(|| Job::new(state, Phase::Traits, pending.len(), total));
    for p in pending {
        // nhường: đang quét, hoặc người dùng bấm Tạm dừng. KHÔNG nhường vì app đang được dùng: chỉ hạ QoS (như lượt ngôn ngữ)
        // và chậm lại một chút (xem cuối vòng), nếu không số đo không bao giờ chạy khi người dùng mở app.
        let give_up = || state.langs.stopping() || state.langs.has_signal();
        loop {
            let user = job.as_ref().is_some_and(|j| j.user_paused());
            if !(state.scans.is_busy() || user) || give_up() {
                break;
            }
            if let Some(j) = job.as_mut() {
                j.wait(Some(if user { Why::User } else { Why::Scan }));
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        if let Some(j) = job.as_mut() {
            j.wait(None);
        }
        // font mới cần ngôn ngữ (ưu tiên hơn): trả luồng, lượt sau đo tiếp phần còn chờ
        if give_up() {
            return pass;
        }
        // font Adobe do CoreSync quản lý: không mở
        let adobe = is_adobe_cc_path(&p.path);
        if !adobe && fontatlas_activate::probe_file(&p.path) != fontatlas_activate::FileProbe::Ready {
            pass.skipped += 1;
            continue;
        }
        let mut values = if adobe { Vec::new() } else { measure(&p.path, p.key.face_index) };
        if values.is_empty() {
            // đánh dấu đã xử lý để không thử lại mãi
            values.push(TraitValue { id: "unreadable", code: None, num: None, quality: fontatlas_core::Quality::Estimated, reason: Some("not_applicable") });
        }
        if store.put_face_traits(&p.key, TRAITS_VERSION, &values).is_ok() {
            pass.done += 1;
            if let Some(j) = job.as_mut() {
                j.progress(pass.done);
            }
        } else {
            pass.skipped += 1;
            pass.db_error = true;
        }
        // đang dùng app: nghỉ thêm để chiếm ≲ nửa một lõi (QoS utility đã nhường phần lớn)
        std::thread::sleep(Duration::from_millis(if state.activity.in_use() { IN_USE_PAUSE_MS } else { 1 }));
    }
    pass
}
