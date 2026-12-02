//! Library M2: hàng đợi sao chép nền vào Thư viện. Một luồng điều phối, tối đa 2 file một lúc, ưu tiên thấp (nhường khi đang tải Google
//! hoặc vừa có kích hoạt), kiểm hash từng file, hàng đợi lưu trong user.db nên sống qua lần mở lại. Dừng (tiếp tục được) khi ổ còn < 1 GB.
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use fontatlas_store::{EnqueueReport, FaceKey, QueueItem};

use crate::dto::library_home::{LibraryEnqueueDto, LibraryQueueDto, LibraryStatusDto};
use crate::dto::tasks::{TaskKind, TaskOutcome, TaskState, TaskUnit};
use crate::error::CmdError;
use crate::services::tasks::TaskSpec;
use crate::services::{library_home, organized};
use crate::state::AppState;

/// Số file chép cùng lúc.
pub const CONCURRENCY: usize = 2;
/// Chỗ trống tối thiểu phải còn lại trên ổ của Thư viện.
pub const MIN_FREE_BYTES: u64 = 1 << 30;
/// Lô lớn hơn mức này phải được người dùng xác nhận.
pub const CONFIRM_OVER_BYTES: u64 = 2 << 30;
/// Sau một lần kích hoạt, nhường chừng này rồi mới chép tiếp.
const ACTIVITY_QUIET: Duration = Duration::from_secs(2);
const TASK_KEY: &str = "lib:copy";
const ERR_KEY_DISK: &str = "lib.err.diskLow";
const ERR_KEY_COPY: &str = "lib.err.copy";

#[derive(Default)]
pub struct LibCopyState {
    running: AtomicBool,
    paused: AtomicBool,
    disk_low: AtomicBool,
    cancel: AtomicBool,
    /// Tổng/đã xong của lượt chạy hiện tại (để khay hiện n/N).
    batch_total: AtomicU64,
    batch_done: AtomicU64,
    last_activity: Mutex<Option<Instant>>,
}

impl LibCopyState {
    /// 06 gọi khi bắt đầu kích hoạt hàng loạt: việc chép nhường vài giây.
    pub fn note_activity(&self) {
        *self.last_activity.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
    }
    fn quiet(&self) -> bool {
        self.last_activity.lock().unwrap_or_else(|e| e.into_inner()).is_none_or(|t| t.elapsed() >= ACTIVITY_QUIET)
    }
}

fn dto(r: EnqueueReport) -> LibraryEnqueueDto {
    LibraryEnqueueDto { queued: r.queued, already: r.already, unavailable: r.unavailable, bytes: r.bytes, needs_confirm_bytes: r.needs_confirm_bytes }
}

/// Xếp các font (theo hash) vào hàng đợi chép vào Thư viện và bật bộ chép nền. Idempotent. `confirmed = false` và lô > 2 GB → chưa xếp gì.
pub fn queue(state: &Arc<AppState>, hashes: &[[u8; 32]], confirmed: bool) -> Result<LibraryEnqueueDto, CmdError> {
    let mut uniq: Vec<[u8; 32]> = Vec::with_capacity(hashes.len());
    for h in hashes {
        if !uniq.contains(h) {
            uniq.push(*h);
        }
    }
    let limit = if confirmed { None } else { Some(CONFIRM_OVER_BYTES) };
    let rep = state.with_store(|s| Ok(s.library_enqueue(&uniq, limit)?))?;
    if rep.queued > 0 {
        state.library_copy.batch_total.fetch_add(u64::from(rep.queued), Ordering::SeqCst);
        start(state);
    }
    Ok(dto(rep))
}

pub fn queue_faces(state: &Arc<AppState>, faces: &[crate::dto::library::FaceKeyDto], confirmed: bool) -> Result<LibraryEnqueueDto, CmdError> {
    let mut hashes = Vec::new();
    for f in faces {
        hashes.push(FaceKey::try_from(f)?.hash);
    }
    queue(state, &hashes, confirmed)
}

/// Tiếp tục sau khi dừng vì ổ đầy / lỗi: các mục `failed` được thử lại, bộ chép chạy lại.
pub fn resume(state: &Arc<AppState>) -> Result<LibraryQueueDto, CmdError> {
    state.library_copy.disk_low.store(false, Ordering::SeqCst);
    state.library_copy.cancel.store(false, Ordering::SeqCst);
    let failed: Vec<[u8; 32]> = state.with_store(|s| {
        let mut st = s.conn().prepare("SELECT hash FROM u.library_queue WHERE state='failed'").map_err(fontatlas_store::StoreError::from)?;
        let rows = st.query_map([], |r| r.get::<_, Vec<u8>>(0)).map_err(fontatlas_store::StoreError::from)?;
        Ok(rows.flatten().filter_map(|h| <[u8; 32]>::try_from(h).ok()).collect())
    })?;
    if !failed.is_empty() {
        queue(state, &failed, true)?;
    }
    start(state);
    queue_status(state)
}

