//! Ngôn ngữ (Hyperglot): độ phủ theo cmap thật của từng face, tính bù nền, danh sách ngôn ngữ, ký tự thiếu.
//! Dữ liệu và định nghĩa mức nằm ở `fontatlas_core::langdata`; lưu ở library.db v2 (`face_langs`).
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use fontatlas_core::FontFile;
use fontatlas_core::langdata::{LangCoverage, LangLevel, langdb};
use fontatlas_store::{FaceQuery, LangRow, Store};

use crate::dto::langs::*;
use crate::dto::library::FaceQueryDto;
use crate::error::CmdError;
use crate::services::anatomy::{Job, Phase};
use crate::state::AppState;

pub const DEFAULT_BADGE_LANG: &str = "vie";
pub const MAX_MISSING_LISTED: usize = 200;

/// Mức đạt ≥ near của một face với mọi ngôn ngữ (một lần tính cmap cho mọi ngôn ngữ).
pub fn evaluate_face(face: &fontatlas_core::Face<'_>) -> Vec<LangRow> {
    fontatlas_preview::supported_langs(face.font())
        .into_iter()
        .map(|(lang, c, l)| LangRow { lang, have: c.base_have, total: c.base_total, level: l.as_str().to_string() })
        .collect()
}

/// Chờ trước khi thử lại các face lượt trước phải bỏ qua (iCloud chưa tải, volume chưa mount, ghi lỗi).
const RETRY_AFTER: Duration = Duration::from_secs(60);

/// Lỗi DB tạm thời (khoá ghi, mở/đọc lỗi) thử lại sau chừng này, gấp đôi mỗi lần lỗi liên tiếp, trần `RETRY_AFTER`.
const DB_RETRY_FIRST: Duration = Duration::from_secs(2);

/// Trần chờ quét của MỘT lượt: quét liên tục không được treo job mãi; hết trần thì chạy tiếp ở QoS thấp.
const SCAN_WAIT_MAX: Duration = Duration::from_secs(30);

/// Hạn thử lại sau một lượt; `db_streak` = số lượt liên tiếp dính lỗi DB (gồm lượt này).
fn retry_delay(db_streak: u32, skipped: bool) -> Option<Duration> {
    if db_streak > 0 {
        return Some((DB_RETRY_FIRST * (1 << (db_streak - 1).min(5))).min(RETRY_AFTER));
    }
    skipped.then_some(RETRY_AFTER)
}

/// Ngân sách chờ quét của một lượt.
struct ScanWait {
    left: Duration,
}

impl ScanWait {
    fn new(max: Duration) -> Self {
        Self { left: max }
    }

    fn wait(&mut self, busy: impl Fn() -> bool, stop: impl Fn() -> bool) {
        while !self.left.is_zero() && busy() && !stop() {
            let step = Duration::from_millis(250).min(self.left);
            std::thread::sleep(step);
            self.left -= step;
        }
    }
}

/// Kết quả một lượt tính bù.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Pass {
    /// Số face đã ghi.
    pub done: usize,
    /// Số face bỏ qua lượt này (vẫn pending, thử lại sau).
    pub skipped: usize,
    /// Mở, đọc hoặc ghi DB lỗi trong lượt: thử lại sớm (`DB_RETRY_FIRST`).
    pub db_error: bool,
}

/// Một luồng nền DUY NHẤT, sống suốt phiên: ngủ trên condvar, chạy lượt khi có tín hiệu
/// (`ensure_started` từ boot / sau quét) hoặc tới hạn thử lại (`retry_delay`).
#[derive(Default)]
pub struct LangSupervisor {
    /// Có lượt đang chạy hoặc đã được yêu cầu nhưng chưa xong.
    running: AtomicBool,
    /// Còn việc ngôn ngữ (đang chờ hoặc đang tính); job giải phẫu chạy sau không tính.
    backfilling: AtomicBool,
    stop: AtomicBool,
    spawned: AtomicBool,
    /// true = có yêu cầu chạy lượt mới.
    signal: Mutex<bool>,
    wake: Condvar,
    handle: Mutex<Option<std::thread::JoinHandle<()>>>,
    passes: AtomicUsize,
    /// Tăng mỗi khi dữ liệu ngôn ngữ hoặc thư viện đổi: khoá của cache `language_list`.
    epoch: AtomicU64,
    /// Như `epoch` nhưng THƯA: chỉ tăng khi hết một lượt tính bù hoặc mỗi `CARDS_EPOCH_EVERY` face. Dấu đệm thẻ họ (dựng lại tốn trăm ms).
    cards_epoch: AtomicU64,
    cache: Mutex<Option<ListCache>>,
    /// Pha và việc trên khay của job giải phẫu (độ phủ ngôn ngữ rồi đo đặc trưng).
    pub(crate) anatomy: crate::services::anatomy::Tracker,
}

