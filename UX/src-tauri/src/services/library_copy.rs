//! Library M2: hàng đợi sao chép nền vào Thư viện. Một luồng điều phối, tối đa 2 file một lúc, ưu tiên thấp (nhường khi đang tải Google
//! hoặc vừa có kích hoạt), kiểm hash từng file, hàng đợi lưu trong user.db nên sống qua lần mở lại. Dừng (tiếp tục được) khi ổ còn < 1 GB.
use std::path::{Path, PathBuf};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use fontatlas_store::{EnqueueReport, FaceKey, QueueItem};

use crate::services::cloud::{CLOUD_QUEUE_WAIT, global_gate};
use crate::services::cloud_download;
use crate::dto::library_home::{LibraryEnqueueDto, LibraryQueueDto};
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
const ERR_KEY_DISK: &str = "lib.err.diskLow";
const ERR_KEY_CLOUD: &str = "task.error.libCopyCloud";
const ERR_KEY_COPY: &str = "lib.err.copy";
const CANCEL_CONFIRM: &str = "lib.cancelConfirm";

/// Một dòng trong khay Tác vụ (theo nhóm việc `origin`).
struct OriginTask {
    task_id: String,
    total: u64,
    bytes_total: u64,
}

#[derive(Default)]
pub struct LibCopyState {
    /// Ngắt mạch offline: (số lần tải cloud hỏng liên tiếp, số lần đang tải).
    breaker: Mutex<(u32, u32)>,
    /// Cờ huỷ cho các lần tải cloud đang chạy, theo nhóm việc.
    cancels: Mutex<HashMap<String, Arc<AtomicBool>>>,
    /// Font đã được phép tải lại lúc xếp hàng (dưới ngưỡng hoặc người dùng đã đồng ý).
    approved: Mutex<std::collections::HashSet<[u8; 32]>>,
    /// Byte phải tải trong lượt này của các mục KHÔNG nằm trong `approved` (xếp lúc còn trên máy rồi bị evict).
    unapproved_bytes: std::sync::atomic::AtomicU64,
    cloud_hooks: std::sync::OnceLock<CloudHooks>,
    running: AtomicBool,
    /// Đang nhường (tải Google / kích hoạt vừa xong).
    paused: AtomicBool,
    /// Người dùng bấm Tạm dừng trong khay.
    user_paused: AtomicBool,
    disk_low: AtomicBool,
    /// Đang chuyển gốc Thư viện: bộ chép đứng yên.
    pub(crate) moving: AtomicBool,
    origins: Mutex<HashMap<String, OriginTask>>,
    /// Số bên đang nạp dần việc vào nhóm (vd chép cả thư mục): nhóm chưa được coi là xong khi còn bên nạp.
    producers: Mutex<HashMap<String, usize>>,
    last_activity: Mutex<Option<Instant>>,
    /// Đích đang được một luồng chép giữ chỗ: hai file cùng họ/cùng tên chép song song không chọn trùng đích.
    reserved: Mutex<std::collections::HashSet<String>>,
}

impl LibCopyState {
    /// 06 gọi khi bắt đầu kích hoạt hàng loạt: việc chép nhường vài giây.
    pub fn note_activity(&self) {
        *self.last_activity.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
    }
    pub(crate) fn quiet(&self) -> bool {
        self.last_activity.lock().unwrap_or_else(|e| e.into_inner()).is_none_or(|t| t.elapsed() >= ACTIVITY_QUIET)
    }
    fn producing(&self, origin: &str) -> bool {
        self.producers.lock().unwrap_or_else(|e| e.into_inner()).get(origin).is_some_and(|n| *n > 0)
    }
    /// Bắt đầu/ngừng nạp việc vào nhóm.
    pub(crate) fn produce(&self, origin: &str, on: bool) {
        let mut p = self.producers.lock().unwrap_or_else(|e| e.into_inner());
        let n = p.entry(origin.to_string()).or_insert(0);
        *n = if on { *n + 1 } else { n.saturating_sub(1) };
    }
}

