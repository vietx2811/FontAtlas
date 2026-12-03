//! "Đo trước" Google Fonts: tải nền file Regular của cả danh mục vào kho riêng `cache/gf-measure` và đo bằng analyzer, KHÔNG cài,
//! KHÔNG vào Library/Index. Chỉ chạy khi người dùng đã đồng ý (hỏi một lần) và Online Sources đang bật. Làm tiếp được: file đã
//! có trong cache thì không tải lại, file đã đo (đúng ANALYZER_VERSION) thì không đo lại.
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use fontatlas_core::ANALYZER_VERSION;
use fontatlas_gfonts::catalog::FileEntry;
use fontatlas_gfonts::preview as gfpreview;
use fontatlas_store::{GfMeasureDb, GfMeasuredFace};

use crate::dto::gf::{GfMeasureConsentDto, GfMeasureStatusDto};
use crate::dto::tasks::{TaskKind, TaskOutcome, TaskState};
use crate::error::CmdError;
use crate::services::gf;
use crate::services::tasks::{TaskGuard, TaskSpec};
use crate::state::AppState;

/// "1" đồng ý, "0" từ chối, chưa có = chưa hỏi.
pub const SETTING: &str = "gf_measure";
/// Giữ ổ trống ít nhất chừng này.
pub const MIN_FREE: u64 = 5 << 30;
/// Số file tải đồng thời (giới hạn băng thông; xem trước của người dùng vẫn có 4 chỗ riêng).
const CONCURRENCY: usize = 2;
const MAX_CONSECUTIVE_FAILURES: u32 = 3;

#[derive(Default)]
pub(crate) struct Job {
    running: AtomicBool,
    cancel: AtomicBool,
    paused: AtomicBool,
    task_id: Mutex<String>,
}

pub(crate) fn dir(state: &AppState) -> PathBuf {
    state.dirs.cache.join("gf-measure")
}

fn db(state: &AppState) -> Result<GfMeasureDb, CmdError> {
    Ok(GfMeasureDb::open(&state.dirs.data.join("gf-measure.db"))?)
}

fn consent(state: &AppState) -> GfMeasureConsentDto {
    match state.with_user(|u| Ok(u.setting(SETTING)?)).ok().flatten().as_deref() {
        Some("1") => GfMeasureConsentDto::On,
        Some("0") => GfMeasureConsentDto::Off,
        _ => GfMeasureConsentDto::Ask,
    }
}

/// File Regular của mỗi họ trong danh mục, mỗi nội dung (sha256) một lần.
fn wanted(state: &AppState) -> Vec<(String, FileEntry)> {
    let Some(ix) = gf::index(state) else { return Vec::new() };
    let mut seen = HashSet::new();
    ix.catalog
        .families
        .iter()
        .filter_map(|f| gfpreview::pick_regular(f).map(|e| (f.family.clone(), e.clone())))
        .filter(|(_, e)| seen.insert(e.sha256.to_lowercase()))
        .collect()
}

pub fn status(state: &AppState) -> Result<GfMeasureStatusDto, CmdError> {
    let all = wanted(state);
    let dir = dir(state);
    let done = db(state)?.done(ANALYZER_VERSION)?;
    let measured = all.iter().filter(|(_, e)| done.contains(&e.sha256.to_lowercase())).count() as u32;
    let remaining = all.iter().filter(|(_, e)| !gfpreview::cached_path(&dir, e).is_file()).map(|(_, e)| e.size).sum();
    Ok(GfMeasureStatusDto {
        consent: consent(state),
        families: all.len() as u32,
        measured,
        total_bytes: all.iter().map(|(_, e)| e.size).sum(),
        remaining_bytes: remaining,
        free_bytes: (state.deps.disk_free)(&state.dirs.data).unwrap_or(0),
        running: state.gf.measure.running.load(Ordering::SeqCst),
        paused: state.gf.measure.paused.load(Ordering::SeqCst),
    })
}