fn queue_status(state: &AppState) -> Result<LibraryQueueDto, CmdError> {
    let q = state.with_store(|s| Ok(s.library_queue_stats()?))?;
    Ok(LibraryQueueDto {
        pending: q.pending,
        copying: q.copying,
        failed: q.failed,
        bytes_pending: q.bytes_pending,
        paused: state.library_copy.paused.load(Ordering::SeqCst),
        disk_low: state.library_copy.disk_low.load(Ordering::SeqCst),
    })
}

pub fn status(state: &AppState) -> Result<LibraryStatusDto, CmdError> {
    let root = library_home::root(state);
    Ok(LibraryStatusDto {
        writable: crate::services::gf::dir_writable(&root),
        cloud_warning: fontatlas_store::cloud_provider_of(&root).map(|c| c.as_str().to_string()),
        size_bytes: crate::services::gf::dir_size(&root),
        path: root.to_string_lossy().into_owned(),
        queue: queue_status(state)?,
    })
}

/// Lúc mở app: mục `copying` còn sót về `pending`, rồi (nếu còn việc) chạy bộ chép nền.
pub fn on_boot(state: &Arc<AppState>) {
    let _ = state.with_store(|s| Ok(s.library_queue_reset_copying()?));
    let pending = state.with_store(|s| Ok(s.library_queue_stats()?)).map(|q| q.pending).unwrap_or(0);
    if pending > 0 {
        state.library_copy.batch_total.fetch_add(u64::from(pending), Ordering::SeqCst);
        start(state);
    }
}

fn start(state: &Arc<AppState>) {
    if state.library_copy.running.swap(true, Ordering::SeqCst) {
        return;
    }
    state.library_copy.cancel.store(false, Ordering::SeqCst);
    let st = Arc::clone(state);
    let spawned = std::thread::Builder::new().name("library-copy".into()).spawn(move || {
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| run(&st)));
        if r.is_err() {
            log::warn!("bộ chép vào Thư viện panic");
        }
        st.library_copy.running.store(false, Ordering::SeqCst);
        // việc mới có thể được xếp đúng lúc luồng đang thoát: kiểm lại một lần
        let more = st.with_store(|s| Ok(s.library_queue_stats()?)).map(|q| q.pending).unwrap_or(0);
        if more > 0 && !st.library_copy.disk_low.load(Ordering::SeqCst) && !st.library_copy.cancel.load(Ordering::SeqCst) && r.is_ok() {
            start(&st);
        }
    });
    if spawned.is_err() {
        state.library_copy.running.store(false, Ordering::SeqCst);
    }
}

