//! Anatomy2 cho UI: tiến độ job nền (độ phủ ngôn ngữ rồi đo đặc trưng) và đặc trưng đã ship của một face.
//!
//! Job nền hiện trên khay "Tác vụ" như mọi việc nền khác (một việc `anatomy`, tiêu đề `task.anatomy`, tham số `phase` = `langs` | `traits`;
//! lượt `traits` tạm dừng được; `Paused` kèm `why` = `user` | `scan` | `inUse`). Lệnh `anatomy_status` trả cùng thông tin cho nơi không dùng khay.
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::{Arc, Mutex};

use fontatlas_core::anatomy2::{NOT_APPLICABLE, SHIPPED, TRAITS_VERSION, is_beta};
use fontatlas_core::langdata::langdb;
use fontatlas_store::{FaceKey, StoredTrait};

use crate::dto::anatomy::*;
use crate::dto::tasks::{TaskKind, TaskOutcome, TaskState, TaskUnit};
use crate::error::CmdError;
use crate::services::tasks::TaskSpec;
use crate::state::AppState;

const IDLE: u8 = 0;
const LANGS: u8 = 1;
const TRAITS: u8 = 2;
const PAUSED_IN_USE: u8 = 3;
const PAUSED_SCAN: u8 = 4;
const PAUSED_USER: u8 = 5;

/// Id việc trên khay duy nhất của job giải phẫu.
const TASK_KEY: &str = "anatomy";

/// Pha hiện tại của job nền (chủ sở hữu duy nhất: luồng nền ngôn ngữ). Nằm trong `LangSupervisor`.
#[derive(Default)]
pub struct Tracker {
    phase: AtomicU8,
    task: Mutex<Option<String>>,
    /// Người dùng bấm Tạm dừng trên khay.
    user_paused: Arc<AtomicBool>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Phase {
    Langs,
    Traits,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Why {
    /// Chỉ còn để tương thích: job KHÔNG còn nhường khi người dùng đang dùng app (chỉ hạ QoS).
    InUse,
    Scan,
    User,
}

/// Một giai đoạn đang chạy của job nền. Việc trên khay chỉ hiện khi đã có tiến độ thật hoặc đang nhường (lượt chỉ toàn face
/// phải bỏ qua không làm khay nhấp nháy); thả đi (kể cả thoát sớm) là gỡ việc.
pub struct Job<'a> {
    state: &'a AppState,
    phase: Phase,
    total: u64,
    pending_at_start: u64,
    id: Option<String>,
}

impl<'a> Job<'a> {
    pub fn new(state: &'a AppState, phase: Phase, pending: usize, total: u64) -> Self {
        state.langs.anatomy.set(match phase {
            Phase::Langs => LANGS,
            Phase::Traits => TRAITS,
        });
        Job { state, phase, total: total.max(pending as u64), pending_at_start: pending as u64, id: None }
    }

    fn task(&mut self) -> &str {
        if self.id.is_none() {
            let phase = match self.phase {
                Phase::Langs => "langs",
                Phase::Traits => "traits",
            };
            let (p, r) = (Arc::clone(&self.state.langs.anatomy.user_paused), Arc::clone(&self.state.langs.anatomy.user_paused));
            let mut spec = TaskSpec::new(TaskKind::Analyze, "task.anatomy").arg("phase", phase).group("anatomy").unit(TaskUnit::Items).total(Some(self.total));
            // chỉ lượt đo đặc trưng tạm dừng được: độ phủ ngôn ngữ phải xong để bộ lọc ngôn ngữ đúng
            if self.phase == Phase::Traits {
                spec = spec.pausable(Arc::new(move || p.store(true, Ordering::SeqCst)), Arc::new(move || r.store(false, Ordering::SeqCst)));
            }
            let id = self.state.tasks.begin(Some(TASK_KEY), spec, TaskState::Running);
            *self.state.langs.anatomy.task.lock().unwrap_or_else(|e| e.into_inner()) = Some(id.clone());
            self.id = Some(id);
        }
        self.id.as_deref().unwrap_or_default()
    }

    /// Người dùng đã bấm Tạm dừng trên khay.
    pub fn user_paused(&self) -> bool {
        self.state.langs.anatomy.user_paused.load(Ordering::SeqCst)
    }

    /// `done_now` = số face đã ghi trong lượt này.
    pub fn progress(&mut self, done_now: usize) {
        let done = (self.total.saturating_sub(self.pending_at_start) + done_now as u64).min(self.total);
        let total = self.total;
        let id = self.task().to_string();
        self.state.tasks.progress(&id, done, Some(total));
    }

    /// Nhường (`Some`) hoặc chạy tiếp (`None`). Gọi nhiều lần liên tiếp cùng giá trị là vô hại.
    pub fn wait(&mut self, why: Option<Why>) {
        let phase = match (why, self.phase) {
            (Some(Why::InUse), _) => PAUSED_IN_USE,
            (Some(Why::Scan), _) => PAUSED_SCAN,
            (Some(Why::User), _) => PAUSED_USER,
            (None, Phase::Langs) => LANGS,
            (None, Phase::Traits) => TRAITS,
        };
        if self.state.langs.anatomy.phase.swap(phase, Ordering::SeqCst) == phase {
            return;
        }
        let id = self.task().to_string();
        if let Some(why) = why {
            self.state.tasks.set_arg(&id, "why", match why { Why::InUse => "inUse", Why::Scan => "scan", Why::User => "user" });
        }
        self.state.tasks.set_paused(&id, why.is_some());
    }
}

impl Drop for Job<'_> {
    fn drop(&mut self) {
        if let Some(id) = self.id.take() {
            self.state.tasks.finish(&id, TaskOutcome::Done, None);
        }
        *self.state.langs.anatomy.task.lock().unwrap_or_else(|e| e.into_inner()) = None;
        self.state.langs.anatomy.set(IDLE);
    }
}

