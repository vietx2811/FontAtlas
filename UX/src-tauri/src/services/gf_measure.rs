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
use fontatlas_gfonts::fetch::FetchError;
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
    /// Được gọi chạy lại khi lượt cũ đang dừng: chạy tiếp ngay khi lượt đó thoát.
    again: AtomicBool,
    /// Giữ khi đổi trạng thái chạy/dừng và khi xoá cache.
    life: Mutex<()>,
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
        free_bytes: free_bytes(state),
        running: state.gf.measure.running.load(Ordering::SeqCst),
        paused: state.gf.measure.paused.load(Ordering::SeqCst),
    })
}

fn free_bytes(state: &AppState) -> u64 {
    // file tải về nằm ở ổ cache; thư mục có thể chưa được tạo
    let _ = std::fs::create_dir_all(&state.dirs.cache);
    (state.deps.disk_free)(&state.dirs.cache).unwrap_or(0)
}

fn lock_life(job: &Job) -> std::sync::MutexGuard<'_, ()> {
    job.life.lock().unwrap_or_else(|e| e.into_inner())
}

/// Dừng lượt đang chạy (không đổi lựa chọn của người dùng).
fn stop(job: &Job) {
    let _life = lock_life(job);
    job.cancel.store(true, Ordering::SeqCst);
    job.again.store(false, Ordering::SeqCst);
    job.paused.store(false, Ordering::SeqCst);
}

/// Người dùng trả lời câu hỏi / gạt công tắc trong Cài đặt.
pub fn set_consent(state: &Arc<AppState>, on: bool) -> Result<GfMeasureStatusDto, CmdError> {
    state.with_user(|u| Ok(u.set_setting(SETTING, if on { "1" } else { "0" })?))?;
    if on {
        if gf::index(state).is_some() {
            start(state);
        } else {
            gf::refresh_then(state, Box::new(|st| {
                start(st);
            }));
        }
    } else {
        stop(&state.gf.measure);
    }
    status(state)
}

/// Xoá file đã tải để đo (cache của chính app). Chỉ khi công tắc tắt; số đo đã lưu giữ nguyên.
pub fn clear_cache(state: &AppState) -> Result<(), CmdError> {
    let _life = lock_life(&state.gf.measure);
    if consent(state) == GfMeasureConsentDto::On || state.gf.measure.running.load(Ordering::SeqCst) {
        return Err(CmdError::new("gf_measure_active", "pre-download is on or still running"));
    }
    gfpreview::clear(&dir(state));
    Ok(())
}

fn eligible(state: &AppState) -> bool {
    consent(state) == GfMeasureConsentDto::On && gf::enabled(state) && gf::index(state).is_some()
}