fn run(state: &Arc<AppState>) {
    let cs = &state.library_copy;
    let root = library_home::root(state);
    let st_cancel = Arc::clone(state);
    let spec = TaskSpec::new(TaskKind::LibraryCopy, "task.libraryCopy")
        .group(TASK_KEY)
        .unit(TaskUnit::Items)
        .total(Some(cs.batch_total.load(Ordering::SeqCst)))
        .cancellable(Arc::new(move || st_cancel.library_copy.cancel.store(true, Ordering::SeqCst)));
    let id = state.tasks.begin(Some(TASK_KEY), spec, TaskState::Running);
    let mut outcome = (TaskOutcome::Done, None::<&str>);
    let mut idle_rounds = 0;
    'outer: loop {
        if cs.cancel.load(Ordering::SeqCst) {
            outcome = (TaskOutcome::Cancelled, None);
            break;
        }
        // nhường: đang tải/đổi thư mục Google, hoặc vừa có kích hoạt
        let must_yield = || state.gf.busy() || !cs.quiet();
        if must_yield() {
            cs.paused.store(true, Ordering::SeqCst);
            state.tasks.set_paused(&id, true);
            while must_yield() && !cs.cancel.load(Ordering::SeqCst) {
                std::thread::sleep(Duration::from_millis(200));
            }
            cs.paused.store(false, Ordering::SeqCst);
            state.tasks.set_paused(&id, false);
            continue;
        }
        let free = (state.deps.disk_free)(&root).unwrap_or(u64::MAX);
        if free < MIN_FREE_BYTES {
            cs.disk_low.store(true, Ordering::SeqCst);
            outcome = (TaskOutcome::Failed, Some(ERR_KEY_DISK));
            break;
        }
        let items = match state.with_store(|s| Ok(s.library_queue_take(CONCURRENCY)?)) {
            Ok(v) => v,
            Err(_) => {
                outcome = (TaskOutcome::Failed, Some(ERR_KEY_COPY));
                break;
            }
        };
        if items.is_empty() {
            // một lô vừa được xếp trong lúc chờ? (idle_rounds chặn vòng lặp vô hạn nếu take luôn rỗng)
            idle_rounds += 1;
            if idle_rounds > 1 {
                break;
            }
            continue;
        }
        idle_rounds = 0;
        let results: Vec<CopyResult> = std::thread::scope(|sc| {
            let hs: Vec<_> = items.iter().map(|it| sc.spawn(|| copy_one(state, &root, it))).collect();
            hs.into_iter().map(|h| h.join().unwrap_or(CopyResult::Failed)).collect()
        });
        for r in results {
            if matches!(r, CopyResult::DiskFull) {
                cs.disk_low.store(true, Ordering::SeqCst);
                outcome = (TaskOutcome::Failed, Some(ERR_KEY_DISK));
            }
            let done = cs.batch_done.fetch_add(1, Ordering::SeqCst) + 1;
            state.tasks.progress(&id, done, Some(cs.batch_total.load(Ordering::SeqCst).max(done)));
        }
        if outcome.1 == Some(ERR_KEY_DISK) {
            break 'outer;
        }
    }
    cs.paused.store(false, Ordering::SeqCst);
    if outcome.0 == TaskOutcome::Done {
        cs.batch_total.store(0, Ordering::SeqCst);
        cs.batch_done.store(0, Ordering::SeqCst);
    }
    let failed = state.with_store(|s| Ok(s.library_queue_stats()?)).map(|q| q.failed).unwrap_or(0);
    let key = outcome.1.or((outcome.0 == TaskOutcome::Done && failed > 0).then_some(ERR_KEY_COPY));
    state.tasks.finish(&id, if key.is_some() && outcome.0 == TaskOutcome::Done { TaskOutcome::Failed } else { outcome.0 }, key);
}

enum CopyResult {
    Copied,
    /// Đã ghi lỗi vào hàng đợi.
    Failed,
    DiskFull,
}

fn hash_matches(path: &Path, expect: &[u8; 32]) -> bool {
    use std::io::Read;
    let Ok(mut f) = std::fs::File::open(path) else { return false };
    let mut h = blake3::Hasher::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        match f.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                h.update(&buf[..n]);
            }
            Err(_) => return false,
        }
    }
    h.finalize().as_bytes() == expect
}

fn copy_one(state: &Arc<AppState>, root: &Path, it: &QueueItem) -> CopyResult {
    let fail = |code: &'static str, retry: bool| {
        let _ = state.with_store(|s| Ok(s.library_queue_fail(&it.hash, code, retry)?));
        CopyResult::Failed
    };
    if !it.src_path.is_file() {
        return fail("source_missing", false);
    }
    let family = organized::safe_component(&it.family, "Unknown");
    let dir = root.join(&family);
    let name = it.src_path.file_name().and_then(|n| n.to_str()).unwrap_or("font.ttf").to_string();
    // đích đã có đúng nội dung (lần trước chép xong nhưng chưa kịp ghi sổ) → chỉ ghi sổ
    let first = dir.join(&name);
    let dest: PathBuf = if first.exists() && hash_matches(&first, &it.hash) {
        first
    } else {
        organized::free_dest(&dir, &name, &it.hash, &|p| p.exists())
    };
    if !dest.exists() {
        match organized::copy_verified(&it.src_path, &dest, &it.hash) {
            Ok(()) => {}
            Err((code, e)) => {
                log::warn!("chép vào Thư viện lỗi ({code}): {e}");
                return match code.as_str() {
                    "disk_full" => {
                        let _ = state.with_store(|s| Ok(s.library_queue_fail(&it.hash, "disk_full", true)?));
                        CopyResult::DiskFull
                    }
                    "adobe_managed" => fail("adobe_managed", false),
                    "verify_failed" => fail("verify_failed", true),
                    _ => fail("io", true),
                };
            }
        }
    }
    if let Err(e) = state.with_store(|s| Ok(s.register_library_copy(&it.hash, &dest)?)) {
        log::warn!("ghi bản chép Thư viện lỗi: {}", e.code);
        return fail("register", true);
    }
    let _ = state.with_store(|s| Ok(s.library_queue_done(&it.hash)?));
    CopyResult::Copied
}