fn dto(r: EnqueueReport) -> LibraryEnqueueDto {
    LibraryEnqueueDto { queued: r.queued, already: r.already, unavailable: r.unavailable, bytes: r.bytes, needs_confirm_bytes: r.needs_confirm_bytes }
}

/// Khoá khay và khoá gộp dòng của một nhóm việc: `sync:<id>` → `lib:sync:<id>`; `pin` gộp chung dòng `lib:copy`.
fn group_of(origin: &str) -> String {
    if origin == "pin" { "lib:copy".to_string() } else { format!("lib:{origin}") }
}

/// Xếp các font (theo hash) vào hàng đợi chép của nhóm `origin` và bật bộ chép nền. Idempotent. `confirmed = false` và lô > 2 GB → chưa xếp gì.
pub fn queue_origin(state: &Arc<AppState>, hashes: &[[u8; 32]], origin: &str, label: &str, confirmed: bool) -> Result<LibraryEnqueueDto, CmdError> {
    queue_origin_with(state, hashes, origin, label, confirmed, &[])
}

/// Như `queue_origin`; `forget` = (hash, đường dẫn đăng ký tạm) bỏ sau khi bản chép của hash xong.
pub fn queue_origin_with(
    state: &Arc<AppState>,
    hashes: &[[u8; 32]],
    origin: &str,
    label: &str,
    confirmed: bool,
    forget: &[([u8; 32], PathBuf)],
) -> Result<LibraryEnqueueDto, CmdError> {
    let mut uniq: Vec<[u8; 32]> = Vec::with_capacity(hashes.len());
    for h in hashes {
        if !uniq.contains(h) {
            uniq.push(*h);
        }
    }
    let limit = if confirmed { None } else { Some(CONFIRM_OVER_BYTES) };
    let rep = state.with_store(|s| Ok(s.library_enqueue(&uniq, origin, label, limit)?))?;
    if rep.queued > 0 {
        for (h, p) in forget {
            let _ = state.with_store(|s| Ok(s.library_queue_set_forget(h, p)?));
        }
        sync_tasks(state);
        start(state);
    }
    Ok(dto(rep))
}

/// Quy tắc ghim (yêu thích / kích hoạt): chép ở nền, không chờ.
pub fn queue(state: &Arc<AppState>, hashes: &[[u8; 32]], confirmed: bool) -> Result<LibraryEnqueueDto, CmdError> {
    queue_origin(state, hashes, "pin", "", confirmed)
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
    let failed: Vec<([u8; 32], String, String)> = state.with_store(|s| {
        let mut st = s.conn().prepare("SELECT hash, origin, label FROM u.library_queue WHERE state='failed'").map_err(fontatlas_store::StoreError::from)?;
        let rows = st.query_map([], |r| Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))).map_err(fontatlas_store::StoreError::from)?;
        Ok(rows.flatten().filter_map(|(h, o, l)| <[u8; 32]>::try_from(h).ok().map(|h| (h, o, l))).collect())
    })?;
    for (h, o, l) in failed {
        queue_origin(state, &[h], &o, &l, true)?;
    }
    sync_tasks(state);
    start(state);
    queue_status(state)
}

pub(crate) fn queue_status(state: &AppState) -> Result<LibraryQueueDto, CmdError> {
    let q = state.with_store(|s| Ok(s.library_queue_stats()?))?;
    Ok(LibraryQueueDto {
        pending: q.pending,
        copying: q.copying,
        failed: q.failed,
        bytes_pending: q.bytes_pending,
        paused: state.library_copy.paused.load(Ordering::SeqCst) || state.library_copy.user_paused.load(Ordering::SeqCst),
        disk_low: state.library_copy.disk_low.load(Ordering::SeqCst),
    })
}

