//! "Phân tích lại": đọc lại file của các face được chọn, hoặc (sau khi đổi `ANALYZER_VERSION`) các file không lượt quét
//! nào đi qua (Thư viện, font lẻ…). Không bao giờ mở file Adobe, không kích tải file cloud.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use fontatlas_activate::{FileProbe, probe_file};
use fontatlas_store::{FaceKey, ReanalyzeTarget, SourceKind, Store, is_adobe_cc_path};

use crate::dto::events::ScanTrigger;
use crate::dto::library::{FaceKeyDto, ReanalyzeReportDto, keys_of};
use crate::dto::tasks::{TaskKind, TaskOutcome, TaskState};
use crate::error::CmdError;
use crate::services::tasks::TaskSpec;
use crate::state::AppState;

/// Số file phân tích song song mỗi đợt: giữa hai đợt mới kiểm huỷ và báo tiến độ.
const CHUNK: usize = 16;
const TITLE: &str = "task.reanalyze";

fn adobe_sources(state: &AppState) -> Result<Vec<i64>, CmdError> {
    state.with_user(|u| Ok(u.sources()?.into_iter().filter(|s| s.kind == SourceKind::AdobeFonts).map(|s| s.id).collect()))
}

fn adobe_path(p: &Path) -> bool {
    is_adobe_cc_path(p) || fontatlas_activate::is_adobe_managed(p) || p.to_str().is_some_and(crate::services::ai_control::is_adobe_managed)
}

/// Đường dẫn đọc được đầu tiên; không có thì tăng đúng bộ đếm lý do.
fn pick(t: &ReanalyzeTarget, report: &mut ReanalyzeReportDto) -> Option<PathBuf> {
    let (mut adobe, mut cloud) = (t.blocked, t.cloud_only);
    for p in &t.paths {
        if adobe_path(p) {
            adobe = true;
            continue;
        }
        match probe_file(p) {
            FileProbe::Ready => return Some(p.clone()),
            FileProbe::NotDownloaded => cloud = true,
            FileProbe::Missing => {}
        }
    }
    if adobe {
        report.skipped_adobe += 1;
    } else if cloud {
        report.skipped_cloud += 1;
    } else {
        report.skipped_missing += 1;
    }
    None
}

/// Phân tích và ghi `targets`; việc hiện trong khay, huỷ được giữa các đợt. `invalidate` = đo lại cả giải phẫu/ngôn ngữ.
fn run(state: &Arc<AppState>, targets: &[ReanalyzeTarget], trigger: ScanTrigger, invalidate: bool, cancel: Arc<AtomicBool>) -> Result<ReanalyzeReportDto, CmdError> {
    let mut report = ReanalyzeReportDto::default();
    if targets.is_empty() {
        return Ok(report);
    }
    // kết nối chỉ library.db: không khoá user.db trong lúc phân tích
    let mut store = Store::open_library_only(&state.dirs.data)?;
    let total = targets.len() as u64;
    let flag = cancel.clone();
    let spec = TaskSpec::new(TaskKind::Analyze, TITLE)
        .arg("count", total.to_string())
        .trigger(trigger)
        .total(Some(total))
        .cancellable(Arc::new(move || flag.store(true, Ordering::SeqCst)));
    let task = state.tasks.begin(None, spec, TaskState::Running);
    let mut written: Vec<[u8; 32]> = Vec::new();
    // chỉ mục tìm kiếm chỉ cần dựng lại khi dữ liệu nó đọc thật sự đổi (đọc lại cùng file thường cho kết quả y hệt)
    let mut index_stale = false;
    let mut done = 0u64;
    let result = (|| -> Result<(), CmdError> {
        for chunk in targets.chunks(CHUNK) {
            if cancel.load(Ordering::SeqCst) {
                break;
            }
            let mut picked: Vec<([u8; 32], PathBuf)> = Vec::new();
            for t in chunk {
                if let Some(p) = pick(t, &mut report) {
                    picked.push((t.hash, p));
                }
            }
            let paths: Vec<PathBuf> = picked.iter().map(|x| x.1.clone()).collect();
            for ((hash, _), (_, res)) in picked.iter().zip(fontatlas_core::analyze_paths(&paths)) {
                match res {
                    Ok(r) if r.hash_hex == FaceKey { hash: *hash, face_index: 0 }.hash_hex() => {
                        let before = store.analysis_fingerprint(hash)?;
                        report.faces += store.rewrite_analysis(hash, Ok(&r))? as u32;
                        index_stale |= store.analysis_fingerprint(hash)? != before;
                        report.files += 1;
                        written.push(*hash);
                    }
                    // nội dung đã đổi từ lần nhập: để lượt quét/nhập lại xử lý, không ghi đè nhầm
                    Ok(_) => report.changed += 1,
                    Err(e) => {
                        store.rewrite_analysis(hash, Err((e.code(), &e.to_string())))?;
                        report.failed += 1;
                    }
                }
            }
            done += chunk.len() as u64;
            state.tasks.progress(&task, done, Some(total));
        }
        if invalidate {
            store.forget_derived(&written)?;
        }
        Ok(())
    })();
    report.cancelled = done < total && cancel.load(Ordering::SeqCst);
    let outcome = match &result {
        Err(_) => TaskOutcome::Failed,
        Ok(()) if report.cancelled => TaskOutcome::Cancelled,
        Ok(()) => TaskOutcome::Done,
    };
    state.tasks.finish(&task, outcome, result.is_err().then_some("task.error.reanalyze"));
    if report.files + report.failed > 0 {
        crate::services::boot::mark_analyzer_seen_if_current(state);
        state.langs.bump();
        crate::services::langs::ensure_started(state);
        if index_stale {
            crate::index_bundle::request_rebuild(state, crate::index_bundle::RebuildWhy::ScanIdle);
        }
    }
    result.map(|()| report)
}

/// Phân tích lại các file chứa những face này (file nhiều face thì làm cả file).
pub fn reanalyze_faces(state: &Arc<AppState>, faces: &[FaceKeyDto]) -> Result<ReanalyzeReportDto, CmdError> {
    reanalyze_with(state, faces, Arc::new(AtomicBool::new(false)))
}

pub fn reanalyze_with(state: &Arc<AppState>, faces: &[FaceKeyDto], cancel: Arc<AtomicBool>) -> Result<ReanalyzeReportDto, CmdError> {
    let keys = keys_of(faces)?;
    let adobe = adobe_sources(state)?;
    let targets = state.with_store(|s| Ok(s.reanalyze_targets(&keys, &adobe)?))?;
    run(state, &targets, ScanTrigger::User, true, cancel)
}

/// Sau khi đổi `ANALYZER_VERSION`: nguồn thư mục đã có lượt quét lúc mở app; phần còn lại làm ở đây, chạy nền ưu tiên thấp.
pub fn stale_in_background(state: &Arc<AppState>) {
    let st = state.clone();
    let _ = std::thread::Builder::new().name("fontatlas-reanalyze".into()).spawn(move || {
        let _low = crate::services::activity::LowPriority::enter();
        let r = (|| -> Result<(), CmdError> {
            let scanned = crate::services::scan::directory_source_ids(&st)?;
            let adobe = adobe_sources(&st)?;
            let targets = st.with_store(|s| Ok(s.stale_targets(&scanned, &adobe)?))?;
            run(&st, &targets, ScanTrigger::Launch, false, Arc::new(AtomicBool::new(false)))?;
            Ok(())
        })();
        if let Err(e) = r {
            log::warn!("phân tích lại sau khi đổi phiên bản lỗi: {}", e.message);
        }
    });
}