struct ListCache {
    key: String,
    epoch: u64,
    at: Instant,
    value: LangListDto,
}

impl LangSupervisor {
    pub fn request_stop(&self) {
        self.stop.store(true, Ordering::SeqCst);
        let _g = self.signal.lock().unwrap_or_else(|e| e.into_inner());
        self.wake.notify_all();
    }

    pub fn shutdown(&self) {
        self.request_stop();
        let h = self.handle.lock().unwrap_or_else(|e| e.into_inner()).take();
        if let Some(h) = h {
            let t = Instant::now();
            while !h.is_finished() && t.elapsed() < Duration::from_secs(5) {
                std::thread::sleep(Duration::from_millis(20));
            }
            if h.is_finished() {
                let _ = h.join();
            }
        }
    }

    pub(crate) fn stopping(&self) -> bool {
        self.stop.load(Ordering::SeqCst)
    }

    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }

    pub fn is_backfilling(&self) -> bool {
        self.backfilling.load(Ordering::SeqCst)
    }

    /// Có yêu cầu tính ngôn ngữ chưa được nhận: việc ưu tiên thấp hơn phải trả luồng ngay.
    pub(crate) fn has_signal(&self) -> bool {
        *self.signal.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Số lượt đã chạy từ đầu phiên (test: luồng không quay vòng).
    pub fn passes(&self) -> usize {
        self.passes.load(Ordering::SeqCst)
    }

    pub(crate) fn cards_epoch(&self) -> u64 {
        self.cards_epoch.load(Ordering::SeqCst)
    }

    /// Báo dữ liệu đổi (làm mất hiệu lực cache danh sách ngôn ngữ).
    pub fn bump(&self) {
        self.epoch.fetch_add(1, Ordering::SeqCst);
    }
}

/// Yêu cầu tính bù độ phủ cho face chưa có (hoặc lệch `db_version`). Mở luồng nền ở lần gọi đầu;
/// các lần sau chỉ đánh thức luồng đó. Idempotent, không bao giờ sinh thêm luồng.
pub fn ensure_started(state: &Arc<AppState>) {
    let sup = &state.langs;
    if sup.stop.load(Ordering::SeqCst) {
        return;
    }
    {
        let mut g = sup.signal.lock().unwrap_or_else(|e| e.into_inner());
        sup.running.store(true, Ordering::SeqCst);
        sup.backfilling.store(true, Ordering::SeqCst);
        *g = true;
        sup.wake.notify_all();
    }
    if sup.spawned.swap(true, Ordering::SeqCst) {
        return;
    }
    let st = Arc::clone(state);
    let h = std::thread::Builder::new().name("fontatlas-langs".into()).spawn(move || worker(&st));
    match h {
        Ok(h) => *sup.handle.lock().unwrap_or_else(|e| e.into_inner()) = Some(h),
        Err(_) => {
            sup.spawned.store(false, Ordering::SeqCst);
            sup.running.store(false, Ordering::SeqCst);
            sup.backfilling.store(false, Ordering::SeqCst);
        }
    }
}