/// Tạm dừng / tiếp tục theo ý người dùng (mọi nhóm việc chép dùng chung một công tắc).
pub fn set_user_paused(state: &Arc<AppState>, on: bool) {
    state.library_copy.user_paused.store(on, Ordering::SeqCst);
    apply_paused_state(state);
}

fn apply_paused_state(state: &AppState) {
    let cs = &state.library_copy;
    let paused = cs.paused.load(Ordering::SeqCst) || cs.user_paused.load(Ordering::SeqCst);
    for t in cs.origins.lock().unwrap_or_else(|e| e.into_inner()).values() {
        state.tasks.set_paused(&t.task_id, paused);
    }
}

/// Lúc mở app: mục `copying` còn sót về `pending`, rồi (nếu còn việc) dựng lại các dòng khay và chạy bộ chép nền.
pub fn on_boot(state: &Arc<AppState>) {
    let _ = state.with_store(|s| Ok(s.library_queue_reset_copying()?));
    sync_tasks(state);
    let pending = state.with_store(|s| Ok(s.library_queue_stats()?)).map(|q| q.pending).unwrap_or(0);
    if pending > 0 {
        start(state);
    }
}

fn new_origin_task(state: &Arc<AppState>, origin: &str, label: &str, remaining: u64, bytes: u64) -> OriginTask {
    let by_bytes = origin.starts_with("sync:");
    let (st_c, st_p, st_r) = (Arc::clone(state), Arc::clone(state), Arc::clone(state));
    let o = origin.to_string();
    let mut spec = TaskSpec::new(TaskKind::LibraryCopy, "task.libCopy")
        .group(&group_of(origin))
        .arg("name", label)
        .arg("n", remaining as i64)
        .unit(if by_bytes { TaskUnit::Bytes } else { TaskUnit::Items })
        .confirm_cancel(CANCEL_CONFIRM)
        .cancellable(Arc::new(move || cancel_origin(&st_c, &o)))
        .pausable(Arc::new(move || set_user_paused(&st_p, true)), Arc::new(move || set_user_paused(&st_r, false)));
    spec.total = Some(if by_bytes { bytes } else { remaining });
    let id = state.tasks.begin(Some(&format!("lib:{origin}")), spec, TaskState::Running);
    OriginTask { task_id: id, total: remaining, bytes_total: bytes }
}

/// Dòng khay của một nhóm đang được nạp dần (vd chép cả thư mục): tạo ngay để trả id cho giao diện. Idempotent.
pub fn begin_origin(state: &Arc<AppState>, origin: &str, label: &str, total_hint: u64) -> String {
    let mut map = state.library_copy.origins.lock().unwrap_or_else(|e| e.into_inner());
    map.entry(origin.to_string()).or_insert_with(|| new_origin_task(state, origin, label, total_hint, 0)).task_id.clone()
}

/// Gọi khi bên nạp xong: kiểm lại xem nhóm đã hết việc chưa.
pub fn poke(state: &Arc<AppState>) {
    refresh_progress(state, None);
    let pending = state.with_store(|s| Ok(s.library_queue_stats()?)).map(|q| q.pending).unwrap_or(0);
    if pending > 0 {
        start(state);
    }
}

/// Đưa các dòng khay khớp với hàng đợi: nhóm còn việc mà chưa có dòng → tạo; số tổng chỉ tăng. Dòng của nhóm đã hết việc do bộ chép gỡ.
fn sync_tasks(state: &Arc<AppState>) {
    let Ok(origins) = state.with_store(|s| Ok(s.library_queue_origins()?)) else { return };
    let cs = &state.library_copy;
    let mut map = cs.origins.lock().unwrap_or_else(|e| e.into_inner());
    for o in origins {
        if o.remaining == 0 {
            continue;
        }
        let t = map.entry(o.origin.clone()).or_insert_with(|| new_origin_task(state, &o.origin, &o.label, u64::from(o.remaining), o.bytes_remaining));
        // lô mới xếp thêm vào nhóm đang chạy: tổng tăng theo
        let done_items = t.total.saturating_sub(u64::from(o.remaining));
        if u64::from(o.remaining) + done_items > t.total {
            t.total = u64::from(o.remaining) + done_items;
        }
        if o.bytes_remaining > t.bytes_total {
            t.bytes_total = o.bytes_remaining;
        }
    }
    drop(map);
    apply_paused_state(state);
}

