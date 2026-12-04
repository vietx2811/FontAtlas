//! "Tải về máy": đưa các font còn là placeholder trên ổ cloud của MỘT nguồn về máy, có tiến độ, huỷ được, giới hạn đồng thời
//! (dùng lại `CloudGate` của xem trước), xong thì quét lại nguồn để font hiện ra. Việc đọc thật nằm ở `fontatlas_activate`
//! (đọc hết file để hệ điều hành tải; stub iCloud kiểu cũ thì xin `startDownloadingUbiquitousItemAtURL`).
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::{Duration, Instant};

use fontatlas_activate::{EnsureLocalError, FileProbe};
use fontatlas_store::SourceKind;

use crate::dto::library::{CloudDownloadProgressDto, CloudDownloadReportDto};
use crate::dto::tasks::{TaskKind, TaskOutcome, TaskState};
use crate::error::CmdError;
use crate::services::tasks::{TaskGuard, TaskSpec};
use crate::services::cloud::{CLOUD_QUEUE_WAIT, CloudGate, MAX_CLOUD_DOWNLOADS, Permit, global_gate};
use crate::state::AppState;

/// Hạn chót cho MỘT font khi người dùng chủ động bấm tải (lâu hơn hạn xem trước 30 s: việc chạy nền, mạng chậm vẫn đáng chờ).
pub const BULK_FILE_TIMEOUT: Duration = Duration::from_secs(120);

/// Số luồng tải của MỘT lần \"Tải về máy\": chừa 1 chỗ của cổng chung cho xem trước (tổng toàn app vẫn ≤ `MAX_CLOUD_DOWNLOADS`).
pub const BULK_WORKERS: usize = MAX_CLOUD_DOWNLOADS - 1;

/// Cờ huỷ của các lần tải đang chạy, theo `source_id`.
#[derive(Default)]
pub struct CloudJobs {
    running: Mutex<HashMap<i64, Arc<AtomicBool>>>,
    /// File mà lượt TỰ tải đã lỗi hoặc người dùng đã huỷ: không tự thử lại trong phiên này (bấm "Tải về máy" thì thử lại hết).
    skip: Mutex<HashSet<PathBuf>>,
    /// Nguồn quá lớn để tự tải: chờ người dùng đồng ý (số font, byte).
    confirm: Mutex<HashMap<i64, (u32, u64)>>,
    /// Đồng bộ vào Library cần tải LẠI font đã bị evict và vượt ngưỡng (giữ riêng: `plan_auto` thay cả `confirm`).
    sync_ask: Mutex<HashMap<i64, (u32, u64)>>,
    /// Người dùng đã đồng ý (số byte đã duyệt): dùng cho đúng MỘT lượt đồng bộ.
    sync_ok: Mutex<HashMap<i64, u64>>,
}

impl CloudJobs {
    /// Đăng ký lần tải cho nguồn; `None` nếu nguồn đã có lần tải đang chạy.
    pub(crate) fn begin(&self, id: i64) -> Option<(Arc<AtomicBool>, JobGuard<'_>)> {
        let mut m = self.running.lock().unwrap_or_else(|e| e.into_inner());
        if m.contains_key(&id) {
            return None;
        }
        let flag = Arc::new(AtomicBool::new(false));
        m.insert(id, Arc::clone(&flag));
        Some((flag, JobGuard { jobs: self, id }))
    }

    /// Huỷ lần tải của nguồn; true nếu có lần đang chạy.
    pub fn cancel(&self, id: i64) -> bool {
        match self.running.lock().unwrap_or_else(|e| e.into_inner()).get(&id) {
            Some(f) => {
                f.store(true, Ordering::SeqCst);
                true
            }
            None => false,
        }
    }

    pub fn needs_confirm(&self, id: i64) -> Option<(u32, u64)> {
        let sync = self.sync_ask.lock().unwrap_or_else(|e| e.into_inner()).get(&id).copied();
        sync.or_else(|| self.confirm.lock().unwrap_or_else(|e| e.into_inner()).get(&id).copied())
    }

    /// Có lần "Tải về máy" nào đang chạy, kể cả lượt tự tải (việc nền khác nên nhường mạng).
    pub fn any_running(&self) -> bool {
        !self.running.lock().unwrap_or_else(|e| e.into_inner()).is_empty()
    }

    pub fn is_running(&self, id: i64) -> bool {
        self.running.lock().unwrap_or_else(|e| e.into_inner()).contains_key(&id)
    }
}

pub(crate) struct JobGuard<'a> {
    jobs: &'a CloudJobs,
    id: i64,
}

impl Drop for JobGuard<'_> {
    fn drop(&mut self) {
        self.jobs.running.lock().unwrap_or_else(|e| e.into_inner()).remove(&self.id);
    }
}

/// Ngần này font lỗi LIÊN TIẾP (offline, dịch vụ cloud tắt…) thì dừng cả lượt: mỗi font chờ tới 120 s, không ngắt thì thư viện lớn mất hàng giờ.
pub const MAX_CONSECUTIVE_FAILURES: u32 = 3;

/// Một font: `Ok` hoặc mã lỗi ổn định.
type FetchResult = Result<(), String>;
/// Tải một font, giữ `Permit` tới hết lần đọc thật; dừng sớm với `Cancelled` khi cờ huỷ bật.
pub type Fetch<'a> = dyn Fn(&Path, Permit, &AtomicBool) -> Result<(), EnsureLocalError> + Sync + 'a;

/// Lõi thuần (không biết AppState): tải `paths` bằng tối đa `gate.max` luồng, báo tiến độ ở luồng gọi, dừng nhận việc mới khi `cancel`.
pub fn run(
    paths: &[PathBuf],
    gate: &Arc<CloudGate>,
    workers: usize,
    cancel: &AtomicBool,
    fetch: &Fetch<'_>,
    progress: &mut dyn FnMut(CloudDownloadProgressDto),
) -> CloudDownloadReportDto {
    run_turns(paths, gate, workers, cancel, &|_, _| true, fetch, progress)
}