fn worker(state: &Arc<AppState>) {
    let sup = &state.langs;
    let mut retry: Option<Duration> = None;
    let mut db_streak = 0u32;
    loop {
        // ngủ tới khi có tín hiệu (hoặc tới hạn thử lại các face bỏ qua)
        {
            let mut g = sup.signal.lock().unwrap_or_else(|e| e.into_inner());
            let mut waited = Duration::ZERO;
            while !*g && !sup.stop.load(Ordering::SeqCst) {
                if retry.is_some_and(|d| waited >= d) {
                    break;
                }
                let step = Duration::from_secs(1);
                let (ng, _) = sup.wake.wait_timeout(g, step).unwrap_or_else(|e| e.into_inner());
                g = ng;
                waited += step;
            }
            *g = false;
        }
        if sup.stop.load(Ordering::SeqCst) {
            break;
        }
        let (mut skipped, mut db_error);
        loop {
            let p = run_pass(state);
            sup.passes.fetch_add(1, Ordering::SeqCst);
            sup.bump();
            (skipped, db_error) = (p.skipped > 0, p.db_error);
            if sup.stop.load(Ordering::SeqCst) {
                break;
            }
            if p.done > 0 && p.skipped == 0 {
                continue; // còn khả năng có face mới vào giữa lượt: kiểm lại ngay, lượt sau trống thì dừng
            }
            break;
        }
        if !sup.has_signal() {
            sup.backfilling.store(false, Ordering::SeqCst);
        }
        // giải phẫu (anatomy2) đo sau độ phủ ngôn ngữ, cùng luồng ưu tiên thấp; có font mới thì trả luồng ngay
        if !sup.stop.load(Ordering::SeqCst) {
            let t = crate::services::traits::run_pass(state);
            skipped |= t.skipped > 0;
            db_error |= t.db_error;
        }
        db_streak = if db_error { db_streak.saturating_add(1) } else { 0 };
        retry = retry_delay(db_streak, skipped);
        let g = sup.signal.lock().unwrap_or_else(|e| e.into_inner());
        if !*g {
            sup.running.store(false, Ordering::SeqCst);
        }
    }
    sup.running.store(false, Ordering::SeqCst);
    sup.backfilling.store(false, Ordering::SeqCst);
}

/// Tính bù đồng bộ một lượt (luồng nền gọi). Trả số face đã ghi.
pub fn run_backfill(state: &Arc<AppState>) -> usize {
    run_pass(state).done
}

/// Một lượt: lấy danh sách pending một lần (một lần sắp xếp), xử lý lần lượt. Face phải bỏ qua
/// (file chưa sẵn sàng, ghi lỗi) KHÔNG được đánh dấu, và không bị thử lại trong lượt này.
pub fn run_pass(state: &Arc<AppState>) -> Pass {
    let version = langdb().version().to_string();
    // kết nối chỉ library.db: không giành khoá `state.store` với giao diện
    let failed = Pass { db_error: true, ..Pass::default() };
    let Ok(store) = Store::open_library_only(&state.dirs.data) else { return failed };
    // hàng lưu bởi luật cũ của face chưa đọc lại được (iCloud chưa tải) cũng phải khớp luật mới ngay
    if store.demote_vie_without_precomposed().is_ok_and(|n| n > 0) {
        state.langs.bump();
    }
    let Ok(pending) = store.lang_pending(&version, usize::MAX >> 1) else { return failed };
    let mut pass = Pass::default();
    let _low = crate::services::activity::LowPriority::enter();
    let total = store.lang_progress(&version).map_or(0, |p| p.total);
    let mut job = (!pending.is_empty()).then(|| Job::new(state, Phase::Langs, pending.len(), total));
    let mut scan_wait = ScanWait::new(SCAN_WAIT_MAX);
    for p in pending {
        if state.langs.stop.load(Ordering::SeqCst) {
            return pass;
        }
        // nhường quét (có trần). KHÔNG tạm dừng khi app đang được dùng: người dùng vừa thêm font là lọc theo ngôn ngữ ngay (chỉ hạ QoS)
        scan_wait.wait(|| state.scans.is_busy(), || state.langs.stopping());
        if fontatlas_activate::probe_file(&p.path) != fontatlas_activate::FileProbe::Ready {
            pass.skipped += 1; // chưa tải về (iCloud) hay mất: giữ pending
            continue;
        }
        let rows = match FontFile::open(&p.path).and_then(|f| {
            let faces = f.faces()?;
            Ok(faces.iter().find(|x| x.index() == p.key.face_index).map(evaluate_face))
        }) {
            Ok(Some(r)) => r,
            _ => Vec::new(), // font hỏng/không đọc được: đánh dấu đã tính, không nhóm nào đạt
        };
        if store.put_face_langs(&p.key, &version, &rows).is_ok() {
            pass.done += 1;
            if let Some(j) = job.as_mut() {
                j.progress(pass.done);
            }
            if pass.done % 100 == 0 {
                state.langs.bump(); // tiến độ hiện ra dần trong lúc lượt còn chạy
            }
            if pass.done % CARDS_EPOCH_EVERY == 0 {
                state.langs.cards_epoch.fetch_add(1, Ordering::SeqCst);
            }
        } else {
            pass.skipped += 1;
            pass.db_error = true;
        }
        std::thread::sleep(Duration::from_millis(1));
    }
    if pass.skipped == 0 {
        let _ = store.prune_langs();
    }
    state.langs.bump();
    // mốc cuối: thẻ thấy đủ `scripts` khi hết lượt. Lượt không còn việc (mở app, quét xong không có face mới) KHÔNG bump: không dựng lại thẻ vô ích.
    if pass.done > 0 {
        state.langs.cards_epoch.fetch_add(1, Ordering::SeqCst);
    }
    pass
}