/// Cập nhật tiến độ từng dòng khay từ hàng đợi; nhóm hết việc (và không còn bên nạp) → gỡ dòng.
fn refresh_progress(state: &Arc<AppState>, final_outcome: Option<(TaskOutcome, &'static str)>) {
    let Ok(origins) = state.with_store(|s| Ok(s.library_queue_origins()?)) else { return };
    let cs = &state.library_copy;
    let mut map = cs.origins.lock().unwrap_or_else(|e| e.into_inner());
    let mut finished: Vec<String> = Vec::new();
    for (name, t) in map.iter() {
        let stat = origins.iter().find(|o| &o.origin == name);
        let remaining = stat.map_or(0, |o| u64::from(o.remaining));
        let failed = stat.map_or(0, |o| o.failed);
        let by_bytes = name.starts_with("sync:");
        if let Some((outcome, key)) = final_outcome {
            state.tasks.finish(&t.task_id, outcome, Some(key));
            finished.push(name.clone());
        } else if remaining == 0 && !cs.producing(name) {
            let (outcome, key) = if failed > 0 { (TaskOutcome::Failed, Some(ERR_KEY_COPY)) } else { (TaskOutcome::Done, None) };
            state.tasks.finish(&t.task_id, outcome, key);
            finished.push(name.clone());
        } else if by_bytes {
            let left = stat.map_or(0, |o| o.bytes_remaining);
            state.tasks.progress(&t.task_id, t.bytes_total.saturating_sub(left), Some(t.bytes_total));
        } else {
            state.tasks.progress(&t.task_id, t.total.saturating_sub(remaining), Some(t.total));
        }
    }
    for n in finished {
        map.remove(&n);
    }
}

/// Huỷ một nhóm việc: bỏ các mục chưa chép và gỡ dòng khay (mục đang chép dở xong rồi thôi).
pub fn cancel_origin(state: &Arc<AppState>, origin: &str) {
    let _ = state.with_store(|s| Ok(s.library_queue_cancel_origin(origin)?));
    if let Some(f) = state.library_copy.cancels.lock().unwrap_or_else(|e| e.into_inner()).remove(origin) {
        f.store(true, Ordering::SeqCst);
    }
    if let Some(t) = state.library_copy.origins.lock().unwrap_or_else(|e| e.into_inner()).remove(origin) {
        state.tasks.finish(&t.task_id, TaskOutcome::Cancelled, None);
    }
}

fn start(state: &Arc<AppState>) {
    if state.library_copy.running.swap(true, Ordering::SeqCst) {
        return;
    }
    let st = Arc::clone(state);
    let spawned = std::thread::Builder::new().name("library-copy".into()).spawn(move || {
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| run(&st)));
        if r.is_err() {
            log::warn!("bộ chép vào Thư viện panic");
        }
        st.library_copy.running.store(false, Ordering::SeqCst);
        // việc mới có thể được xếp đúng lúc luồng đang thoát: kiểm lại một lần
        let more = st.with_store(|s| Ok(s.library_queue_stats()?)).map(|q| q.pending).unwrap_or(0);
        let offline = st.library_copy.offline();
        if more > 0 && !offline && !st.library_copy.disk_low.load(Ordering::SeqCst) && r.is_ok() {
            start(&st);
        }
    });
    if spawned.is_err() {
        state.library_copy.running.store(false, Ordering::SeqCst);
    }
}