impl Tracker {
    fn set(&self, p: u8) {
        self.phase.store(p, Ordering::SeqCst);
    }
}

/// Chỉ cho test: đặt như người dùng bấm Tạm dừng/Tiếp tục trên khay.
#[doc(hidden)]
pub fn set_user_paused_for_test(state: &AppState, on: bool) {
    state.langs.anatomy.user_paused.store(on, Ordering::SeqCst);
}

/// Tiến độ hiện tại. Pha nhường lấy từ job đang chạy; còn lại suy từ số đếm trong DB (đúng cả khi luồng chưa kịp chạy).
pub fn status(state: &AppState) -> Result<AnatomyStatusDto, CmdError> {
    let (lang_done, total) = state.with_store(|s| {
        let p = s.lang_progress(langdb().version())?;
        Ok((p.done, p.total))
    })?;
    let (traits_pending, _) = state.with_store(|s| Ok(s.traits_progress(TRAITS_VERSION)?))?;
    let lang_pending = total.saturating_sub(lang_done);
    let phase = match state.langs.anatomy.phase.load(Ordering::SeqCst) {
        PAUSED_IN_USE if traits_pending > 0 => AnatomyPhaseDto::PausedInUse,
        PAUSED_SCAN if traits_pending > 0 => AnatomyPhaseDto::PausedScan,
        PAUSED_USER if traits_pending > 0 || lang_pending > 0 => AnatomyPhaseDto::PausedUser,
        _ if lang_pending > 0 => AnatomyPhaseDto::Langs,
        _ if traits_pending > 0 => AnatomyPhaseDto::Traits,
        _ => AnatomyPhaseDto::Idle,
    };
    let pending = match phase {
        AnatomyPhaseDto::Idle => 0,
        AnatomyPhaseDto::Langs => lang_pending,
        _ => traits_pending,
    };
    Ok(AnatomyStatusDto { phase, pending, total })
}

/// Đặc trưng đã ship từ các hàng đã lưu của một face. Một nguồn cho lệnh Tauri và công cụ MCP.
/// Mỗi đặc trưng của `SHIPPED` có mặt nếu có hàng; mã ngoài bảng giá trị của đặc trưng bị bỏ (`code: None`).
pub fn shipped_traits(stored: &[StoredTrait]) -> FaceTraitsDto {
    if stored.is_empty() {
        return FaceTraitsDto { state: FaceTraitsStateDto::Pending, traits: Vec::new() };
    }
    let traits: Vec<FaceTraitDto> = SHIPPED
        .iter()
        .filter_map(|(id, codes)| {
            let t = stored.iter().find(|t| t.id == *id)?;
            let code = t.code.as_deref().filter(|c| codes.contains(c) || *c == NOT_APPLICABLE).map(str::to_string);
            let is_beta = code.as_deref().is_some_and(|c| is_beta(id, c));
            Some(FaceTraitDto { id: id.to_string(), code, num: t.num, quality: t.quality.clone(), reason: t.reason.clone(), is_beta })
        })
        .collect();
    // face đã thử mà không đo được (file hỏng, Adobe do CoreSync quản lý) chỉ có dòng đánh dấu `unreadable`
    let state = if traits.is_empty() && stored.iter().any(|t| t.id == "unreadable") { FaceTraitsStateDto::Unreadable } else { FaceTraitsStateDto::Ready };
    FaceTraitsDto { state, traits }
}

/// Đặc trưng đã ship của một face (đọc DB). Hash sai định dạng → `invalid_arg`.
pub fn face_traits(state: &AppState, face: &crate::dto::library::FaceKeyDto) -> Result<FaceTraitsDto, CmdError> {
    let hash = blake3::Hash::from_hex(&face.hash_hex).map_err(|_| CmdError::invalid_arg("hash_hex"))?;
    let fk = FaceKey { hash: *hash.as_bytes(), face_index: face.face_index };
    let stored = state.with_store(|s| Ok(s.face_traits(&fk, TRAITS_VERSION)?))?;
    Ok(shipped_traits(&stored))
}

/// Đặc trưng đã ship của một face theo dạng UI cần: đủ MỌI đặc trưng của `SHIPPED`, mỗi cái một trạng thái.
pub fn face_anatomy(state: &AppState, face: &crate::dto::library::FaceKeyDto) -> Result<FaceAnatomyDto, CmdError> {
    let t = face_traits(state, face)?;
    let measuring = t.state == FaceTraitsStateDto::Pending;
    let traits = SHIPPED
        .iter()
        .map(|(id, _)| {
            let row = t.traits.iter().find(|x| x.id == *id);
            let (code, st) = match (t.state, row) {
                (FaceTraitsStateDto::Pending, _) => (None, AnatomyTraitStateDto::Pending),
                (FaceTraitsStateDto::Unreadable, _) => (None, AnatomyTraitStateDto::Unreadable),
                (_, Some(r)) if r.code.as_deref() == Some(NOT_APPLICABLE) || r.reason.as_deref() == Some(NOT_APPLICABLE) => (None, AnatomyTraitStateDto::NotApplicable),
                (_, Some(r)) if r.code.is_some() && r.quality != "failed" => (r.code.clone(), AnatomyTraitStateDto::Measured),
                _ => (None, AnatomyTraitStateDto::Unreadable),
            };
            AnatomyTraitDto { trait_id: id.to_string(), code, state: st, beta: row.is_some_and(|r| r.is_beta) && st == AnatomyTraitStateDto::Measured }
        })
        .collect();
    Ok(FaceAnatomyDto { measuring, traits })
}