/// Thẻ họ chỉ dựng lại mỗi chừng này face (dựng ~250–320 ms ở 10 000 face, truy vấn đầu sau mốc phải chờ trọn lần dựng): `scripts` hiện dần mà không làm chậm lưới.
const CARDS_EPOCH_EVERY: usize = 5000;

fn level_dto(l: LangLevel) -> LangLevelDto {
    match l {
        LangLevel::Full => LangLevelDto::Full,
        LangLevel::Near => LangLevelDto::Near,
    }
}

/// Chỉ báo trên thẻ cho một hàng. Một nguồn duy nhất: mức đã lưu (`hit`) luôn thắng.
/// - có `hit` → Full/Near (kèm have/total thật);
/// - `computed` nhưng không có `hit` → đã biết là DƯỚI near, không bao giờ Full/Near:
///   `vie` có số thiếu từ `vi_missing` (Partial/Low) nếu `vi_missing > 0`; còn lại là `Below`
///   (không lưu số đếm dưới near, `have`/`total` không có nghĩa, tooltip gọi `lang_coverage`);
/// - chưa tính: `vie` tạm dùng `vi_missing`, ngôn ngữ khác là Unknown.
pub fn badge_of(code: &str, hit: Option<&fontatlas_store::LangHit>, computed: bool, vi_missing: u32) -> Option<LangBadgeDto> {
    let e = langdb().get(code)?;
    let total = e.base.len() as u32;
    let mk = |state, have, total| LangBadgeDto { code: e.id.clone(), bcp47: e.bcp47.clone(), state, have, total };
    if let Some(h) = hit {
        let st = if h.level == "full" { LangBadgeStateDto::Full } else { LangBadgeStateDto::Near };
        return Some(mk(st, h.have, h.total));
    }
    if e.id == "vie" && vi_missing > 0 {
        // tổng 186 ký tự; số thiếu từ phân tích Việt (đúng cả khi chưa tính độ phủ, và cho mức dưới near)
        let have = total.saturating_sub(vi_missing);
        let st = if fontatlas_core::langdata::is_low(have, total) { LangBadgeStateDto::Low } else { LangBadgeStateDto::Partial };
        return Some(mk(st, have, total));
    }
    if computed {
        return Some(mk(LangBadgeStateDto::Below, 0, total));
    }
    if e.id == "vie" {
        return Some(mk(LangBadgeStateDto::Full, total, total)); // chưa tính, phân tích Việt không thiếu gì
    }
    Some(mk(LangBadgeStateDto::Unknown, 0, total))
}

/// Đã tính độ phủ ngôn ngữ cho mọi face chưa? (bộ lọc theo ngôn ngữ chỉ khớp face đã tính)
pub fn coverage_complete(state: &AppState) -> bool {
    state
        .with_store(|s| Ok(s.lang_progress(langdb().version())?))
        .map(|p| p.done >= p.total)
        .unwrap_or(true)
}

pub(crate) fn lang_filters(q: &FaceQueryDto) -> (Vec<fontatlas_store::LangFilter>, bool) {
    (
        q.langs
            .iter()
            .map(|l| fontatlas_store::LangFilter { code: l.code.clone(), near_ok: l.level == LangLevelDto::Near })
            .collect(),
        q.lang_mode == LangModeDto::Any,
    )
}

/// Cache `language_list` hết hạn sau từng này giây (phòng thay đổi không qua `bump`).
const LIST_TTL: Duration = Duration::from_secs(30);