fn run(state: &Arc<AppState>) {
    let cs = &state.library_copy;
    cs.reset_breaker();
    cs.unapproved_bytes.store(0, Ordering::SeqCst);
    let mut idle_rounds = 0;
    loop {
        // nhường: người dùng tạm dừng, đang tải/đổi thư mục Google, hoặc vừa có kích hoạt
        let must_yield = || cs.moving.load(Ordering::SeqCst) || cs.user_paused.load(Ordering::SeqCst) || state.gf.busy() || !cs.quiet();
        if must_yield() {
            cs.paused.store(true, Ordering::SeqCst);
            apply_paused_state(state);
            while must_yield() {
                std::thread::sleep(Duration::from_millis(200));
            }
            cs.paused.store(false, Ordering::SeqCst);
            apply_paused_state(state);
            continue;
        }
        // gốc Library có thể đã được chuyển trong lúc worker chờ: đọc lại MỖI vòng
        let root = library_home::root(state);
        let free = (state.deps.disk_free)(&root).unwrap_or(u64::MAX);
        if free < MIN_FREE_BYTES {
            cs.disk_low.store(true, Ordering::SeqCst);
            refresh_progress(state, Some((TaskOutcome::Failed, ERR_KEY_DISK)));
            return;
        }
        let items = match state.with_store(|s| Ok(s.library_queue_take(CONCURRENCY)?)) {
            Ok(v) => v,
            Err(_) => {
                refresh_progress(state, Some((TaskOutcome::Failed, ERR_KEY_COPY)));
                return;
            }
        };
        if items.is_empty() {
            // nhóm đang được nạp dần (chép thư mục) thì chờ thêm; không thì xong
            let producing = cs.producers.lock().unwrap_or_else(|e| e.into_inner()).values().any(|n| *n > 0);
            if producing && idle_rounds < 600 {
                idle_rounds += 1;
                std::thread::sleep(Duration::from_millis(100));
                sync_tasks(state);
                continue;
            }
            refresh_progress(state, None);
            return;
        }
        idle_rounds = 0;
        let results: Vec<CopyResult> = std::thread::scope(|sc| {
            let hs: Vec<_> = items.iter().map(|it| sc.spawn(|| copy_one(state, &root, it))).collect();
            hs.into_iter().map(|h| h.join().unwrap_or(CopyResult::Failed)).collect()
        });
        sync_tasks(state);
        if results.iter().any(|r| matches!(r, CopyResult::DiskFull)) {
            cs.disk_low.store(true, Ordering::SeqCst);
            refresh_progress(state, Some((TaskOutcome::Failed, ERR_KEY_DISK)));
            return;
        }
        // offline / dịch vụ cloud tắt: dừng cả hàng đợi, mục chưa xong ở lại để "Thử lại" hoặc lần mở app sau
        if cs.offline() {
            refresh_progress(state, Some((TaskOutcome::Failed, ERR_KEY_CLOUD)));
            return;
        }
        refresh_progress(state, None);
    }
}

pub type CloudFetch = dyn Fn(&Path, &AtomicBool) -> Result<(), fontatlas_activate::EnsureLocalError> + Send + Sync;

/// Nhận diện + tải file cloud; thay được trong test (cờ dataless không giả được).
pub struct CloudHooks {
    pub is_cloud: Box<dyn Fn(&Path) -> bool + Send + Sync>,
    pub fetch: Box<CloudFetch>,
}

impl LibCopyState {
    #[doc(hidden)]
    pub fn use_cloud_hooks(&self, hooks: CloudHooks) {
        let _ = self.cloud_hooks.set(hooks);
    }

    pub(crate) fn approve_download(&self, hashes: &[[u8; 32]]) {
        self.approved.lock().unwrap_or_else(|e| e.into_inner()).extend(hashes.iter().copied());
    }