/// "Đến lượt chưa?" — được hỏi TRƯỚC khi xin chỗ trong cổng (có thể ngủ để nhường việc khác); false = dừng hẳn.
/// Tham số: cờ huỷ của người gọi, cờ ngắt mạch (đang ngủ mà một trong hai bật thì trả false ngay).
pub type Turn<'a> = dyn Fn(&AtomicBool, &AtomicBool) -> bool + Sync + 'a;

pub fn run_turns(
    paths: &[PathBuf],
    gate: &Arc<CloudGate>,
    workers: usize,
    cancel: &AtomicBool,
    turn: &Turn<'_>,
    fetch: &Fetch<'_>,
    progress: &mut dyn FnMut(CloudDownloadProgressDto),
) -> CloudDownloadReportDto {
    let total = paths.len() as u32;
    let (mut downloaded, mut failed) = (0u32, 0u32);
    let mut first_failure_code: Option<String> = None;
    let next = AtomicUsize::new(0);
    // ngắt mạch chỉ chặn nhận file MỚI; lần đang chạy tự kết thúc theo hạn của nó, `cancel` của người gọi không bị đụng
    // đếm ngay trong worker (trước khi lấy file kế) để lượt dừng đúng lúc dù luồng nhận kết quả chậm
    let (streak, stop) = (AtomicUsize::new(0), AtomicBool::new(false));
    // `turn` từ chối không vì huỷ/ngắt mạch (app đang thoát): lượt dở dang, không được báo "Xong"
    let halted = AtomicBool::new(false);
    let (tx, rx) = mpsc::channel::<FetchResult>();
    std::thread::scope(|sc| {
        for _ in 0..workers.max(1).min(paths.len().max(1)) {
            let tx = tx.clone();
            let next = &next;
            let (stop, streak, halted) = (&stop, &streak, &halted);
            sc.spawn(move || {
                loop {
                    if cancel.load(Ordering::SeqCst) || stop.load(Ordering::SeqCst) {
                        break;
                    }
                    let i = next.fetch_add(1, Ordering::SeqCst);
                    let Some(path) = paths.get(i) else { break };
                    if !turn(cancel, stop) {
                        if !cancel.load(Ordering::SeqCst) && !stop.load(Ordering::SeqCst) {
                            halted.store(true, Ordering::SeqCst);
                        }
                        break;
                    }
                    let r = match gate.acquire_unless(CLOUD_QUEUE_WAIT, cancel) {
                        None if cancel.load(Ordering::SeqCst) => break,
                        None => Err("cloud_busy".to_string()),
                        Some(_) if stop.load(Ordering::SeqCst) => break,
                        Some(permit) => match fetch(path, permit, cancel) {
                            Err(EnsureLocalError::Cancelled) => break, // huỷ giữa chừng: không phải lỗi của font này
                            other => other.map_err(|e| e.code().to_string()),
                        },
                    };
                    match &r {
                        Ok(()) => streak.store(0, Ordering::SeqCst),
                        // hết chỗ trong cổng hay file đã xoá không nói gì về mạng
                        Err(code) if code != "cloud_busy" && code != "missing" => {
                            if streak.fetch_add(1, Ordering::SeqCst) + 1 >= MAX_CONSECUTIVE_FAILURES as usize {
                                stop.store(true, Ordering::SeqCst);
                            }
                        }
                        Err(_) => {}
                    }
                    if tx.send(r).is_err() {
                        break;
                    }
                }
            });
        }
        drop(tx);
        // luồng gọi nhận kết quả tới khi mọi worker xong
        for r in rx {
            match r {
                Ok(()) => downloaded += 1,
                Err(code) => {
                    failed += 1;
                    first_failure_code.get_or_insert(code);
                }
            }
            progress(CloudDownloadProgressDto { done: downloaded + failed, total, failed });
        }
    });
    let cancelled = (cancel.load(Ordering::SeqCst) || halted.load(Ordering::SeqCst)) && downloaded + failed < total;
    let stopped = stop.load(Ordering::SeqCst) && downloaded + failed < total;
    CloudDownloadReportDto { total, downloaded, failed, cancelled, stopped, rescan_queued: false, first_failure_code }
}

/// Tải thật một font: file dataless → đọc để kích tải; stub iCloud kiểu cũ → xin hệ thống tải rồi chờ stub biến thành file.
pub fn materialize(path: &Path, timeout: Duration, permit: Permit, cancel: &AtomicBool) -> Result<(), EnsureLocalError> {
    materialize_by(
        path,
        timeout,
        permit,
        cancel,
        fontatlas_activate::ensure_local_holding_cancellable::<Arc<Permit>>,
        request_ubiquitous_download,
        fontatlas_activate::probe_file,
    )
}