/// Nhóm hiển thị của tên script trong langdata (Hyperglot). Tên lạ → `Other`; test bắt buộc phủ mọi script có trong dữ liệu.
pub fn script_group(script: &str) -> ScriptGroupDto {
    match script {
        "Latin" => ScriptGroupDto::Latin,
        "Cyrillic" => ScriptGroupDto::Cyrillic,
        "Greek" => ScriptGroupDto::Greek,
        "Arabic" | "Syriac" | "Thaana" => ScriptGroupDto::Arabic,
        "Hebrew" => ScriptGroupDto::Hebrew,
        "Devanagari" | "Bengali" | "Gujarati" | "Gurmukhi" | "Kannada" | "Malayalam" | "Oriya" | "Sinhala" | "Tamil"
        | "Telugu" => ScriptGroupDto::Indic,
        "Chinese" | "Kanji" | "Hanja" | "Hiragana" | "Katakana" | "Hangul" => ScriptGroupDto::Cjk,
        _ => ScriptGroupDto::Other,
    }
}

/// Số ngôn ngữ gần đây tối đa.
pub const RECENT_MAX: usize = 8;

/// Ngôn ngữ vừa chọn gần đây (mới nhất trước, tối đa 8), chỉ mã còn có trong langdb.
pub fn lang_recent(state: &AppState) -> Result<Vec<String>, CmdError> {
    let raw = state.with_user(|u| Ok(u.setting(crate::services::keys::LANG_RECENT)?))?;
    let db = langdb();
    let mut out: Vec<String> = Vec::new();
    for c in raw.unwrap_or_default().split(',').filter(|c| !c.is_empty()) {
        if db.get(c).is_some() && !out.iter().any(|x| x == c) && out.len() < RECENT_MAX {
            out.push(c.to_string());
        }
    }
    Ok(out)
}

/// Ghi nhận một ngôn ngữ vừa chọn: lên đầu danh sách, bỏ trùng, cắt còn 8. Mã không có trong langdb bị từ chối.
pub fn lang_recent_push(state: &AppState, code: &str) -> Result<Vec<String>, CmdError> {
    if langdb().get(code).is_none() {
        return Err(CmdError::invalid_arg(format!("không có ngôn ngữ `{code}`")));
    }
    let mut v = lang_recent(state)?;
    v.retain(|c| c != code);
    v.insert(0, code.to_string());
    v.truncate(RECENT_MAX);
    state.with_user(|u| Ok(u.set_setting(crate::services::keys::LANG_RECENT, &v.join(","))?))?;
    Ok(v)
}

pub fn language_list(state: &AppState, q: &FaceQueryDto) -> Result<LangListDto, CmdError> {
    // khoá cache: truy vấn đã bỏ phần không ảnh hưởng tới tập (ngôn ngữ, sắp xếp, phân trang)
    let mut norm = q.clone();
    norm.langs.clear();
    norm.lang_mode = Default::default();
    norm.badge_lang = None;
    norm.sort = Default::default();
    norm.descending = false;
    norm.offset = 0;
    norm.limit = 0;
    let key = serde_json::to_string(&norm).unwrap_or_default();
    let epoch = state.langs.epoch.load(Ordering::SeqCst);
    if let Some(c) = state.langs.cache.lock().unwrap_or_else(|e| e.into_inner()).as_ref()
        && c.key == key
        && c.epoch == epoch
        && c.at.elapsed() < LIST_TTL
    {
        return Ok(c.value.clone());
    }
    let db = langdb();
    let scope = crate::services::library::scope_of(state, q)?;
    let sq: FaceQuery = crate::services::library::to_store_query(q);
    let work = |s: &Store| -> Result<_, fontatlas_store::StoreError> {
        let counts = if scope.is_none() && sq.is_unfiltered() {
            s.lang_counts_unfiltered()?
        } else {
            s.lang_counts(&sq, scope.as_deref())?
        };
        Ok((counts, s.lang_progress(db.version())?))
    };
    // kết nối đọc riêng: truy vấn nặng không giữ khoá Store toàn cục (UI vẫn chạy)
    let (counts, prog) = match Store::open_reader(&state.dirs.data).and_then(|r| work(&r)) {
        Ok(v) => v,
        Err(_) => state.with_store(|s| Ok(work(s)?))?,
    };
    let items = counts
        .into_iter()
        .filter_map(|c| {
            let e = db.get(&c.lang)?;
            Some(LangItemDto {
                code: e.id.clone(),
                bcp47: e.bcp47.clone(),
                name_en: e.name_en.clone(),
                autonym: e.autonym.clone(),
                script: e.script.clone(),
                script_group: script_group(&e.script),
                full: c.full,
                near: c.near,
            })
        })
        .collect();
    let value = LangListDto {
        db_version: db.version().to_string(),
        complete: prog.done >= prog.total,
        ready: LangReadyDto { done: prog.done, total: prog.total },
        items,
    };
    *state.langs.cache.lock().unwrap_or_else(|e| e.into_inner()) =
        Some(ListCache { key, epoch, at: Instant::now(), value: value.clone() });
    Ok(value)
}