/// Chạy nền nếu được phép và chưa chạy. `false` = không khởi động (đang có lượt đang dừng thì hẹn chạy lại).
pub fn start(state: &Arc<AppState>) -> bool {
    let job = &state.gf.measure;
    // đọc consent trong khoá: thu hồi sau đó chắc chắn đặt được cờ huỷ, không bị xoá mất
    let _life = lock_life(job);
    if !eligible(state) {
        return false;
    }
    if job.running.load(Ordering::SeqCst) {
        if job.cancel.load(Ordering::SeqCst) {
            job.again.store(true, Ordering::SeqCst);
        }
        return false;
    }
    job.running.store(true, Ordering::SeqCst);
    job.cancel.store(false, Ordering::SeqCst);
    job.paused.store(false, Ordering::SeqCst);
    job.again.store(false, Ordering::SeqCst);
    let st = Arc::clone(state);
    let spawned = std::thread::Builder::new().name("gf-measure".into()).spawn(move || {
        // cờ `running` phải hạ cả khi đo gặp panic
        struct Running(Arc<AppState>, bool);
        impl Drop for Running {
            fn drop(&mut self) {
                if self.1 {
                    self.0.gf.measure.running.store(false, Ordering::SeqCst);
                }
            }
        }
        let mut guard = Running(st, true);
        loop {
            let _ = run(&guard.0);
            let job = &guard.0.gf.measure;
            let _life = lock_life(job);
            job.paused.store(false, Ordering::SeqCst);
            if job.again.swap(false, Ordering::SeqCst) && eligible(&guard.0) {
                job.cancel.store(false, Ordering::SeqCst);
                continue;
            }
            job.running.store(false, Ordering::SeqCst);
            break;
        }
        // đã hạ trong khoá: không hạ lần nữa (có thể đè lượt mới)
        guard.1 = false;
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

/// Tải một lô; huỷ / tạm dừng / tắt app / tắt nguồn trực tuyến thì bỏ cả file đang tải dở.
fn fetch_batch(state: &AppState, commit: &str, items: Vec<FileEntry>, dir: &std::path::Path) -> Result<Vec<Result<PathBuf, FetchError>>, CmdError> {
    let (abort, finished) = (AtomicBool::new(false), AtomicBool::new(false));
    std::thread::scope(|s| {
        s.spawn(|| {
            while !finished.load(Ordering::SeqCst) {
                if stop_requested(state) || state.gf.measure.paused.load(Ordering::SeqCst) {
                    abort.store(true, Ordering::SeqCst);
                    break;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
        });
        struct Finish<'a>(&'a AtomicBool);
        impl Drop for Finish<'_> {
            fn drop(&mut self) {
                self.0.store(true, Ordering::SeqCst);
            }
        }
        let _finish = Finish(&finished);
        gf::fetch_into(state, commit, items, dir, &abort).map_err(CmdError::from)
    })
}

/// Chờ tới lượt (tạm dừng, đang tải Google, xem trước, vừa kích hoạt font). `false` = dừng.
fn wait_turn(state: &AppState) -> bool {
    loop {
        if stop_requested(state) {
            return false;
        }
        if !state.gf.measure.paused.load(Ordering::SeqCst) && !state.gf.busy() && !state.gf.previewing() && state.library_copy.quiet() && !state.cloud_jobs.any_running() {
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
            // huỷ ở khay chỉ dừng lượt này; lựa chọn "tải trước" giữ nguyên (hộp xác nhận nói rõ)
            .cancellable(Arc::new(move || {
                if let Some(st) = c.upgrade() {
                    stop(&st.gf.measure);
                }
            }))
            .confirm_cancel("task.gfMeasure.cancelConfirm")
            .pausable(Arc::new(move || pause(true, p.clone())), Arc::new(move || pause(false, r.clone())));
        let id = state.tasks.begin(None, spec, TaskState::Running);
        *state.gf.measure.task_id.lock().unwrap_or_else(|e| e.into_inner()) = id.clone();
        let task = TaskGuard::new(&state.tasks, id, "task.error.gfMeasure");
        let mut finished = total - todo.len() as u64;
        task.progress(finished, Some(total));
        let mut streak = 0;
        let mut outcome = TaskOutcome::Done;
        let missing = |e: &FileEntry| !gfpreview::cached_path(&dir, e).is_file();
        // không đủ chỗ cho TOÀN BỘ phần còn lại thì không bắt đầu
        let remaining: u64 = todo.iter().filter(|(_, e)| missing(e)).map(|(_, e)| e.size).sum();
        if remaining > 0 && free_bytes(state).saturating_sub(remaining) < MIN_FREE {
            outcome = TaskOutcome::Failed;
        }
        let mut batches = todo.chunks(CONCURRENCY).peekable();
        while outcome == TaskOutcome::Done {
            let Some(&batch) = batches.peek() else { break };
            if !wait_turn(state) {
                outcome = TaskOutcome::Cancelled;
                break;
            }
            let need: u64 = batch.iter().filter(|(_, e)| missing(e)).map(|(_, e)| e.size).sum();
            if need > 0 && free_bytes(state).saturating_sub(need) < MIN_FREE {
                outcome = TaskOutcome::Failed;
                break;
            }
            let results = fetch_batch(state, &commit, batch.iter().map(|(_, e)| e.clone()).collect(), &dir)?;
            // bị ngắt giữa chừng: làm lại cả lô sau (file đã về không tải lại), không tính là lỗi
            if results.iter().any(|r| matches!(r, Err(FetchError::Cancelled))) {
                continue;
            }
            batches.next();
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
            }
        }
        // lỗi: để guard kết thúc việc, kèm thông báo `task.error.gfMeasure`
        if outcome == TaskOutcome::Failed {
            return Ok(());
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

#[cfg(test)]
mod yield_tests {
    use super::*;
    use crate::services::activation::NoActivation;
    use crate::state::{AppDirs, Deps};

    #[test]
    fn pre_measure_waits_while_a_cloud_download_is_running() {
        let d = tempfile::tempdir().unwrap();
        let st = AppState::with_deps(AppDirs::under(&d.path().join("data")), Box::new(NoActivation), Deps::production());
        crate::services::boot::run_boot(&st);
        let job = st.cloud_jobs.begin(1).expect("chưa có lần tải nào");
        let went = AtomicBool::new(false);
        std::thread::scope(|s| {
            let t = s.spawn(|| {
                let turn = wait_turn(&st);
                went.store(true, Ordering::SeqCst);
                turn
            });
            std::thread::sleep(Duration::from_millis(400));
            let early = went.load(Ordering::SeqCst);
            drop(job);
            assert!(t.join().unwrap(), "hết tải cloud thì được đi tiếp");
            assert!(!early, "đang tải cloud thì phải chờ");
        });
    }
}