    /// Lời đồng ý chỉ cho một lần chép: chép xong, bỏ cuộc hay bị từ chối thì thu lại (evict lần sau phải xét ngưỡng lại).
    pub(crate) fn revoke_download(&self, hashes: &[[u8; 32]]) {
        let mut a = self.approved.lock().unwrap_or_else(|e| e.into_inner());
        for h in hashes {
            a.remove(h);
        }
    }

    fn breaker(&self) -> std::sync::MutexGuard<'_, (u32, u32)> {
        self.breaker.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn offline(&self) -> bool {
        self.breaker().0 >= cloud_download::MAX_CONSECUTIVE_FAILURES
    }

    fn reset_breaker(&self) {
        self.breaker().0 = 0;
    }
}

/// Kết quả bước tải trước khi chép.
enum Download {
    Ready,
    /// Chưa thử (ngắt mạch đang chờ kết quả các lần đang tải): trả mục về hàng đợi.
    NotTried,
    /// Người dùng huỷ nhóm việc.
    Cancelled,
    /// Vượt ngưỡng mà chưa được đồng ý: để lỗi, "Đồng bộ" lại sẽ hỏi.
    NeedsConfirm,
    Failed,
}

/// File còn trên cloud thì tải trọn trước khi chép (chỉ ĐỌC file của người dùng).
fn ensure_downloaded(state: &AppState, it: &QueueItem) -> Download {
    let cs = &state.library_copy;
    let p = it.src_path.as_path();
    let hooks = cs.cloud_hooks.get();
    if !hooks.map_or_else(|| cloud_download::is_cloud_only(p), |h| (h.is_cloud)(p)) {
        return Download::Ready;
    }
    let counted = !cs.approved.lock().unwrap_or_else(|e| e.into_inner()).contains(&it.hash);
    if counted {
        let total = cs.unapproved_bytes.fetch_add(it.bytes, Ordering::SeqCst).saturating_add(it.bytes);
        // bản tải ghi vào ổ chứa file nguồn, bản chép vào ổ Library
        let free_at = |d: &Path| (state.deps.disk_free)(d).unwrap_or(0);
        let free = free_at(&library_home::root(state)).min(p.parent().map_or(0, free_at));
        if cloud_download::too_big_to_copy(total, free) {
            cs.unapproved_bytes.fetch_sub(it.bytes, Ordering::SeqCst);
            return Download::NeedsConfirm;
        }
    }
    let result = fetch_cloud(state, it);
    // chỉ cộng byte thật sự đã tải về
    if counted && !matches!(result, Download::Ready) {
        cs.unapproved_bytes.fetch_sub(it.bytes, Ordering::SeqCst);
    }
    result
}