fn coverage_dto(code: &str, c: &LangCoverage) -> LangCoverageDto {
    let level = match c.level() {
        Some(l) => match level_dto(l) {
            LangLevelDto::Full => LangCoverageLevelDto::Full,
            LangLevelDto::Near => LangCoverageLevelDto::Near,
        },
        None if fontatlas_core::langdata::is_low(c.base_have, c.base_total) => LangCoverageLevelDto::Low,
        None => LangCoverageLevelDto::Partial,
    };
    let truncated = c.missing.len() > MAX_MISSING_LISTED || c.missing_marks.len() > MAX_MISSING_LISTED;
    LangCoverageDto {
        code: code.to_string(),
        level,
        base_have: c.base_have,
        base_total: c.base_total,
        marks_have: c.marks_have,
        marks_total: c.marks_total,
        missing: c.missing.iter().take(MAX_MISSING_LISTED).cloned().collect(),
        missing_marks: c.missing_marks.iter().take(MAX_MISSING_LISTED).cloned().collect(),
        truncated,
    }
}

/// Ký tự thiếu của một face với một ngôn ngữ, đọc cmap thật từ file (tooltip trên thẻ).
pub fn lang_coverage(state: &AppState, face_id: i64, code: &str) -> Result<LangCoverageDto, CmdError> {
    let e = langdb().get(code).ok_or_else(|| CmdError::not_found("không có ngôn ngữ này"))?;
    let (key, path) = state
        .with_store(|s| Ok(s.face_file(face_id)?))?
        .ok_or_else(|| CmdError::not_found("không tìm thấy file của face này"))?;
    if fontatlas_activate::probe_file(&path) != fontatlas_activate::FileProbe::Ready {
        return Err(CmdError::new("unavailable", "file chưa sẵn sàng (chưa tải về hoặc đã mất)"));
    }
    let file = FontFile::open(&path).map_err(|e| CmdError::new("invalid_font", e.to_string()))?;
    let faces = file.faces().map_err(|e| CmdError::new("invalid_font", e.to_string()))?;
    let face = faces
        .iter()
        .find(|f| f.index() == key.face_index)
        .ok_or_else(|| CmdError::not_found("không có face này trong file"))?;
    let graphemes: Vec<String> = e.base.iter().chain(&e.marks).cloned().collect();
    let missing = fontatlas_preview::missing_set(face.font(), &graphemes);
    Ok(coverage_dto(code, &fontatlas_preview::lang_coverage_of(face.font(), e, &missing)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scan_wait_is_capped_per_pass_when_scanning_never_stops() {
        let mut w = ScanWait::new(Duration::from_millis(400));
        let t = Instant::now();
        w.wait(|| true, || false);
        assert!(t.elapsed() >= Duration::from_millis(400) && t.elapsed() < Duration::from_secs(5), "{:?}", t.elapsed());
        // hết ngân sách: các face sau trong lượt không chờ nữa
        let t = Instant::now();
        w.wait(|| true, || false);
        assert!(t.elapsed() < Duration::from_millis(100), "{:?}", t.elapsed());
    }

    #[test]
    fn scan_wait_returns_at_once_when_idle_or_stopping() {
        let mut w = ScanWait::new(Duration::from_secs(60));
        let t = Instant::now();
        w.wait(|| false, || false);
        w.wait(|| true, || true);
        assert!(t.elapsed() < Duration::from_millis(100));
    }

    #[test]
    fn retry_delay_backs_off_on_db_errors_and_stays_long_for_unready_files() {
        let s = Duration::from_secs;
        assert_eq!(retry_delay(0, false), None);
        assert_eq!(retry_delay(0, true), Some(s(60)));
        assert_eq!([1, 2, 3, 6, 99].map(|n| retry_delay(n, true).unwrap()), [s(2), s(4), s(8), s(60), s(60)]);
    }
}