/// Người dùng trả lời câu hỏi / gạt công tắc trong Cài đặt.
pub fn set_consent(state: &Arc<AppState>, on: bool) -> Result<GfMeasureStatusDto, CmdError> {
    state.with_user(|u| Ok(u.set_setting(SETTING, if on { "1" } else { "0" })?))?;
    if on {
        // vừa tắt rồi bật lại khi luồng cũ chưa thoát: cho nó chạy tiếp
        state.gf.measure.cancel.store(false, Ordering::SeqCst);
        if gf::index(state).is_some() {
            start(state);
        } else {
            gf::refresh_then(state, Box::new(|st| {
                start(st);
            }));
        }
    } else {
        state.gf.measure.cancel.store(true, Ordering::SeqCst);
    }
    status(state)
}

/// Xoá file đã tải để đo (cache của chính app). Chỉ khi công tắc tắt; số đo đã lưu giữ nguyên.
pub fn clear_cache(state: &AppState) -> Result<(), CmdError> {
    if consent(state) == GfMeasureConsentDto::On || state.gf.measure.running.load(Ordering::SeqCst) {
        return Err(CmdError::busy("tắt tải trước Google Fonts rồi mới xoá bộ nhớ đệm"));
    }
    gfpreview::clear(&dir(state));
    Ok(())
}

/// Chạy nền nếu được phép và chưa chạy. `false` = không khởi động.
pub fn start(state: &Arc<AppState>) -> bool {
    if consent(state) != GfMeasureConsentDto::On || !gf::enabled(state) || gf::index(state).is_none() {
        return false;
    }
    let job = &state.gf.measure;
    if job.running.swap(true, Ordering::SeqCst) {
        return false;
    }
    job.cancel.store(false, Ordering::SeqCst);
    job.paused.store(false, Ordering::SeqCst);
    let st = Arc::clone(state);
    let spawned = std::thread::Builder::new().name("gf-measure".into()).spawn(move || {
        // cờ `running` phải hạ cả khi đo gặp panic
        struct Running(Arc<AppState>);
        impl Drop for Running {
            fn drop(&mut self) {
                self.0.gf.measure.running.store(false, Ordering::SeqCst);
            }
        }
        let guard = Running(st);
        let _ = run(&guard.0);
    });
    if spawned.is_err() {
        job.running.store(false, Ordering::SeqCst);
        return false;
    }
    true
}

fn stop_requested(state: &AppState) -> bool {
    state.gf.measure.cancel.load(Ordering::SeqCst) || state.scans.is_shutting_down() || !gf::enabled(state)
}