fn fetch_cloud(state: &AppState, it: &QueueItem) -> Download {
    use fontatlas_activate::EnsureLocalError as E;
    let cs = &state.library_copy;
    let p = it.src_path.as_path();
    let hooks = cs.cloud_hooks.get();
    let cancel = Arc::clone(cs.cancels.lock().unwrap_or_else(|e| e.into_inner()).entry(it.origin.clone()).or_default());
    {
        // không mở quá số lần còn lại của ngắt mạch: offline thì đúng MAX lần thử rồi dừng
        let mut b = cs.breaker();
        if b.0 + b.1 >= cloud_download::MAX_CONSECUTIVE_FAILURES {
            return Download::NotTried;
        }
        b.1 += 1;
    }
    // `None` = hết chỗ trong cổng chung: không nói gì về mạng
    let r = match hooks {
        Some(h) => Some((h.fetch)(p, &cancel)),
        None => global_gate().acquire_unless(CLOUD_QUEUE_WAIT, &cancel).map(|permit| cloud_download::materialize(p, cloud_download::BULK_FILE_TIMEOUT, permit, &cancel)),
    };
    let mut b = cs.breaker();
    b.1 = b.1.saturating_sub(1);
    match r {
        Some(Ok(())) => {
            b.0 = 0;
            Download::Ready
        }
        Some(Err(E::Cancelled)) => Download::Cancelled,
        None if cancel.load(Ordering::SeqCst) => Download::Cancelled,
        None | Some(Err(E::Missing)) => Download::Failed,
        Some(Err(_)) => {
            b.0 += 1;
            Download::Failed
        }
    }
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

fn copy_one(state: &Arc<AppState>, _root: &Path, it: &QueueItem) -> CopyResult {
    // đọc lại ngay lúc chép (không dùng gốc của đầu vòng): đang chuyển Library thì không ghi gì
    if state.library_copy.moving.load(Ordering::SeqCst) {
        let _ = state.with_store(|s| Ok(s.library_queue_fail(&it.hash, "moving", true)?));
        return CopyResult::Failed;
    }
    let root = library_home::root(state);
    let root = root.as_path();
    let fail = |code: &'static str, retry: bool| {
        if !retry {
            state.library_copy.revoke_download(&[it.hash]);
        }
        let _ = state.with_store(|s| Ok(s.library_queue_fail(&it.hash, code, retry)?));
        CopyResult::Failed
    };
    match ensure_downloaded(state, it) {
        Download::Ready => {}
        Download::NotTried => {
            let _ = state.with_store(|s| Ok(s.library_queue_release(&it.hash)?));
            return CopyResult::Failed;
        }
        Download::Cancelled => {
            state.library_copy.revoke_download(&[it.hash]);
            let _ = state.with_store(|s| {
                s.library_queue_fail(&it.hash, "cancelled", false)?;
                Ok(s.library_queue_cancel_origin(&it.origin)?)
            });
            return CopyResult::Failed;
        }
        Download::NeedsConfirm => return fail("cloud_not_downloaded", false),
        Download::Failed => return fail("cloud_not_downloaded", true),
    }
    if !it.src_path.is_file() {
        return fail("source_missing", false);
    }
    let family = organized::safe_component(&it.family, "Unknown");
    let dir = root.join(&family);
    let name = it.src_path.file_name().and_then(|n| n.to_str()).unwrap_or("font.ttf").to_string();
    // đích đã có đúng nội dung (lần trước chép xong nhưng chưa kịp ghi sổ) → chỉ ghi sổ
    let first = dir.join(&name);
    let reuse = first.exists() && hash_matches(&first, &it.hash);
    // chọn đích + giữ chỗ trong CÙNG một lần khoá: hai mục song song không bao giờ chọn chung một đường dẫn
    let dest: PathBuf = if reuse {
        first
    } else {
        let mut res = state.library_copy.reserved.lock().unwrap_or_else(|e| e.into_inner());
        // APFS/NTFS không phân biệt hoa thường: giữ chỗ theo tên hạ chữ thường
        let key = |p: &Path| p.to_string_lossy().to_lowercase();
        let d = organized::free_dest(&dir, &name, &it.hash, &|p| p.exists() || res.contains(&key(p)));
        res.insert(key(&d));
        d
    };
    let release = |d: &Path| {
        state.library_copy.reserved.lock().unwrap_or_else(|e| e.into_inner()).remove(&d.to_string_lossy().to_lowercase());
    };
    let r = copy_to(state, it, &dest);
    release(&dest);
    r
}

fn copy_to(state: &Arc<AppState>, it: &QueueItem, dest: &Path) -> CopyResult {
    let fail = |code: &'static str, retry: bool| {
        let _ = state.with_store(|s| Ok(s.library_queue_fail(&it.hash, code, retry)?));
        CopyResult::Failed
    };
    let dest = dest.to_path_buf();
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
    state.library_copy.reset_breaker();
    state.library_copy.revoke_download(&[it.hash]);
    CopyResult::Copied
}

#[cfg(test)]
mod download_consent_tests {
    use super::*;
    use crate::services::activation::NoActivation;
    use crate::services::boot;
    use crate::state::{AppDirs, Deps};