/// `permit` được giữ tới khi hàm trả về — kể cả vòng xin tải/chờ của stub iCloud — để số lần tải thật đồng thời không vượt cổng.
pub(crate) fn materialize_by(
    path: &Path,
    timeout: Duration,
    permit: Permit,
    cancel: &AtomicBool,
    ensure: impl Fn(&Path, Duration, Arc<Permit>, &AtomicBool) -> Result<(), EnsureLocalError>,
    start_download: impl Fn(&Path) -> Result<(), String>,
    probe: impl Fn(&Path) -> FileProbe,
) -> Result<(), EnsureLocalError> {
    let began = Instant::now();
    let permit = Arc::new(permit);
    match ensure(path, timeout, Arc::clone(&permit), cancel) {
        Err(EnsureLocalError::PlaceholderStub) => {}
        other => return other,
    }
    // chỉ còn stub `.Tên.ttf.icloud`: không có file thật để đọc. `permit` vẫn trong tay tới hết vòng chờ bên dưới.
    if cancel.load(Ordering::SeqCst) {
        return Err(EnsureLocalError::Cancelled);
    }
    start_download(path).map_err(EnsureLocalError::Io)?;
    loop {
        match probe(path) {
            FileProbe::Ready => return Ok(()),
            FileProbe::Missing => return Err(EnsureLocalError::Missing),
            FileProbe::NotDownloaded => {}
        }
        if cancel.load(Ordering::SeqCst) {
            return Err(EnsureLocalError::Cancelled);
        }
        if began.elapsed() >= timeout {
            return Err(EnsureLocalError::Timeout);
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// macOS: `NSFileManager.startDownloadingUbiquitousItemAtURL:error:` (Finder "Download Now"). Nơi khác: không hỗ trợ.
#[cfg(target_os = "macos")]
fn request_ubiquitous_download(path: &Path) -> Result<(), String> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};
    let p = path.to_str().ok_or("đường dẫn không phải UTF-8")?;
    let url = NSURL::fileURLWithPath(&NSString::from_str(p));
    NSFileManager::defaultManager().startDownloadingUbiquitousItemAtURL_error(&url).map_err(|e| e.localizedDescription().to_string())
}

#[cfg(not(target_os = "macos"))]
fn request_ubiquitous_download(_path: &Path) -> Result<(), String> {
    Err("tải font iCloud kiểu cũ chỉ hỗ trợ macOS".into())
}

/// Nguồn của `source_id` → danh sách font chưa tải. Lỗi: `not_found` (id lạ), `source_unavailable` (thư mục không còn).
fn pending(state: &AppState, source_id: i64) -> Result<Vec<PathBuf>, CmdError> {
    let src = state.with_user(|u| Ok(u.source(source_id)?))?;
    let path = src.path.as_deref().filter(|p| crate::services::sources::root_available(p)).ok_or_else(|| {
        CmdError::new("source_unavailable", format!("thư mục của nguồn “{}” hiện không truy cập được", src.name))
            .with_detail(serde_json::json!({ "sourceId": source_id, "name": src.name }))
    })?;
    Ok(fontatlas_store::cloud_placeholders(Path::new(path)))
}

/// "Tải về máy" cho một nguồn. Trả báo cáo; xong (không phải huỷ trơn) thì xếp quét lại nguồn.
pub fn download_source(
    state: &Arc<AppState>,
    source_id: i64,
    progress: &mut dyn FnMut(CloudDownloadProgressDto),
) -> Result<CloudDownloadReportDto, CmdError> {
    download_source_with(state, source_id, &|p, permit, cancel| materialize(p, BULK_FILE_TIMEOUT, permit, cancel), progress)
}

/// Như `download_source` nhưng thay được cách tải (test không cần ổ cloud thật).
pub fn download_source_with(
    state: &Arc<AppState>,
    source_id: i64,
    fetch: &Fetch<'_>,
    progress: &mut dyn FnMut(CloudDownloadProgressDto),
) -> Result<CloudDownloadReportDto, CmdError> {
    let Some((cancel, _guard)) = state.cloud_jobs.begin(source_id) else {
        return Err(CmdError::busy("nguồn này đang tải về máy"));
    };
    let paths = pending(state, source_id)?;
    // người dùng chủ động tải: đồng ý luôn phần đang chờ và thử lại cả file từng lỗi
    state.cloud_jobs.confirm.lock().unwrap_or_else(|e| e.into_inner()).remove(&source_id);
    state.cloud_jobs.skip.lock().unwrap_or_else(|e| e.into_inner()).retain({
        let wanted: HashSet<&PathBuf> = paths.iter().collect();
        move |p| !wanted.contains(p)
    });
    let asked = state.cloud_jobs.sync_ask.lock().unwrap_or_else(|e| e.into_inner()).remove(&source_id).map(|a| a.1);
    // đồng ý tải = bỏ lựa chọn từ chối trước đó
    state.with_user(|u| Ok(u.set_setting(&declined_key(source_id), "")?))?;
    let report = download_paths(state, source_id, paths, &cancel, &|_, _| true, fetch, progress)?;
    if let Some(bytes) = asked
        && !cancel.load(Ordering::SeqCst)
    {
        state.cloud_jobs.sync_ok.lock().unwrap_or_else(|e| e.into_inner()).insert(source_id, bytes);
        let _ = crate::services::library_ops::sync(state, source_id);
    }
    Ok(report)
}

/// Tải rồi chép vào Library: ngưỡng 1 GB tính phần TẢI, phần ổ trống tính cả bản tải lẫn bản chép.
pub fn too_big_to_copy(bytes: u64, free: u64) -> bool {
    too_big_for_auto(bytes, free.saturating_sub(bytes))
}

fn declined_key(source_id: i64) -> String {
    format!("cloud_declined:{source_id}")
}

/// Dấu của tập file đang nằm trên cloud: đổi tập thì lựa chọn "không tải" hết hiệu lực.
fn cloud_signature(state: &AppState, source_id: i64, probe: fontatlas_store::PlaceholderProbe) -> Result<String, CmdError> {
    let src = state.with_user(|u| Ok(u.source(source_id)?))?;
    let mut paths = state.with_store(|s| Ok(s.cloud_only_paths(source_id)?))?;
    if let Some(root) = src.path.as_deref().filter(|p| crate::services::sources::root_available(p)) {
        let unseen = state.with_store(|s| Ok(s.cloud_unseen_files(Path::new(root), probe)?))?;
        paths.extend(unseen.into_iter().map(|f| f.0.to_string_lossy().into_owned()));
    }
    paths.sort();
    paths.dedup();
    Ok(blake3::hash(paths.join("\n").as_bytes()).to_hex().to_string())
}

pub(crate) fn is_declined(state: &AppState, source_id: i64, probe: fontatlas_store::PlaceholderProbe) -> Result<bool, CmdError> {
    let saved = state.with_user(|u| Ok(u.setting(&declined_key(source_id))?))?.filter(|s| !s.is_empty());
    Ok(match saved {
        Some(s) => s == cloud_signature(state, source_id, probe)?,
        None => false,
    })
}

/// Người dùng trả lời "không tải": không hỏi lại cho tới khi tập file trên cloud của nguồn đổi.
pub fn decline(state: &AppState, source_id: i64) -> Result<(), CmdError> {
    let sig = cloud_signature(state, source_id, &fontatlas_store::os_placeholder)?;
    state.with_user(|u| Ok(u.set_setting(&declined_key(source_id), &sig)?))?;
    state.cloud_jobs.confirm.lock().unwrap_or_else(|e| e.into_inner()).remove(&source_id);
    state.cloud_jobs.sync_ask.lock().unwrap_or_else(|e| e.into_inner()).remove(&source_id);
    Ok(())
}

impl CloudJobs {
    pub(crate) fn take_sync_ok(&self, id: i64) -> Option<u64> {
        self.sync_ok.lock().unwrap_or_else(|e| e.into_inner()).remove(&id)
    }

    /// Đồng bộ muốn tải lại `count` font (`bytes`): `true` = được phép (đã đồng ý, hoặc dưới ngưỡng); `false` = ghi câu hỏi.
    pub(crate) fn allow_sync_download(&self, id: i64, approved: Option<u64>, count: u32, bytes: u64, free: u64) -> bool {
        let ok = approved.is_some_and(|a| bytes <= a) || count == 0 || !too_big_to_copy(bytes, free);
        let mut ask = self.sync_ask.lock().unwrap_or_else(|e| e.into_inner());
        if ok {
            ask.remove(&id);
        } else {
            ask.insert(id, (count, bytes));
        }
        ok
    }
}

fn download_paths(
    state: &Arc<AppState>,
    source_id: i64,
    paths: Vec<PathBuf>,
    cancel: &Arc<AtomicBool>,
    turn: &Turn<'_>,
    fetch: &Fetch<'_>,
    progress: &mut dyn FnMut(CloudDownloadProgressDto),
) -> Result<CloudDownloadReportDto, CmdError> {
    progress(CloudDownloadProgressDto { done: 0, total: paths.len() as u32, failed: 0 });
    // không còn file nào cần tải: trả 0 ngay, KHÔNG tạo việc (khay không nháy "Tải từ cloud — Xong" cho một việc rỗng)
    if paths.is_empty() {
        return Ok(CloudDownloadReportDto { total: 0, downloaded: 0, failed: 0, cancelled: false, stopped: false, rescan_queued: false, first_failure_code: None });
    }
    // khay "Tác vụ": huỷ chỉ đặt cờ; file đang tải dở dừng theo `cancel`, file đã về giữ nguyên (không mất gì → huỷ ngay, không xác nhận)
    let name = state.with_user(|u| Ok(u.source(source_id)?)).map(|s| s.name).unwrap_or_default();
    let flag = Arc::clone(cancel);
    let spec = TaskSpec::new(TaskKind::CloudDownload, "task.cloudDownload")
        .arg("source", name)
        .group(&format!("cloudDownload:{source_id}"))
        .total(Some(paths.len() as u64))
        .cancellable(Arc::new(move || flag.store(true, Ordering::SeqCst)));
    let task = TaskGuard::new(&state.tasks, state.tasks.begin(None, spec, TaskState::Running), "task.error.cloudDownload");
    // cổng CHUNG của cả app: nhiều nguồn tải cùng lúc hay đang xem trước cũng không vượt MAX_CLOUD_DOWNLOADS lần tải thật
    let total = paths.len() as u64;
    let mut report = run_turns(&paths, global_gate(), BULK_WORKERS, cancel, turn, fetch, &mut |p| {
        task.progress(p.done as u64, Some(total));
        progress(p);
    });
    task.end(if report.cancelled {
        TaskOutcome::Cancelled
    } else if report.stopped {
        TaskOutcome::Failed
    } else {
        TaskOutcome::Done
    });
    // có font mới về máy (kể cả khi huỷ giữa chừng) → quét lại đúng nguồn này để chúng hiện ra; nguồn đang quét thì xếp
    // thêm một lượt sau lượt hiện tại (lượt đó có thể đã đi qua chỗ vừa đổi). `rescan_queued` chỉ true khi thật sự đã xếp.
    if report.downloaded > 0 {
        report.rescan_queued = state.scans.enqueue_follow_up(state, &[source_id]);
    }
    Ok(report)
}

/// Công tắc "Tự tải font từ cloud" (mặc định BẬT).
pub const SETTING_AUTO: &str = "cloud_auto_download";
/// Tổng dự kiến lớn hơn ngần này thì hỏi trước.
pub const AUTO_CONFIRM_BYTES: u64 = 1 << 30;
/// Dung lượng trống còn lại sau khi tải thấp hơn ngần này thì hỏi trước.
pub const AUTO_MIN_FREE_AFTER: u64 = 5 << 30;

/// Stub `.icloud` kiểu cũ không cho biết cỡ: tính mỗi file chừng này để ngưỡng 1 GB vẫn có tác dụng.
pub const STUB_ESTIMATE_BYTES: u64 = 2 << 20;

pub fn too_big_for_auto(bytes: u64, free: u64) -> bool {
    bytes > AUTO_CONFIRM_BYTES || free.saturating_sub(bytes) < AUTO_MIN_FREE_AFTER
}

/// Việc tự tải của một nguồn.
pub struct AutoPlan {
    pub source_id: i64,
    pub paths: Vec<PathBuf>,
}

/// Nguồn nào có font mới còn trên cloud thì tải (sau mỗi lượt quét). Chỉ stat; nguồn quá lớn chỉ được ghi vào `confirm`.
pub fn plan_auto(state: &AppState) -> Result<Vec<AutoPlan>, CmdError> {
    plan_auto_with(state, &fontatlas_store::os_placeholder, &|p| (state.deps.disk_free)(p).ok())
}

/// `free` = dung lượng trống; `None` (không đọc được) coi như hết chỗ → hỏi trước.
pub fn plan_auto_with(state: &AppState, probe: fontatlas_store::PlaceholderProbe, free: &dyn Fn(&Path) -> Option<u64>) -> Result<Vec<AutoPlan>, CmdError> {
    let on = state.with_user(|u| Ok(u.setting(SETTING_AUTO)?.as_deref() != Some("0")))?;
    let mut plans = Vec::new();
    let mut ask = HashMap::new();
    if on {
        for src in state.with_user(|u| Ok(u.sources()?))? {
            if !src.enabled || !matches!(src.kind, SourceKind::Directory | SourceKind::Library) {
                continue;
            }
            let Some(root) = src.path.as_deref().filter(|p| crate::services::sources::root_available(p)) else { continue };
            // `cloud_only_count` = 0 ⇒ lần quét gần nhất không thấy placeholder: khỏi đi cây lần nữa
            if state.with_store(|s| Ok(s.cloud_only_count(src.id)?))? == 0 || is_declined(state, src.id, probe)? {
                continue;
            }
            let found = state.with_store(|s| Ok(s.cloud_unseen_files(Path::new(root), probe)?))?;
            let skip = state.cloud_jobs.skip.lock().unwrap_or_else(|e| e.into_inner());
            let found: Vec<(PathBuf, u64)> = found.into_iter().filter(|(p, _)| !skip.contains(p)).collect();
            drop(skip);
            if found.is_empty() {
                continue;
            }
            let bytes: u64 = found.iter().map(|f| if f.1 == 0 { STUB_ESTIMATE_BYTES } else { f.1 }).sum();
            // thư mục sẽ được chép vào Library: cần chỗ cho cả bản tải về lẫn bản chép
            let root_free = free(Path::new(root)).unwrap_or(0);
            let too_big = if crate::services::library_ops::auto_sync_on(state, src.id) {
                // bản chép nằm ở ổ của Library, bản tải về ở ổ của thư mục cloud: ổ nào chật hơn thì quyết định
                let lib = crate::services::library_home::root(state);
                too_big_to_copy(bytes, root_free.min(free(&lib).unwrap_or(0)))
            } else {
                too_big_for_auto(bytes, root_free)
            };
            if too_big {
                ask.insert(src.id, (found.len() as u32, bytes));
            } else {
                plans.push(AutoPlan { source_id: src.id, paths: found.into_iter().map(|f| f.0).collect() });
            }
        }
    }
    *state.cloud_jobs.confirm.lock().unwrap_or_else(|e| e.into_inner()) = ask;
    Ok(plans)
}

/// Tải theo kế hoạch trên một luồng nền, lần lượt từng nguồn; nhường khi đang tải Google hoặc vừa kích hoạt (như chép vào Library).
pub fn start_auto(state: &Arc<AppState>, plans: Vec<AutoPlan>) {
    if plans.is_empty() {
        return;
    }
    let state = Arc::clone(state);
    let _ = std::thread::Builder::new().name("fontatlas-cloud-auto".into()).spawn(move || {
        for plan in plans {
            if state.scans.is_shutting_down() {
                break;
            }
            // nhường Google/kích hoạt TRƯỚC khi lấy chỗ trong cổng (không giữ chỗ của xem trước trong lúc ngủ)
            let turn = |cancel: &AtomicBool, stop: &AtomicBool| loop {
                if cancel.load(Ordering::SeqCst) || stop.load(Ordering::SeqCst) || state.scans.is_shutting_down() {
                    return false;
                }
                if !state.gf.busy() && state.library_copy.quiet() {
                    return true;
                }
                std::thread::sleep(Duration::from_millis(200));
            };
            let _ = run_auto_with(&state, plan, &turn, &|p, permit, cancel| materialize(p, BULK_FILE_TIMEOUT, permit, cancel));
        }
    });
}

/// Một kế hoạch; `None` nếu nguồn đang tải sẵn.
pub fn run_auto(state: &Arc<AppState>, plan: AutoPlan, fetch: &Fetch<'_>) -> Result<Option<CloudDownloadReportDto>, CmdError> {
    run_auto_with(state, plan, &|_, _| true, fetch)
}

/// Lỗi nào nói về CHÍNH file đó (không tự thử lại)? Hết hạn chờ (mạng chậm) và file vắng thì lượt sau vẫn thử.
fn gives_up_on(e: &EnsureLocalError) -> bool {
    !matches!(e, EnsureLocalError::Cancelled | EnsureLocalError::Timeout | EnsureLocalError::Missing)
}

pub fn run_auto_with(state: &Arc<AppState>, plan: AutoPlan, turn: &Turn<'_>, fetch: &Fetch<'_>) -> Result<Option<CloudDownloadReportDto>, CmdError> {
    let Some((cancel, _guard)) = state.cloud_jobs.begin(plan.source_id) else { return Ok(None) };
    let wrapped = |p: &Path, permit: Permit, c: &AtomicBool| {
        let r = fetch(p, permit, c);
        if matches!(&r, Err(e) if gives_up_on(e)) {
            state.cloud_jobs.skip.lock().unwrap_or_else(|e| e.into_inner()).insert(p.to_path_buf());
        }
        r
    };
    let all = plan.paths.clone();
    let report = download_paths(state, plan.source_id, plan.paths, &cancel, turn, &wrapped, &mut |_| {})?;
    // người dùng huỷ: lượt quét sau không được tự tải lại ngay
    if cancel.load(Ordering::SeqCst) {
        state.cloud_jobs.skip.lock().unwrap_or_else(|e| e.into_inner()).extend(all);
    }
    Ok(Some(report))
}

/// `dir/.x.ttf.icloud` → `dir/x.ttf` (stub iCloud kiểu cũ được chọn/thả thẳng); đường khác giữ nguyên.
pub fn real_font_path(p: &Path) -> PathBuf {
    let real = p.file_name().and_then(|n| n.to_str()).and_then(|n| n.strip_prefix('.')?.strip_suffix(".icloud"));
    match real {
        Some(r) if has_font_ext(Path::new(r)) => p.with_file_name(r),
        _ => p.to_path_buf(),
    }
}

fn has_font_ext(p: &Path) -> bool {
    p.extension().and_then(|e| e.to_str()).is_some_and(|e| fontatlas_store::FONT_EXTENSIONS.iter().any(|x| x.eq_ignore_ascii_case(e)))
}

/// Còn trên cloud: dataless, hoặc chỉ có stub `.icloud`.
pub fn is_cloud_only(p: &Path) -> bool {
    fontatlas_activate::probe_file(p) == FileProbe::NotDownloaded
}

/// Font người dùng vừa chọn/thả mà còn trên cloud: tải về TRƯỚC khi nhập/chép (khay Tác vụ, huỷ được). Trả danh sách đường
/// dẫn để nhập (stub được đổi sang tên file thật). File không tải được vẫn là placeholder → bước nhập báo `cloud_not_downloaded`.
pub fn fetch_selected(state: &Arc<AppState>, paths: &[PathBuf], cancel: &Arc<AtomicBool>) -> Vec<PathBuf> {
    fetch_selected_with(state, paths, cancel, &is_cloud_only, &|p, permit, c| materialize(p, BULK_FILE_TIMEOUT, permit, c))
}

pub fn fetch_selected_with(state: &Arc<AppState>, paths: &[PathBuf], cancel: &Arc<AtomicBool>, is_cloud: &dyn Fn(&Path) -> bool, fetch: &Fetch<'_>) -> Vec<PathBuf> {
    let paths: Vec<PathBuf> = paths.iter().map(|p| real_font_path(p)).collect();
    let wanted: Vec<PathBuf> = paths.iter().filter(|p| has_font_ext(p) && is_cloud(p)).cloned().collect();
    if wanted.is_empty() {
        return paths;
    }
    let flag = Arc::clone(cancel);
    let total = wanted.len() as u64;
    let spec = TaskSpec::new(TaskKind::CloudDownload, "task.cloudDownload")
        .arg("source", wanted[0].file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default())
        .total(Some(total))
        .cancellable(Arc::new(move || flag.store(true, Ordering::SeqCst)));
    let task = TaskGuard::new(&state.tasks, state.tasks.begin(None, spec, TaskState::Running), "task.error.cloudDownload");
    let report = run(&wanted, global_gate(), BULK_WORKERS, cancel, fetch, &mut |p| task.progress(p.done as u64, Some(total)));
    task.end(if report.cancelled {
        TaskOutcome::Cancelled
    } else if report.failed > 0 {
        TaskOutcome::Failed
    } else {
        TaskOutcome::Done
    });
    paths
}

/// Huỷ lần "Tải về máy" của nguồn; false nếu không có lần nào đang chạy.
pub fn cancel_download(state: &AppState, source_id: i64) -> bool {
    state.cloud_jobs.cancel(source_id)
}

#[cfg(test)]
mod consent_tests {
    use super::*;

    #[test]
    fn a_sync_consent_is_used_once_and_only_up_to_the_approved_bytes() {
        let jobs = CloudJobs::default();
        let big = 2u64 << 30;
        let free = 100u64 << 30;
        jobs.sync_ok.lock().unwrap().insert(1, big);
        let first = jobs.take_sync_ok(1);
        assert!(jobs.allow_sync_download(1, first, 3, big, free));
        // lần hai: hết lời đồng ý
        let second = jobs.take_sync_ok(1);
        assert!(second.is_none() && !jobs.allow_sync_download(1, second, 3, big, free));
        // tập file đã lớn hơn số byte được duyệt
        assert!(!jobs.allow_sync_download(1, Some(big), 4, big + 1, free));
        // đồng ý cho nguồn khác không dùng được
        jobs.sync_ok.lock().unwrap().insert(2, big);
        assert!(jobs.take_sync_ok(1).is_none());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    fn paths(n: usize) -> Vec<PathBuf> {
        (0..n).map(|i| PathBuf::from(format!("/cloud/f{i}.ttf"))).collect()
    }
    fn gate(n: usize) -> Arc<CloudGate> {
        CloudGate::new(n)
    }
    fn permit() -> Permit {
        CloudGate::new(1).acquire(Duration::from_secs(1)).unwrap()
    }
    const OK: fn(&Path, Permit, &AtomicBool) -> Result<(), EnsureLocalError> = |_, _, _| Ok(());

    #[test]
    fn downloads_everything_reports_progress_and_never_exceeds_the_limit() {
        // hai lượt tải BẮT BUỘC chồng nhau (latch, không dựa vào sleep): mỗi lượt chờ tới khi thấy ≥ 2 lượt đang chạy
        let (now, peak) = (Arc::new(AtomicUsize::new(0)), Arc::new(AtomicUsize::new(0)));
        let (n2, p2) = (Arc::clone(&now), Arc::clone(&peak));
        let fetch = move |_: &Path, _permit: Permit, _c: &AtomicBool| {
            let cur = n2.fetch_add(1, Ordering::SeqCst) + 1;
            p2.fetch_max(cur, Ordering::SeqCst);
            let t = Instant::now();
            while p2.load(Ordering::SeqCst) < 2 && t.elapsed() < Duration::from_secs(10) {
                std::thread::sleep(Duration::from_millis(1));
            }
            n2.fetch_sub(1, Ordering::SeqCst);
            Ok(())
        };
        let g = gate(4);
        let mut seen = Vec::new();
        let r = run(&paths(20), &g, 4, &AtomicBool::new(false), &fetch, &mut |p| seen.push(p));
        assert_eq!((r.total, r.downloaded, r.failed, r.cancelled), (20, 20, 0, false));
        assert!(r.first_failure_code.is_none());
        assert_eq!(seen.len(), 20);
        assert!(seen.windows(2).all(|w| w[0].done < w[1].done), "tiến độ tăng dần");
        assert_eq!(seen.last().unwrap().done, 20);
        assert!(peak.load(Ordering::SeqCst) >= 2, "có song song");
        assert!(peak.load(Ordering::SeqCst) <= 4, "không vượt giới hạn: {peak:?}");
        assert_eq!(g.in_flight(), 0, "nhả hết chỗ");
    }

    #[test]
    fn the_limit_is_global_two_runs_sharing_one_gate_never_exceed_it() {
        let g = gate(3);
        let (now, peak) = (Arc::new(AtomicUsize::new(0)), Arc::new(AtomicUsize::new(0)));
        let mk = || {
            let (n, p) = (Arc::clone(&now), Arc::clone(&peak));
            move |_: &Path, _permit: Permit, _c: &AtomicBool| {
                let cur = n.fetch_add(1, Ordering::SeqCst) + 1;
                p.fetch_max(cur, Ordering::SeqCst);
                std::thread::sleep(Duration::from_millis(15));
                n.fetch_sub(1, Ordering::SeqCst);
                Ok(())
            }
        };
        std::thread::scope(|sc| {
            for _ in 0..2 {
                let (g, f) = (&g, mk());
                sc.spawn(move || run(&paths(12), g, 3, &AtomicBool::new(false), &f, &mut |_| {}));
            }
        });
        assert!(peak.load(Ordering::SeqCst) <= 3, "hai lần chạy x 3 luồng vẫn ≤ 3 lần tải thật: {peak:?}");
        assert_eq!(g.in_flight(), 0);
    }

    #[test]
    fn one_failure_does_not_stop_the_others_and_keeps_the_first_code() {
        let fetch = |p: &Path, _permit: Permit, _c: &AtomicBool| {
            if p.ends_with("f3.ttf") {
                Err(EnsureLocalError::Timeout)
            } else if p.ends_with("f5.ttf") {
                Err(EnsureLocalError::Io("offline".into()))
            } else {
                Ok(())
            }
        };
        let r = run(&paths(8), &gate(1), 1, &AtomicBool::new(false), &fetch, &mut |_| {});
        assert_eq!((r.downloaded, r.failed), (6, 2));
        assert_eq!(r.first_failure_code.as_deref(), Some("cloud_timeout"), "1 luồng → lỗi đầu là f3");
        assert!(!r.cancelled);
    }

    #[test]
    fn cancel_stops_taking_new_files_and_reports_cancelled() {
        let cancel = Arc::new(AtomicBool::new(false));
        let c2 = Arc::clone(&cancel);
        let calls = Arc::new(AtomicUsize::new(0));
        let k = Arc::clone(&calls);
        let fetch = move |_: &Path, _permit: Permit, _c: &AtomicBool| {
            if k.fetch_add(1, Ordering::SeqCst) + 1 == 3 {
                c2.store(true, Ordering::SeqCst); // người dùng bấm Huỷ giữa chừng
            }
            Ok(())
        };
        let r = run(&paths(50), &gate(1), 1, &cancel, &fetch, &mut |_| {});
        assert!(r.cancelled);
        assert_eq!(r.downloaded, 3, "file đang xử lý chạy nốt, không nhận thêm");
        assert_eq!(calls.load(Ordering::SeqCst), 3);
        assert!(r.downloaded + r.failed < r.total);
    }

    #[test]
    fn a_fetch_that_reports_cancelled_is_neither_a_download_nor_a_failure() {
        let fetch = |_: &Path, _permit: Permit, _c: &AtomicBool| Err(EnsureLocalError::Cancelled);
        let r = run(&paths(5), &gate(2), 2, &AtomicBool::new(false), &fetch, &mut |_| {});
        assert_eq!((r.downloaded, r.failed, r.first_failure_code), (0, 0, None), "huỷ giữa chừng không bị tính là font lỗi");
    }

    #[test]
    fn cancel_while_waiting_for_a_slot_returns_fast_not_after_the_queue_wait() {
        let g = gate(1);
        let _held = g.acquire(Duration::from_secs(1)).unwrap(); // cổng đầy, giữ suốt test
        let cancel = Arc::new(AtomicBool::new(false));
        let c = Arc::clone(&cancel);
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(150));
            c.store(true, Ordering::SeqCst);
        });
        let t = Instant::now();
        let r = run(&paths(4), &g, 2, &cancel, &OK, &mut |_| {});
        assert!(t.elapsed() < Duration::from_secs(3), "không chờ hết CLOUD_QUEUE_WAIT (60 s): {:?}", t.elapsed());
        assert!(r.cancelled);
        assert_eq!((r.downloaded, r.failed), (0, 0), "chờ chỗ mà bị huỷ không phải lỗi cloud_busy");
    }

    #[test]
    fn empty_list_is_a_clean_zero_report() {
        let r = run(&[], &gate(4), 4, &AtomicBool::new(false), &OK, &mut |_| {});
        assert_eq!((r.total, r.downloaded, r.failed, r.cancelled), (0, 0, 0, false));
    }

    #[test]
    fn jobs_allow_one_run_per_source_and_cancel_flags_it() {
        let jobs = CloudJobs::default();
        let (flag, guard) = jobs.begin(7).unwrap();
        assert!(jobs.begin(7).is_none(), "cùng nguồn không chạy hai lần");
        assert!(jobs.begin(8).is_some(), "nguồn khác thì được");
        assert!(jobs.is_running(7));
        assert!(!flag.load(Ordering::SeqCst));
        assert!(jobs.cancel(7));
        assert!(flag.load(Ordering::SeqCst));
        assert!(!jobs.cancel(99), "không có lần nào đang chạy");
        drop(guard);
        assert!(!jobs.is_running(7), "guard nhả khi xong (kể cả lỗi)");
        assert!(jobs.begin(7).is_some());
    }

    type Ens = fn(&Path, Duration, Arc<Permit>, &AtomicBool) -> Result<(), EnsureLocalError>;
    const ENS_OK: Ens = |_, _, _, _| Ok(());
    const ENS_STUB: Ens = |_, _, _, _| Err(EnsureLocalError::PlaceholderStub);

    #[test]
    fn a_dataless_file_goes_through_ensure_only() {
        let started = AtomicBool::new(false);
        let r = materialize_by(Path::new("/x.ttf"), Duration::from_secs(1), permit(), &AtomicBool::new(false), ENS_OK, |_| { started.store(true, Ordering::SeqCst); Ok(()) }, |_| FileProbe::Ready);
        assert!(r.is_ok());
        assert!(!started.load(Ordering::SeqCst), "không xin tải iCloud khi đọc là đủ");
    }

    #[test]
    fn an_icloud_stub_asks_the_system_then_waits_for_the_real_file() {
        let started = AtomicUsize::new(0);
        let polls = AtomicUsize::new(0);
        let r = materialize_by(
            Path::new("/x.ttf"),
            Duration::from_secs(5),
            permit(),
            &AtomicBool::new(false),
            ENS_STUB,
            |_| { started.fetch_add(1, Ordering::SeqCst); Ok(()) },
            |_| if polls.fetch_add(1, Ordering::SeqCst) < 2 { FileProbe::NotDownloaded } else { FileProbe::Ready },
        );
        assert!(r.is_ok());
        assert_eq!(started.load(Ordering::SeqCst), 1);
        assert!(polls.load(Ordering::SeqCst) >= 3);
    }

    #[test]
    fn the_permit_is_held_for_the_whole_stub_request_and_poll_loop() {
        let g = gate(1);
        let p = g.acquire(Duration::from_secs(1)).unwrap();
        let during = Arc::new(Mutex::new(Vec::<usize>::new()));
        let (g2, d2) = (Arc::clone(&g), Arc::clone(&during));
        let polls = AtomicUsize::new(0);
        let r = materialize_by(
            Path::new("/x.ttf"),
            Duration::from_secs(5),
            p,
            &AtomicBool::new(false),
            ENS_STUB,
            |_| { d2.lock().unwrap().push(g2.in_flight()); Ok(()) },
            |_| { during.lock().unwrap().push(g.in_flight()); if polls.fetch_add(1, Ordering::SeqCst) < 2 { FileProbe::NotDownloaded } else { FileProbe::Ready } },
        );
        assert!(r.is_ok());
        let seen = during.lock().unwrap().clone();
        assert!(seen.len() >= 4 && seen.iter().all(|n| *n == 1), "chỗ vẫn bị chiếm trong lúc xin tải và chờ: {seen:?}");
        assert_eq!(g.in_flight(), 0, "xong mới nhả");
    }

    #[test]
    fn cancel_during_the_stub_poll_loop_stops_it_within_a_second() {
        let cancel = Arc::new(AtomicBool::new(false));
        let c = Arc::clone(&cancel);
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(200));
            c.store(true, Ordering::SeqCst);
        });
        let t = Instant::now();
        let r = materialize_by(Path::new("/x.ttf"), Duration::from_secs(120), permit(), &cancel, ENS_STUB, |_| Ok(()), |_| FileProbe::NotDownloaded);
        assert_eq!(r, Err(EnsureLocalError::Cancelled));
        assert!(t.elapsed() < Duration::from_secs(1), "{:?}", t.elapsed());
        // đã huỷ trước khi xin tải: không xin hệ thống tải
        let asked = AtomicBool::new(false);
        let r = materialize_by(Path::new("/x.ttf"), Duration::from_secs(5), permit(), &AtomicBool::new(true), ENS_STUB, |_| { asked.store(true, Ordering::SeqCst); Ok(()) }, |_| FileProbe::NotDownloaded);
        assert_eq!(r, Err(EnsureLocalError::Cancelled));
        assert!(!asked.load(Ordering::SeqCst));
    }

    #[test]
    fn an_icloud_stub_that_never_arrives_times_out_and_a_refused_request_is_io() {
        let no = AtomicBool::new(false);
        let t = materialize_by(Path::new("/x.ttf"), Duration::from_millis(250), permit(), &no, ENS_STUB, |_| Ok(()), |_| FileProbe::NotDownloaded);
        assert_eq!(t, Err(EnsureLocalError::Timeout));
        let io = materialize_by(Path::new("/x.ttf"), Duration::from_secs(1), permit(), &no, ENS_STUB, |_| Err("not signed in".into()), |_| FileProbe::NotDownloaded);
        assert_eq!(io, Err(EnsureLocalError::Io("not signed in".into())));
        let other = materialize_by(Path::new("/x.ttf"), Duration::from_secs(1), permit(), &no, |_, _, _, _| Err(EnsureLocalError::Timeout), |_| panic!("không xin tải"), |_| FileProbe::Ready);
        assert_eq!(other, Err(EnsureLocalError::Timeout), "lỗi khác giữ nguyên");
    }

    #[test]
    fn three_failures_in_a_row_stop_the_run() {
        let p = paths(40);
        let calls = AtomicUsize::new(0);
        let r = run(&p, &CloudGate::new(1), 1, &AtomicBool::new(false), &|_, _, _| {
            calls.fetch_add(1, Ordering::SeqCst);
            Err(EnsureLocalError::Timeout)
        }, &mut |_| {});
        assert!(r.stopped && !r.cancelled);
        assert!(r.failed >= MAX_CONSECUTIVE_FAILURES && calls.load(Ordering::SeqCst) < 10, "{r:?}");
    }

    #[test]
    fn a_success_resets_the_failure_streak() {
        let p = paths(12);
        let n = AtomicUsize::new(0);
        let r = run(&p, &CloudGate::new(1), 1, &AtomicBool::new(false), &|_, _, _| {
            if n.fetch_add(1, Ordering::SeqCst) % 3 == 2 { Ok(()) } else { Err(EnsureLocalError::Timeout) }
        }, &mut |_| {});
        assert!(!r.stopped);
        assert_eq!((r.downloaded, r.failed), (4, 8));
    }

    #[test]
    fn auto_asks_first_when_over_1_gb_or_less_than_5_gb_would_remain() {
        let gb = 1u64 << 30;
        assert!(!too_big_for_auto(gb, 100 * gb));
        assert!(too_big_for_auto(gb + 1, 100 * gb));
        assert!(!too_big_for_auto(100, 5 * gb + 100));
        assert!(too_big_for_auto(101, 5 * gb + 100));
    }
}