/// Chờ tới lượt (tạm dừng, đang tải Google, xem trước, vừa kích hoạt font). `false` = dừng.
fn wait_turn(state: &AppState) -> bool {
    loop {
        if stop_requested(state) {
            return false;
        }
        if !state.gf.measure.paused.load(Ordering::SeqCst) && !state.gf.busy() && !state.gf.previewing() && state.library_copy.quiet() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}

fn measure(path: &std::path::Path) -> Vec<GfMeasuredFace> {
    let report = std::panic::catch_unwind(|| fontatlas_core::analyze_path(path));
    let Ok(Ok(r)) = report else { return Vec::new() };
    r.faces
        .iter()
        .filter_map(|f| {
            Some(GfMeasuredFace {
                face_index: f.index,
                metadata_json: serde_json::to_string(&f.metadata).ok()?,
                vietnamese_json: serde_json::to_string(&f.vietnamese).ok()?,
                anatomy_json: serde_json::to_string(&f.anatomy).ok()?,
            })
        })
        .collect()
}

fn run(state: &Arc<AppState>) -> Result<(), CmdError> {
    let all = wanted(state);
    let Some(ix) = gf::index(state) else { return Ok(()) };
    let commit = ix.catalog.repo_commit.clone();
    let dir = dir(state);
    let mut db = db(state)?;
    let done = db.done(ANALYZER_VERSION)?;
    let sha = |e: &FileEntry| e.sha256.to_lowercase();
    // còn thiếu file (để xem trước tức thì) hoặc thiếu số đo
    let todo: Vec<&(String, FileEntry)> = all.iter().filter(|(_, e)| !done.contains(&sha(e)) || !gfpreview::cached_path(&dir, e).is_file()).collect();
    if !todo.is_empty() {
        let total = all.len() as u64;
        let (c, p, r) = (Arc::downgrade(state), Arc::downgrade(state), Arc::downgrade(state));
        let pause = move |on: bool, st: std::sync::Weak<AppState>| {
            if let Some(st) = st.upgrade() {
                st.gf.measure.paused.store(on, Ordering::SeqCst);
                let id = st.gf.measure.task_id.lock().unwrap_or_else(|e| e.into_inner()).clone();
                st.tasks.set_paused(&id, on);
            }
        };
        let spec = TaskSpec::new(TaskKind::OnlineDownload, "task.gfMeasure")
            .group("gfMeasure")
            .total(Some(total))
            .cancellable(Arc::new(move || {
                if let Some(st) = c.upgrade() {
                    st.gf.measure.cancel.store(true, Ordering::SeqCst);
                }
            }))
            .pausable(Arc::new(move || pause(true, p.clone())), Arc::new(move || pause(false, r.clone())));
        let id = state.tasks.begin(None, spec, TaskState::Running);
        *state.gf.measure.task_id.lock().unwrap_or_else(|e| e.into_inner()) = id.clone();
        let task = TaskGuard::new(&state.tasks, id, "task.error.gfMeasure");
        let mut finished = total - todo.len() as u64;
        task.progress(finished, Some(total));
        let mut streak = 0;
        let mut outcome = TaskOutcome::Done;
        for batch in todo.chunks(CONCURRENCY) {
            if !wait_turn(state) {
                outcome = TaskOutcome::Cancelled;
                break;
            }
            let need: u64 = batch.iter().filter(|(_, e)| !gfpreview::cached_path(&dir, e).is_file()).map(|(_, e)| e.size).sum();
            if need > 0 && (state.deps.disk_free)(&state.dirs.data).unwrap_or(0).saturating_sub(need) < MIN_FREE {
                outcome = TaskOutcome::Failed;
                break;
            }
            let results = gf::fetch_into(state, &commit, batch.iter().map(|(_, e)| e.clone()).collect(), &dir).map_err(CmdError::from)?;
            for ((family, e), got) in batch.iter().zip(results) {
                match got {
                    Ok(path) => {
                        streak = 0;
                        if !done.contains(&sha(e)) {
                            db.put(&sha(e), family, ANALYZER_VERSION, &measure(&path))?;
                        }
                    }
                    Err(_) => streak += 1,
                }
                finished += 1;
                task.progress(finished, Some(total));
            }
            if streak >= MAX_CONSECUTIVE_FAILURES {
                outcome = TaskOutcome::Failed;
                break;
            }
        }
        let complete = outcome == TaskOutcome::Done;
        task.end(outcome);
        if !complete {
            return Ok(());
        }
    }
    // kho chỉ giữ đúng bộ file của danh mục hiện tại (đây cũng là giới hạn dung lượng)
    let keep: HashSet<String> = all.iter().map(|(_, e)| sha(e)).collect();
    if !keep.is_empty() {
        db.retain(&keep)?;
        let names: HashSet<String> = all.iter().map(|(_, e)| gfpreview::cache_name(e)).collect();
        if let Ok(rd) = std::fs::read_dir(&dir) {
            for f in rd.flatten() {
                if !names.contains(&f.file_name().to_string_lossy().into_owned()) {
                    let _ = std::fs::remove_file(f.path());
                }
            }
        }
    }
    Ok(())
}