    const SIZE: u64 = 1 << 20;

    /// Ổ chỉ đủ cho MỘT font chưa được đồng ý (còn lại phải ≥ 5 GB, tính cả bản tải lẫn bản chép).
    /// Cloud giả: mọi file còn trên cloud; tên chứa "offline" thì tải lỗi, còn lại tải được.
    fn state(dir: &Path) -> Arc<AppState> {
        let mut deps = Deps::production();
        deps.disk_free = Box::new(|_| Ok(cloud_download::AUTO_MIN_FREE_AFTER + 3 * SIZE));
        let st = AppState::with_deps(AppDirs::under(&dir.join("data")), Box::new(NoActivation), deps);
        boot::run_boot(&st);
        st.library_copy.use_cloud_hooks(CloudHooks {
            is_cloud: Box::new(|_| true),
            fetch: Box::new(|p, _| if p.to_string_lossy().contains("offline") { Err(fontatlas_activate::EnsureLocalError::Missing) } else { Ok(()) }),
        });
        st
    }

    fn item(n: u8, name: &str) -> QueueItem {
        QueueItem { hash: [n; 32], src_path: PathBuf::from(format!("/khong-co/{name}.ttf")), family: "F".into(), bytes: SIZE, origin: "pin".into() }
    }

    fn counted(st: &AppState) -> u64 {
        st.library_copy.unapproved_bytes.load(Ordering::SeqCst)
    }

    #[test]
    fn only_bytes_that_really_arrived_stay_in_the_unapproved_total() {
        let d = tempfile::tempdir().unwrap();
        let st = state(d.path());
        assert!(matches!(ensure_downloaded(&st, &item(1, "offline")), Download::Failed));
        assert_eq!(counted(&st), 0, "tải lỗi thì trừ lại");
        assert!(matches!(ensure_downloaded(&st, &item(2, "b")), Download::Ready));
        assert_eq!(counted(&st), SIZE);
        assert!(matches!(ensure_downloaded(&st, &item(3, "c")), Download::NeedsConfirm));
        assert_eq!(counted(&st), SIZE, "mục bị chặn không được cộng");
    }

    #[test]
    fn consent_skips_the_limit_until_it_is_revoked() {
        let d = tempfile::tempdir().unwrap();
        let st = state(d.path());
        let items = [item(1, "a"), item(2, "b")];
        st.library_copy.approve_download(&[items[0].hash, items[1].hash]);
        for it in &items {
            assert!(matches!(ensure_downloaded(&st, it), Download::Ready));
        }
        assert_eq!(counted(&st), 0);
        st.library_copy.revoke_download(&[items[1].hash]);
        assert!(matches!(ensure_downloaded(&st, &item(3, "c")), Download::Ready));
        assert!(matches!(ensure_downloaded(&st, &items[1]), Download::NeedsConfirm), "đã thu hồi thì xét ngưỡng như mới");
        assert!(matches!(ensure_downloaded(&st, &items[0]), Download::Ready), "mục khác giữ lời đồng ý");
    }

    #[test]
    fn a_permanent_failure_revokes_consent_but_a_retryable_one_keeps_it() {
        let d = tempfile::tempdir().unwrap();
        let st = state(d.path());
        let approved = |h: [u8; 32]| st.library_copy.approved.lock().unwrap().contains(&h);
        let (retry, gone) = (item(1, "offline"), item(2, "mat"));
        st.library_copy.approve_download(&[retry.hash, gone.hash]);
        // tải lỗi: còn thử lại
        assert!(matches!(copy_one(&st, d.path(), &retry), CopyResult::Failed));
        assert!(approved(retry.hash));
        // tải "được" nhưng file nguồn không còn: bỏ hẳn
        assert!(matches!(copy_one(&st, d.path(), &gone), CopyResult::Failed));
        assert!(!approved(gone.hash));
    }
}
