//! Lớp mỏng trên service kích hoạt của Plan 7 (`ActivationService`): bọc object-safe, gọi trong
//! `spawn_blocking`, dịch lỗi/kết quả sang DTO, nối vòng đời (reconcile lúc mở và sau quét, gỡ session lúc thoát).
//! Mọi quy tắc kích hoạt (đơn vị file, scope, lý do, xung đột, `Busy`) nằm ở Plan 7; 6a không tự đăng ký/gỡ font.
use std::sync::{Arc, Mutex};

use fontatlas_activate::{
    ActivationEngine, ActivationError, ActivationReport, ActivationService, Availability, ActivationStateDto as CoreState, ConflictPolicy,
    DeactivatePolicy, OrphanReport, Progress, ReconcileReport, RestoreOutcome, SETTING_ACTIVATION_KEEP, SETTING_ACTIVATION_ONBOARDED, Scope,
};
use fontatlas_store::{FaceKey, Store};

use crate::dto::activation::*;
use crate::dto::events::ActivationEvent;
use crate::dto::library::{FaceKeyDto, keys_of};
use crate::dto::tasks::{TaskKind, TaskOutcome, TaskState};
use crate::services::tasks::{TaskGuard, TaskSpec};
use crate::error::CmdError;
use crate::services::instances;
use crate::state::AppState;

/// Bọc object-safe để `AppState` giữ engine thật hoặc `FakeEngine` (test) mà không generic hoá `AppState`.
pub trait ActivationApi: Send + Sync {
    /// "coretext" | "gdi" | "fake" | "none"
    fn method(&self) -> &'static str;
    /// Engine có kích hoạt được trên máy này không (Windows stub: không).
    fn supported(&self) -> bool {
        !matches!(self.method(), "gdi" | "none")
    }
    fn preflight(&self, s: &Mutex<Store>, keys: &[FaceKey]) -> Result<ActivationReport, ActivationError>;
    fn activate_faces(
        &self,
        s: &Mutex<Store>,
        keys: &[FaceKey],
        scope: Option<Scope>,
        p: ConflictPolicy,
        progress: &mut dyn FnMut(Progress),
    ) -> Result<ActivationReport, ActivationError>;
    fn activate_collection(
        &self,
        s: &Mutex<Store>,
        id: i64,
        scope: Option<Scope>,
        p: ConflictPolicy,
        progress: &mut dyn FnMut(Progress),
    ) -> Result<ActivationReport, ActivationError>;
    fn deactivate_faces(
        &self,
        s: &Mutex<Store>,
        keys: &[FaceKey],
        p: DeactivatePolicy,
        progress: &mut dyn FnMut(Progress),
    ) -> Result<ActivationReport, ActivationError>;
    fn deactivate_collection(&self, s: &Mutex<Store>, id: i64, progress: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError>;
    fn activate_case(&self, s: &Mutex<Store>, case_id: i64, keys: &[FaceKey], scope: Option<Scope>, p: ConflictPolicy, progress: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError>;
    fn deactivate_case(&self, s: &Mutex<Store>, case_id: i64, progress: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError>;
    fn deactivate_all(&self, s: &Mutex<Store>, progress: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError>;
    fn on_collection_deleted(&self, s: &Mutex<Store>, id: i64, progress: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError>;
    fn set_scope(&self, s: &Mutex<Store>, hashes: Option<&[[u8; 32]]>, scope: Scope) -> Result<ActivationReport, ActivationError>;
    fn state(&self, s: &Mutex<Store>) -> Result<Vec<CoreState>, ActivationError>;
    fn availability(&self, s: &Mutex<Store>, hashes: &[[u8; 32]]) -> Result<Vec<Availability>, ActivationError>;
    fn reconcile(&self, s: &Mutex<Store>, progress: &mut dyn FnMut(Progress)) -> Result<ReconcileReport, ActivationError>;
    /// Lượt đối soát lúc mở app (duy nhất được xoá lý do auto-on của phiên trước).
    fn reconcile_startup(&self, s: &Mutex<Store>, progress: &mut dyn FnMut(Progress)) -> Result<ReconcileReport, ActivationError>;
    fn shutdown(&self, s: &Mutex<Store>) -> Result<usize, ActivationError>;
    /// Gỡ đăng ký session mồ côi (font DB ghi là tắt nhưng hệ điều hành còn đăng ký, vd. sau kill/crash). Xem `ActivationService::unregister_orphans`.
    fn unregister_orphans(&self, s: &Mutex<Store>) -> Result<OrphanReport, ActivationError>;
    /// B5: đồng bộ font của Case theo tập app đang chạy (bundle id). Xem `fontatlas_activate::app_sets`.
    fn sync_app_sets(
        &self,
        s: &Mutex<Store>,
        running: &std::collections::HashSet<String>,
        now: std::time::Instant,
        grace: std::time::Duration,
        tracker: &mut fontatlas_activate::AppSetTracker,
    ) -> Result<Vec<fontatlas_activate::AppSetEvent>, ActivationError>;
    /// B5: "Tắt lần này": gỡ lý do `caseapp:<id>` và đánh dấu để không bật lại cho tới khi app thoát/chạy lại.
    fn suppress_case_app(
        &self,
        s: &Mutex<Store>,
        collection_id: i64,
        tracker: &mut fontatlas_activate::AppSetTracker,
    ) -> Result<ActivationReport, ActivationError>;
    /// B5: gỡ mọi lý do `caseapp:*` (lúc thoát, trước `shutdown`).
    fn release_all_case_apps(&self, s: &Mutex<Store>) -> Result<usize, ActivationError>;
    /// B7: chuyển đăng ký các file đang bật sang đường dẫn mới (đăng ký mới trước, gỡ cũ sau).
    fn relocate(
        &self,
        s: &Mutex<Store>,
        hashes: &[[u8; 32]],
        prefer_under: Option<&std::path::Path>,
        progress: &mut dyn FnMut(Progress),
    ) -> Result<ActivationReport, ActivationError>;
    /// B7 Hoàn tác: như `relocate` nhưng mỗi font có đường đích cụ thể.
    fn relocate_to(
        &self,
        s: &Mutex<Store>,
        targets: &[([u8; 32], std::path::PathBuf)],
        progress: &mut dyn FnMut(Progress),
    ) -> Result<ActivationReport, ActivationError>;
    /// "Khôi phục bản cũ" sau khi đã "Tắt bản cũ và bật bản này".
    fn restore_replaced(&self, s: &Mutex<Store>, id: i64) -> Result<RestoreOutcome, ActivationError>;
    /// "Thay bằng bản này" chỉ trên các xung đột đã xác nhận.
    fn replace_faces(
        &self,
        s: &Mutex<Store>,
        keys: &[FaceKey],
        scope: Option<Scope>,
        confirmed: &[fontatlas_activate::ConfirmedConflict],
        progress: &mut dyn FnMut(Progress),
    ) -> Result<ActivationReport, ActivationError>;
    /// Broker: bật font vì app thiết kế vừa hỏi (lý do `auto:<app>`, scope session).
    fn activate_auto(&self, s: &Mutex<Store>, keys: &[FaceKey], app: fontatlas_store::AutoApp) -> Result<ActivationReport, ActivationError>;
    /// Adobe Fonts mà Creative Cloud đã bật (chỉ siêu dữ liệu, không đọc file). `None` = lần này không liệt kê được
    /// (lỗi CoreText tạm thời): người gọi giữ danh sách cũ.
    fn adobe_fonts(&self) -> Option<Vec<crate::services::gf::AdobeFont>> {
        Some(Vec::new())
    }
}

impl<E: ActivationEngine + 'static> ActivationApi for ActivationService<E> {
    fn method(&self) -> &'static str {
        self.engine().method()
    }
    fn preflight(&self, s: &Mutex<Store>, keys: &[FaceKey]) -> Result<ActivationReport, ActivationError> {
        ActivationService::preflight(self, s, keys)
    }
    fn activate_faces(
        &self,
        s: &Mutex<Store>,
        keys: &[FaceKey],
        scope: Option<Scope>,
        p: ConflictPolicy,
        progress: &mut dyn FnMut(Progress),
    ) -> Result<ActivationReport, ActivationError> {
        ActivationService::activate_faces(self, s, keys, scope, p, progress)
    }
    fn activate_collection(
        &self,
        s: &Mutex<Store>,
        id: i64,
        scope: Option<Scope>,
        p: ConflictPolicy,
        progress: &mut dyn FnMut(Progress),
    ) -> Result<ActivationReport, ActivationError> {
        ActivationService::activate_collection(self, s, id, scope, p, progress)
    }
    fn deactivate_faces(
        &self,
        s: &Mutex<Store>,
        keys: &[FaceKey],
        p: DeactivatePolicy,
        progress: &mut dyn FnMut(Progress),
    ) -> Result<ActivationReport, ActivationError> {
        ActivationService::deactivate_faces(self, s, keys, p, progress)
    }
    fn deactivate_collection(&self, s: &Mutex<Store>, id: i64, progress: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError> {
        ActivationService::deactivate_collection(self, s, id, progress)
    }
    fn activate_case(&self, s: &Mutex<Store>, case_id: i64, keys: &[FaceKey], scope: Option<Scope>, p: ConflictPolicy, progress: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError> {
        ActivationService::activate_case(self, s, case_id, keys, scope, p, progress)
    }
    fn deactivate_case(&self, s: &Mutex<Store>, case_id: i64, progress: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError> {
        ActivationService::deactivate_case(self, s, case_id, progress)
    }
    fn deactivate_all(&self, s: &Mutex<Store>, progress: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError> {
        ActivationService::deactivate_all(self, s, progress)
    }
    fn on_collection_deleted(&self, s: &Mutex<Store>, id: i64, progress: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError> {
        ActivationService::on_collection_deleted(self, s, id, progress)
    }
    fn set_scope(&self, s: &Mutex<Store>, hashes: Option<&[[u8; 32]]>, scope: Scope) -> Result<ActivationReport, ActivationError> {
        ActivationService::set_scope(self, s, hashes, scope)
    }
    fn state(&self, s: &Mutex<Store>) -> Result<Vec<CoreState>, ActivationError> {
        ActivationService::state(self, s)
    }
    fn availability(&self, s: &Mutex<Store>, hashes: &[[u8; 32]]) -> Result<Vec<Availability>, ActivationError> {
        ActivationService::availability(self, s, hashes)
    }
    fn reconcile(&self, s: &Mutex<Store>, progress: &mut dyn FnMut(Progress)) -> Result<ReconcileReport, ActivationError> {
        ActivationService::reconcile(self, s, progress)
    }
    fn reconcile_startup(&self, s: &Mutex<Store>, progress: &mut dyn FnMut(Progress)) -> Result<ReconcileReport, ActivationError> {
        ActivationService::reconcile_startup(self, s, progress)
    }
    fn shutdown(&self, s: &Mutex<Store>) -> Result<usize, ActivationError> {
        ActivationService::shutdown(self, s)
    }
    fn unregister_orphans(&self, s: &Mutex<Store>) -> Result<OrphanReport, ActivationError> {
        ActivationService::unregister_orphans(self, s)
    }
    fn sync_app_sets(
        &self,
        s: &Mutex<Store>,
        running: &std::collections::HashSet<String>,
        now: std::time::Instant,
        grace: std::time::Duration,
        tracker: &mut fontatlas_activate::AppSetTracker,
    ) -> Result<Vec<fontatlas_activate::AppSetEvent>, ActivationError> {
        ActivationService::sync_app_sets(self, s, running, now, grace, tracker)
    }
    fn release_all_case_apps(&self, s: &Mutex<Store>) -> Result<usize, ActivationError> {
        ActivationService::release_all_case_apps(self, s)
    }
    fn suppress_case_app(
        &self,
        s: &Mutex<Store>,
        collection_id: i64,
        tracker: &mut fontatlas_activate::AppSetTracker,
    ) -> Result<ActivationReport, ActivationError> {
        ActivationService::suppress_case_app(self, s, collection_id, tracker)
    }
    fn relocate(
        &self,
        s: &Mutex<Store>,
        hashes: &[[u8; 32]],
        prefer_under: Option<&std::path::Path>,
        progress: &mut dyn FnMut(Progress),
    ) -> Result<ActivationReport, ActivationError> {
        ActivationService::relocate(self, s, hashes, prefer_under, progress)
    }
    fn relocate_to(
        &self,
        s: &Mutex<Store>,
        targets: &[([u8; 32], std::path::PathBuf)],
        progress: &mut dyn FnMut(Progress),
    ) -> Result<ActivationReport, ActivationError> {
        ActivationService::relocate_to(self, s, targets, progress)
    }
    fn restore_replaced(&self, s: &Mutex<Store>, id: i64) -> Result<RestoreOutcome, ActivationError> {
        ActivationService::restore_replaced(self, s, id)
    }
    fn replace_faces(
        &self,
        s: &Mutex<Store>,
        keys: &[FaceKey],
        scope: Option<Scope>,
        confirmed: &[fontatlas_activate::ConfirmedConflict],
        progress: &mut dyn FnMut(Progress),
    ) -> Result<ActivationReport, ActivationError> {
        ActivationService::replace_faces(self, s, keys, scope, confirmed, progress)
    }
    fn activate_auto(&self, s: &Mutex<Store>, keys: &[FaceKey], app: fontatlas_store::AutoApp) -> Result<ActivationReport, ActivationError> {
        ActivationService::activate_auto(self, s, keys, app)
    }
    fn adobe_fonts(&self) -> Option<Vec<crate::services::gf::AdobeFont>> {
        match fontatlas_activate::list_adobe_fonts(self.engine()) {
            Ok(v) => Some(v.into_iter().map(|f| crate::services::gf::AdobeFont { postscript_name: f.postscript_name, family: f.family, style: f.style }).collect()),
            Err(e) => {
                log::warn!("không liệt kê được Adobe Fonts: {e}");
                None
            }
        }
    }
}

/// Trước khi có engine (hoặc ở test không cần kích hoạt): mọi thao tác ghi trả `Unsupported`.
pub struct NoActivation;

impl ActivationApi for NoActivation {
    fn method(&self) -> &'static str {
        "none"
    }
    fn preflight(&self, _: &Mutex<Store>, _: &[FaceKey]) -> Result<ActivationReport, ActivationError> {
        Err(ActivationError::Unsupported)
    }
    fn activate_faces(&self, _: &Mutex<Store>, _: &[FaceKey], _: Option<Scope>, _: ConflictPolicy, _: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError> {
        Err(ActivationError::Unsupported)
    }
    fn activate_collection(&self, _: &Mutex<Store>, _: i64, _: Option<Scope>, _: ConflictPolicy, _: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError> {
        Err(ActivationError::Unsupported)
    }
    fn deactivate_faces(&self, _: &Mutex<Store>, _: &[FaceKey], _: DeactivatePolicy, _: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError> {
        Err(ActivationError::Unsupported)
    }
    fn deactivate_collection(&self, _: &Mutex<Store>, _: i64, _: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError> {
        Err(ActivationError::Unsupported)
    }
    fn activate_case(&self, _: &Mutex<Store>, _: i64, _: &[FaceKey], _: Option<Scope>, _: ConflictPolicy, _: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError> {
        Err(ActivationError::Unsupported)
    }
    fn deactivate_case(&self, _: &Mutex<Store>, _: i64, _: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError> {
        Err(ActivationError::Unsupported)
    }
    fn deactivate_all(&self, _: &Mutex<Store>, _: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError> {
        Err(ActivationError::Unsupported)
    }
    fn on_collection_deleted(&self, _: &Mutex<Store>, _: i64, _: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError> {
        Err(ActivationError::Unsupported)
    }
    fn set_scope(&self, _: &Mutex<Store>, _: Option<&[[u8; 32]]>, _: Scope) -> Result<ActivationReport, ActivationError> {
        Err(ActivationError::Unsupported)
    }
    fn state(&self, _: &Mutex<Store>) -> Result<Vec<CoreState>, ActivationError> {
        Ok(Vec::new())
    }
    fn availability(&self, _: &Mutex<Store>, _: &[[u8; 32]]) -> Result<Vec<Availability>, ActivationError> {
        Ok(Vec::new())
    }
    fn reconcile(&self, _: &Mutex<Store>, _: &mut dyn FnMut(Progress)) -> Result<ReconcileReport, ActivationError> {
        Ok(ReconcileReport::default())
    }
    fn reconcile_startup(&self, _: &Mutex<Store>, _: &mut dyn FnMut(Progress)) -> Result<ReconcileReport, ActivationError> {
        Ok(ReconcileReport::default())
    }
    fn shutdown(&self, _: &Mutex<Store>) -> Result<usize, ActivationError> {
        Ok(0)
    }
    fn unregister_orphans(&self, _: &Mutex<Store>) -> Result<OrphanReport, ActivationError> {
        Ok(OrphanReport::default())
    }
    fn sync_app_sets(
        &self,
        _: &Mutex<Store>,
        _: &std::collections::HashSet<String>,
        _: std::time::Instant,
        _: std::time::Duration,
        _: &mut fontatlas_activate::AppSetTracker,
    ) -> Result<Vec<fontatlas_activate::AppSetEvent>, ActivationError> {
        Ok(vec![])
    }
    fn release_all_case_apps(&self, _: &Mutex<Store>) -> Result<usize, ActivationError> {
        Ok(0)
    }
    fn suppress_case_app(&self, _: &Mutex<Store>, _: i64, _: &mut fontatlas_activate::AppSetTracker) -> Result<ActivationReport, ActivationError> {
        Ok(ActivationReport::default())
    }
    fn relocate(
        &self,
        _: &Mutex<Store>,
        _: &[[u8; 32]],
        _: Option<&std::path::Path>,
        _: &mut dyn FnMut(Progress),
    ) -> Result<ActivationReport, ActivationError> {
        Err(ActivationError::Unsupported)
    }
    fn relocate_to(&self, _: &Mutex<Store>, _: &[([u8; 32], std::path::PathBuf)], _: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError> {
        Err(ActivationError::Unsupported)
    }
    fn restore_replaced(&self, _: &Mutex<Store>, _: i64) -> Result<RestoreOutcome, ActivationError> {
        Err(ActivationError::Unsupported)
    }
    fn replace_faces(&self, _: &Mutex<Store>, _: &[FaceKey], _: Option<Scope>, _: &[fontatlas_activate::ConfirmedConflict], _: &mut dyn FnMut(Progress)) -> Result<ActivationReport, ActivationError> {
        Err(ActivationError::Unsupported)
    }
    fn activate_auto(&self, _: &Mutex<Store>, _: &[FaceKey], _: fontatlas_store::AutoApp) -> Result<ActivationReport, ActivationError> {
        Err(ActivationError::Unsupported)
    }
}

/// Engine của nền tảng đang chạy (CoreText trên macOS, stub trên nơi khác).
pub fn platform_api() -> Box<dyn ActivationApi> {
    Box::new(ActivationService::new(fontatlas_activate::platform_engine()))
}

impl From<ActivationError> for CmdError {
    fn from(e: ActivationError) -> Self {
        match e {
            ActivationError::Store(s) => CmdError::from(s),
            other => CmdError::new(&format!("activation_{}", other.code()), other.to_string()),
        }
    }
}

pub fn caps(state: &AppState) -> ActivationCapsDto {
    ActivationCapsDto { method: state.activation.method().into(), supported: state.activation.supported() }
}

fn writable(state: &AppState) -> Result<(), CmdError> {
    if state.activation.supported() {
        Ok(())
    } else {
        Err(CmdError::new("activation_unsupported", "nền tảng này chưa hỗ trợ kích hoạt font"))
    }
}

fn changed_hashes(r: &ActivationReport) -> Vec<String> {
    use fontatlas_activate::FileOutcome as F;
    r.results
        .iter()
        .filter(|x| matches!(x.outcome, F::Activated | F::Deactivated | F::KeptActive { .. }))
        .map(|x| x.hash_hex.clone())
        .collect()
}

fn finish(state: &AppState, r: ActivationReport) -> ActivationReportDto {
    crate::services::family_cards::invalidate();
    let hashes = changed_hashes(&r);
    if !hashes.is_empty() {
        state.hubs.activation.emit(ActivationEvent::Changed { hashes });
    }
    ActivationReportDto::from(&r)
}

/// Quy tắc ghim: font vừa được bật (hoặc đã bật sẵn) mà chưa có bản trong Thư viện → xếp hàng chép ở nền.
/// Không chờ, idempotent, lỗi bỏ qua (việc bật đã xong); Adobe không bao giờ tới đây (không `Activated`).
pub fn queue_library_copies(state: &std::sync::Arc<AppState>, r: &ActivationReportDto) {
    use crate::dto::activation::FileOutcomeDto as O;
    let hashes: Vec<[u8; 32]> = r
        .results
        .iter()
        .filter(|x| matches!(x.outcome, O::Activated | O::AlreadyActive))
        .filter_map(|x| blake3::Hash::from_hex(&x.hash_hex).ok().map(|h| *h.as_bytes()))
        .collect();
    if !hashes.is_empty() {
        let _ = crate::services::library_copy::queue(state, &hashes, true);
    }
}

fn policy(proceed: bool) -> ConflictPolicy {
    if proceed { ConflictPolicy::Proceed } else { ConflictPolicy::Ask }
}

fn reason_names(
    r: &ReasonDto,
    names: &std::collections::HashMap<i64, String>,
    case_names: &std::collections::HashMap<i64, String>,
    apps: &std::collections::HashMap<i64, Vec<String>>,
) -> ReasonNamesDto {
    match r {
        ReasonDto::Case { case_id } => ReasonNamesDto { collection_name: case_names.get(case_id).cloned(), app_names: vec![] },
        ReasonDto::Collection { collection_id } => ReasonNamesDto { collection_name: names.get(collection_id).cloned(), app_names: vec![] },
        // `collection_name` mang TÊN CASE ở đây: `case_id` là `cases.id`, tra trong bảng Case, không phải collections.
        ReasonDto::CaseApp { case_id } => ReasonNamesDto { collection_name: case_names.get(case_id).cloned(), app_names: apps.get(case_id).cloned().unwrap_or_default() },
        ReasonDto::Manual | ReasonDto::Auto { .. } => ReasonNamesDto { collection_name: None, app_names: vec![] },
    }
}

/// Mọi dòng trạng thái kèm danh sách face của file (file một face: `[0]`; TTC: nhiều face).
pub fn state_list(state: &AppState) -> Result<Vec<ActivationStateDto>, CmdError> {
    let rows = state.activation.state(state.store()?)?;
    state.with_store(|s| {
        let names: std::collections::HashMap<i64, String> = s.collections()?.into_iter().map(|c| (c.id, c.name)).collect();
        let case_names: std::collections::HashMap<i64, String> = s.cases(true)?.into_iter().map(|c| (c.id, c.name)).collect();
        let mut apps: std::collections::HashMap<i64, Vec<String>> = std::collections::HashMap::new();
        for b in s.case_bindings()? {
            let list = s.case_apps(b.case_id)?.into_iter().map(|a| if a.app_name.is_empty() { a.bundle_id } else { a.app_name }).collect();
            apps.insert(b.case_id, list);
        }
        let mut st = s
            .conn()
            .prepare(
                "SELECT f.face_index FROM faces f JOIN files fi ON fi.file_id = f.file_id WHERE fi.hash = ?1 ORDER BY f.face_index",
            )
            .map_err(fontatlas_store::StoreError::from)?;
        rows.into_iter()
            .map(|r| {
                let hash: Vec<u8> = (0..r.hash_hex.len() / 2).filter_map(|i| u8::from_str_radix(&r.hash_hex[2 * i..2 * i + 2], 16).ok()).collect();
                let faces: Vec<u32> = st
                    .query_map([&hash[..]], |x| x.get::<_, i64>(0))
                    .map_err(fontatlas_store::StoreError::from)?
                    .filter_map(|x| x.ok().map(|v| v as u32))
                    .collect();
                let mut dto = ActivationStateDto::from_core(r, if faces.is_empty() { vec![0] } else { faces });
                dto.reason_names = Some(dto.reasons.iter().map(|x| reason_names(x, &names, &case_names, &apps)).collect());
                Ok(dto)
            })
            .collect()
    })
}

pub fn preflight(state: &AppState, faces: &[FaceKeyDto]) -> Result<ActivationReportDto, CmdError> {
    writable(state)?;
    let keys = keys_of(faces)?;
    Ok(ActivationReportDto::from(&state.activation.preflight(state.store()?, &keys)?))
}

/// Khay "Tác vụ": kích hoạt/tắt hàng loạt hiện như một việc (không huỷ được: engine không dừng giữa chừng an toàn). Lỗi đã được lệnh
/// báo qua kết quả nên khay không thêm toast (không `errorKey`).
fn track<'a>(state: &'a AppState, title_key: &str) -> TaskGuard<'a> {
    let id = state.tasks.begin(None, TaskSpec::new(TaskKind::Activation, title_key), TaskState::Running);
    TaskGuard::with_error(&state.tasks, id, None)
}

fn tracked(task: &TaskGuard<'_>, progress: &mut dyn FnMut(ProgressDto), p: &fontatlas_activate::Progress) {
    let d = ProgressDto::from(p);
    task.progress(d.done as u64, Some(d.total as u64));
    progress(d);
}

pub fn activate(
    state: &AppState,
    faces: &[FaceKeyDto],
    scope: Option<ScopeDto>,
    proceed: bool,
    progress: &mut dyn FnMut(ProgressDto),
) -> Result<ActivationReportDto, CmdError> {
    writable(state)?;
    let task = track(state, "task.activate");
    let keys = keys_of(faces)?;
    let r = state.activation.activate_faces(state.store()?, &keys, scope.map(Into::into), policy(proceed), &mut |p| tracked(&task, progress, &p))?;
    task.end(TaskOutcome::Done);
    Ok(finish(state, r))
}

/// G7 + G7b "Giữ cả hai". Với font VARIABLE trong thư viện đang trùng PostScript name với bản STATIC đã cài: tạo bản sao đổi tên
/// của VF (`derived::derive_renamed_copy`, file gốc không đụng) rồi bật BẢN SAO cùng bản static: hai tên khác nhau nên dùng đồng thời
/// được. Kết quả của font gốc trả `activated` kèm `warning`: `renamed_copy` (hoặc `renamed_copy_restricted` khi `fsType` hạn chế: UI hiện
/// ghi chú giấy phép, không chặn) và `path` = bản sao. Các trường hợp còn lại (static bật sau VF đã cài, VF của app khác, không tạo được
/// bản sao) lùi về hành vi G7: đăng ký trùng tên (`proceed`), `warning` = `rename_failed:<mã>` khi thử tạo bản sao mà lỗi.
pub fn keep_both(
    state: &Arc<AppState>,
    faces: &[FaceKeyDto],
    scope: Option<ScopeDto>,
    progress: &mut dyn FnMut(ProgressDto),
) -> Result<ActivationReportDto, CmdError> {
    writable(state)?;
    let keys = keys_of(faces)?;
    let pre = state.activation.preflight(state.store()?, &keys)?;
    let mut derived: Vec<(FaceKey, FaceKey, bool)> = vec![]; // (gốc, bản sao, license_restricted)
    let mut fallback: Vec<FaceKey> = vec![];
    let mut fail_codes: std::collections::HashMap<[u8; 32], String> = std::collections::HashMap::new();
    for k in &keys {
        let conflicts = pre.results.iter().find(|r| r.hash_hex == FaceKeyDto::from(k).hash_hex).and_then(|r| match &r.outcome {
            fontatlas_activate::FileOutcome::NeedsConfirmation { conflicts } => Some(conflicts),
            _ => None,
        });
        // chỉ cặp "VF của thư viện ↔ static đã cài" (mọi xung đột thật đều như vậy) mới có bản sao đổi tên
        let derivable = conflicts.is_some_and(|c| {
            let real: Vec<_> = c.iter().filter(|x| !x.same_file).collect();
            !real.is_empty() && real.iter().all(|x| x.variable && x.existing_variable == Some(false))
        });
        if derivable {
            match crate::services::derived::derive_renamed_copy(state, &k.hash) {
                Ok((copy, dto)) => {
                    derived.push((*k, copy, dto.license_restricted));
                    continue;
                }
                Err(e) => {
                    let code = CmdError::from(e).code;
                    fail_codes.insert(k.hash, code.to_string());
                }
            }
        }
        fallback.push(*k);
    }
    let scope_core = scope.map(Into::into);
    let mut out = ActivationReportDto::default();
    if !fallback.is_empty() {
        let r = state.activation.activate_faces(state.store()?, &fallback, scope_core, policy(true), &mut |p| progress((&p).into()))?;
        let mut dto = ActivationReportDto::from(&r);
        for res in &mut dto.results {
            if res.warning.is_none()
                && let Some(code) = hash_of_hex(&res.hash_hex).and_then(|h| fail_codes.get(&h))
            {
                res.warning = Some(format!("rename_failed:{code}"));
            }
        }
        out = dto;
    }
    if !derived.is_empty() {
        let copies: Vec<FaceKey> = derived.iter().map(|d| d.1).collect();
        let r = state.activation.activate_faces(state.store()?, &copies, scope_core, ConflictPolicy::Ask, &mut |p| progress((&p).into()))?;
        let mut dto = ActivationReportDto::from(&r);
        for res in &mut dto.results {
            // trả kết quả dưới hash của font GỐC (cái người dùng đã chọn); `path` = bản sao
            if let Some((orig, copy, restricted)) = derived.iter().find(|d| FaceKeyDto::from(&d.1).hash_hex == res.hash_hex) {
                res.hash_hex = FaceKeyDto::from(orig).hash_hex;
                res.requested_faces = vec![orig.face_index];
                let _ = copy;
                if matches!(res.outcome, FileOutcomeDto::Activated | FileOutcomeDto::AlreadyActive) && res.warning.is_none() {
                    res.warning = Some(if *restricted { "renamed_copy_restricted" } else { "renamed_copy" }.into());
                }
            }
        }
        out.changed += dto.changed;
        out.needs_confirmation += dto.needs_confirmation;
        out.failed += dto.failed;
        out.results.extend(dto.results);
    }
    // `finish` phát `Changed` theo hash trong kết quả; bản sao là font mới của thư viện nên báo cả hash của nó
    let mut hashes: Vec<String> = out.results.iter().filter(|r| matches!(r.outcome, FileOutcomeDto::Activated)).map(|r| r.hash_hex.clone()).collect();
    hashes.extend(derived.iter().map(|d| FaceKeyDto::from(&d.1).hash_hex));
    if !hashes.is_empty() {
        state.hubs.activation.emit(ActivationEvent::Changed { hashes });
    }
    Ok(out)
}

fn hash_of_hex(h: &str) -> Option<[u8; 32]> {
    FaceKey::from_hex(h, 0).ok().map(|k| k.hash)
}

/// "Tắt bản cũ và bật bản này": như `activate` nhưng gỡ các bản xung đột theo ma trận (xem fontatlas-activate).
pub fn replace(
    state: &AppState,
    faces: &[FaceKeyDto],
    scope: Option<ScopeDto>,
    confirmed: &[ConfirmedConflictDto],
    progress: &mut dyn FnMut(ProgressDto),
) -> Result<ActivationReportDto, CmdError> {
    writable(state)?;
    let keys = keys_of(faces)?;
    let confirmed = confirmed
        .iter()
        .map(|c| Ok(fontatlas_activate::ConfirmedConflict { hash: FaceKey::from_hex(&c.hash_hex, 0).map_err(|e| CmdError::invalid_arg(e.to_string()))?.hash, existing_path: c.existing_path.clone() }))
        .collect::<Result<Vec<_>, CmdError>>()?;
    let r = state.activation.replace_faces(state.store()?, &keys, scope.map(Into::into), &confirmed, &mut |p| progress((&p).into()))?;
    Ok(finish(state, r))
}

/// Các bản cũ đã gỡ và chưa khôi phục (Cài đặt → Kích hoạt).
pub fn list_replaced(state: &AppState) -> Result<Vec<ReplacedEntryDto>, CmdError> {
    state.with_store(|s| {
        Ok(s.unrestored_replaced()?
            .into_iter()
            .map(|r| ReplacedEntryDto {
                id: r.id,
                hash_hex: r.hash.iter().map(|b| format!("{b:02x}")).collect(),
                path: r.old_path,
                owner: r.owner,
                scopes: r.scopes.into_iter().map(Into::into).collect(),
                postscript_names: r.postscript_names,
                created_at: r.created_at,
            })
            .collect())
    })
}

/// "Khôi phục bản cũ": đăng ký lại bản đã gỡ (cùng URL + scope) và tắt bản của Font Atlas đã thay nó.
pub fn restore_replaced(state: &AppState, id: i64) -> Result<RestoreOutcomeDto, CmdError> {
    writable(state)?;
    // hash của font Atlas đã thay: để giao diện cập nhật chấm bật/tắt của nó
    let hash_hex = state.with_store(|s| Ok(s.get_replaced(id)?.map(|r| r.hash.iter().map(|b| format!("{b:02x}")).collect::<String>())))?;
    let out = state.activation.restore_replaced(state.store()?, id)?;
    if let (RestoreOutcome::Restored, Some(h)) = (out, hash_hex) {
        state.hubs.activation.emit(ActivationEvent::Changed { hashes: vec![h] });
    }
    Ok(out.into())
}

/// "Bật tất cả" theo Dự án: font KHÔNG `missing` của Case đi qua đúng luồng `activate` (xung đột tên family/PostScript,
/// tải trước file cloud, báo cáo theo file); font `missing` không gửi xuống engine mà liệt kê ở `skipped_missing`.
/// Bật cả Case (Pairing Desk): lý do `case:<id>` (không phải `manual`, không phải `collection:`); tắt Case chỉ gỡ lý do này.
pub fn activate_case(
    state: &AppState,
    case_id: i64,
    scope: Option<ScopeDto>,
    proceed: bool,
    progress: &mut dyn FnMut(ProgressDto),
) -> Result<CaseActivationDto, CmdError> {
    writable(state)?;
    let task = track(state, "task.activate");
    let case = crate::services::cases::get_case(state, case_id)?;
    let (present, gone): (Vec<_>, Vec<_>) = case.faces.into_iter().partition(|f| !f.missing);
    let keys: Vec<FaceKeyDto> = present.into_iter().map(|f| f.key).collect();
    let report = if keys.is_empty() {
        ActivationReportDto { results: vec![], changed: 0, needs_confirmation: 0, failed: 0, busy: 0, busy_hashes: vec![] }
    } else {
        // Lý do `case:<id>` (không phải `manual`): màn "Đang bật" cho thấy font đến từ Case nào.
        let fks = keys_of(&keys)?;
        let r = state.activation.activate_case(state.store()?, case_id, &fks, scope.map(Into::into), policy(proceed), &mut |p| tracked(&task, progress, &p))?;
        finish(state, r)
    };
    task.end(TaskOutcome::Done);
    Ok(CaseActivationDto { report, skipped_missing: gone.into_iter().map(|f| f.key).collect() })
}

/// Tắt cả Case: gỡ lý do `case:<id>`; font còn lý do khác (bật tay, Dự án, app) vẫn bật.
pub fn deactivate_case(state: &AppState, case_id: i64, progress: &mut dyn FnMut(ProgressDto)) -> Result<ActivationReportDto, CmdError> {
    writable(state)?;
    let task = track(state, "task.deactivate");
    let r = state.activation.deactivate_case(state.store()?, case_id, &mut |p| tracked(&task, progress, &p))?;
    task.end(TaskOutcome::Done);
    Ok(finish(state, r))
}
pub fn activate_collection(
    state: &AppState,
    collection_id: i64,
    scope: Option<ScopeDto>,
    proceed: bool,
    progress: &mut dyn FnMut(ProgressDto),
) -> Result<ActivationReportDto, CmdError> {
    writable(state)?;
    // ảnh chụp theo luật LÚC BẤM: không đồng bộ được thì báo lỗi, không bật theo danh sách cũ
    crate::services::smart_sets::sync_set(state, collection_id)?;
    let task = track(state, "task.activate");
    let r = state.activation.activate_collection(state.store()?, collection_id, scope.map(Into::into), policy(proceed), &mut |p| tracked(&task, progress, &p))?;
    task.end(TaskOutcome::Done);
    // Smart Set: font đã thử mà không bật được (xung đột chưa xác nhận, lỗi) thôi được mời "Bật thêm" tới lần bật sau
    let skipped: Vec<[u8; 32]> = r
        .results
        .iter()
        .filter(|x| matches!(x.outcome, fontatlas_activate::FileOutcome::NeedsConfirmation { .. } | fontatlas_activate::FileOutcome::Failed { .. }))
        .filter_map(|x| blake3::Hash::from_hex(&x.hash_hex).ok().map(|h| *h.as_bytes()))
        .collect();
    let _ = state.with_store(|s| Ok(s.set_smart_skipped(collection_id, &skipped)?));
    Ok(finish(state, r))
}

/// Như `deactivate` nhưng KHÔNG hiện việc trong khay: dành cho lời gọi nội bộ (một việc khác đã hiện, hoặc gọi lặp từng face).
pub fn deactivate_quiet(state: &AppState, faces: &[FaceKeyDto], force: bool) -> Result<ActivationReportDto, CmdError> {
    writable(state)?;
    let keys = keys_of(faces)?;
    let pol = if force { DeactivatePolicy::Force } else { DeactivatePolicy::Ask };
    let r = state.activation.deactivate_faces(state.store()?, &keys, pol, &mut |_| {})?;
    Ok(finish(state, r))
}

pub fn deactivate(state: &AppState, faces: &[FaceKeyDto], force: bool, progress: &mut dyn FnMut(ProgressDto)) -> Result<ActivationReportDto, CmdError> {
    writable(state)?;
    let task = track(state, "task.deactivate");
    let keys = keys_of(faces)?;
    let pol = if force { DeactivatePolicy::Force } else { DeactivatePolicy::Ask };
    let r = state.activation.deactivate_faces(state.store()?, &keys, pol, &mut |p| tracked(&task, progress, &p))?;
    task.end(TaskOutcome::Done);
    Ok(finish(state, r))
}

/// B7: chuyển đăng ký của các font ĐANG BẬT sang bản chép (hoặc đường dẫn mới). Người dùng bấm "Switch active fonts to the
/// organized copies"; không bao giờ tự chạy. `prefer_under` = gốc Organized Library (chỉ nhận vị trí dưới đó).
/// Như `relocate` nhưng không hiện việc trong khay (lời gọi nội bộ sau khi chép Organized Library).
pub fn relocate_quiet(state: &AppState, faces: &[FaceKeyDto], prefer_under: Option<&str>) -> Result<ActivationReportDto, CmdError> {
    writable(state)?;
    let mut hashes: Vec<[u8; 32]> = keys_of(faces)?.into_iter().map(|k| k.hash).collect();
    hashes.sort();
    hashes.dedup();
    let root = prefer_under.map(std::path::Path::new);
    let r = state.activation.relocate(state.store()?, &hashes, root, &mut |_| {})?;
    Ok(finish(state, r))
}

pub fn relocate(state: &AppState, faces: &[FaceKeyDto], prefer_under: Option<&str>, progress: &mut dyn FnMut(ProgressDto)) -> Result<ActivationReportDto, CmdError> {
    writable(state)?;
    let task = track(state, "task.relocate");
    let mut hashes: Vec<[u8; 32]> = keys_of(faces)?.into_iter().map(|k| k.hash).collect();
    hashes.sort();
    hashes.dedup();
    let root = prefer_under.map(std::path::Path::new);
    let r = state.activation.relocate(state.store()?, &hashes, root, &mut |p| tracked(&task, progress, &p))?;
    task.end(TaskOutcome::Done);
    Ok(finish(state, r))
}

/// B7 Hoàn tác: đưa đăng ký của từng font về đường cụ thể (đường cũ đã ghi trước khi chuyển). Kết quả theo file như `relocate`.
pub fn relocate_to(state: &AppState, targets: &[RelocateTargetDto], progress: &mut dyn FnMut(ProgressDto)) -> Result<ActivationReportDto, CmdError> {
    writable(state)?;
    let task = track(state, "task.relocate");
    let mut list = Vec::with_capacity(targets.len());
    for t in targets {
        let key = keys_of(std::slice::from_ref(&t.face))?.remove(0);
        list.push((key.hash, std::path::PathBuf::from(&t.path)));
    }
    let r = state.activation.relocate_to(state.store()?, &list, &mut |p| tracked(&task, progress, &p))?;
    task.end(TaskOutcome::Done);
    Ok(finish(state, r))
}

pub fn deactivate_collection(state: &AppState, collection_id: i64, progress: &mut dyn FnMut(ProgressDto)) -> Result<ActivationReportDto, CmdError> {
    writable(state)?;
    let task = track(state, "task.deactivate");
    let r = state.activation.deactivate_collection(state.store()?, collection_id, &mut |p| tracked(&task, progress, &p))?;
    task.end(TaskOutcome::Done);
    Ok(finish(state, r))
}

pub fn deactivate_all(state: &AppState, progress: &mut dyn FnMut(ProgressDto)) -> Result<ActivationReportDto, CmdError> {
    writable(state)?;
    let task = track(state, "task.deactivate");
    let r = state.activation.deactivate_all(state.store()?, &mut |p| tracked(&task, progress, &p))?;
    task.end(TaskOutcome::Done);
    Ok(finish(state, r))
}

/// Font nào đang "Có sẵn trên máy" (file giống hệt do bên khác cung cấp)? Tính lại mỗi lần; `faces` là các face
/// cần kiểm thêm ngoài tập đã nhớ. Rỗng khi nền tảng chưa hỗ trợ.
pub fn availability(state: &AppState, faces: &[FaceKeyDto]) -> Result<Vec<AvailabilityDto>, CmdError> {
    if !state.activation.supported() {
        return Ok(vec![]);
    }
    let keys = keys_of(faces)?;
    let mut hashes: Vec<[u8; 32]> = keys.iter().map(|k| k.hash).collect();
    hashes.sort_unstable();
    hashes.dedup();
    let list = state.activation.availability(state.store()?, &hashes)?;
    state.with_store(|s| {
        let mut st = s
            .conn()
            .prepare("SELECT f.face_index FROM faces f JOIN files fi ON fi.file_id = f.file_id WHERE fi.hash = ?1 ORDER BY f.face_index")
            .map_err(fontatlas_store::StoreError::from)?;
        list.into_iter()
            .map(|a| {
                let hash: Vec<u8> = (0..a.hash_hex.len() / 2).filter_map(|i| u8::from_str_radix(&a.hash_hex[2 * i..2 * i + 2], 16).ok()).collect();
                let mut fs: Vec<u32> = st
                    .query_map([&hash[..]], |x| x.get::<_, i64>(0))
                    .map_err(fontatlas_store::StoreError::from)?
                    .filter_map(|x| x.ok().map(|v| v as u32))
                    .collect();
                if fs.is_empty() {
                    fs.push(0);
                }
                Ok(AvailabilityDto { hash_hex: a.hash_hex, faces: fs, owner: a.owner.into(), path: a.path })
            })
            .collect()
    })
}

/// Đổi phạm vi (session ↔ persistent) của các font ĐANG bật, không tắt giữa chừng (đăng ký scope mới trước, rồi gỡ scope cũ).
pub fn set_scope(state: &AppState, faces: &[FaceKeyDto], scope: ScopeDto) -> Result<ActivationReportDto, CmdError> {
    writable(state)?;
    let keys = keys_of(faces)?;
    let mut hashes: Vec<[u8; 32]> = keys.iter().map(|k| k.hash).collect();
    hashes.sort_unstable();
    hashes.dedup();
    let r = state.activation.set_scope(state.store()?, Some(&hashes), scope.into())?;
    Ok(finish(state, r))
}

/// Setting user.db: lựa chọn đã nhớ cho cặp VF↔static (G7). Thiếu / giá trị lạ = hỏi mỗi lần.
pub const SETTING_VF_POLICY: &str = "activation_vf_policy";

pub fn vf_policy(state: &AppState) -> Result<VfPolicyDto, CmdError> {
    state.with_user(|u| Ok(vf_policy_of(u.setting(SETTING_VF_POLICY)?.as_deref())))
}

fn vf_policy_of(raw: Option<&str>) -> VfPolicyDto {
    match raw {
        Some("vf") => VfPolicyDto::Vf,
        Some("static") => VfPolicyDto::Static,
        Some("both") => VfPolicyDto::Both,
        _ => VfPolicyDto::Ask,
    }
}

/// `Ask` xoá lựa chọn đã nhớ (không ghi chuỗi "ask": bản cũ đọc setting này sẽ coi là hỏi mỗi lần).
pub fn set_vf_policy(state: &AppState, policy: VfPolicyDto) -> Result<(), CmdError> {
    let v = match policy {
        VfPolicyDto::Ask => "",
        VfPolicyDto::Vf => "vf",
        VfPolicyDto::Static => "static",
        VfPolicyDto::Both => "both",
    };
    state.with_user(|u| Ok(u.set_setting(SETTING_VF_POLICY, v)?))
}

/// Bật/tắt giữ font kích hoạt sau khi thoát: ghi setting, đổi scope các font đang bật, đánh dấu đã onboarding.
pub fn set_keep(state: &AppState, on: bool) -> Result<(), CmdError> {
    state.with_user(|u| {
        u.set_setting(SETTING_ACTIVATION_KEEP, if on { "1" } else { "0" })?;
        u.set_setting(SETTING_ACTIVATION_ONBOARDED, "1")?;
        Ok(())
    })?;
    if state.activation.supported() {
        let scope = if on { Scope::Persistent } else { Scope::Session };
        state.activation.set_scope(state.store()?, None, scope)?;
    }
    Ok(())
}

/// Đối soát DB ↔ hệ điều hành. `always`: gửi `Reconciled` cả khi không có gì mới (lúc mở app).
pub fn reconcile_now(state: &Arc<AppState>, always: bool) {
    reconcile_pass(state, always, 0, false);
}

/// Lượt đối soát lúc mở app (gọi đúng một lần từ `boot`, TRƯỚC khi broker/fontreq nhận yêu cầu): ngoài việc đối soát còn xoá lý do auto-on
/// của phiên trước. Các lượt bù của lượt này đã là lượt thường.
pub fn reconcile_startup(state: &Arc<AppState>) {
    reconcile_pass(state, true, 0, true);
}

/// Dọn đăng ký session mồ côi (chạy nền sau khi UI lên, không chặn boot). Bỏ qua lượt này nếu phát hiện process Font Atlas KHÁC đang sống:
/// đăng ký session là của cả phiên đăng nhập nên instance kia có thể đang dùng đúng font mà DB của ta ghi là tắt. Chỉ đọc danh sách process, không kill.
pub fn sweep_orphans(state: &Arc<AppState>) {
    // Instance khác có thể chỉ vừa khởi động/đang thoát: thử lại vài lần ngắn trước khi bỏ qua lượt này.
    const TRIES: u32 = 3;
    for attempt in 1..=TRIES {
        if !instances::another_running() {
            break;
        }
        if attempt == TRIES {
            log::info!("có Font Atlas khác đang chạy: bỏ qua dọn đăng ký session mồ côi lượt này");
            return;
        }
        std::thread::sleep(std::time::Duration::from_secs(3));
    }
    let Ok(store) = state.store() else { return };
    match state.activation.unregister_orphans(store) {
        Ok(r) if r.listing_failed => log::warn!("không liệt kê được font hệ thống: bỏ qua dọn đăng ký mồ côi"),
        Ok(r) if r.unregistered > 0 || r.failed > 0 => log::info!("dọn đăng ký session mồ côi: gỡ {} (lỗi {})", r.unregistered, r.failed),
        Ok(_) => log::info!("dọn đăng ký session mồ côi: không có gì để dọn"),
        Err(e) => log::warn!("dọn đăng ký session mồ côi lỗi: {e:?}"),
    }
}

/// Hash bị thao tác khác giữ thì lượt đối soát bỏ qua nó; xếp tối đa 2 lượt BÙ (mỗi lượt sau ~1,5 s) để không phải đợi lần quét sau.
const RECONCILE_MAKEUP_PASSES: u32 = 2;
const RECONCILE_MAKEUP_DELAY: std::time::Duration = std::time::Duration::from_millis(1500);

/// Giữ một lượt bù trong `pending`; giảm khi drop — kể cả khi `reconcile_pass` panic trong luồng bù (test chờ `pending == 0` không treo).
struct MakeupGuard(Arc<AppState>);

impl MakeupGuard {
    fn new(st: &Arc<AppState>) -> Self {
        st.reconcile_makeup.pending.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        MakeupGuard(Arc::clone(st))
    }
}

impl Drop for MakeupGuard {
    fn drop(&mut self) {
        self.0.reconcile_makeup.pending.fetch_sub(1, std::sync::atomic::Ordering::SeqCst);
    }
}

/// Trạng thái các lượt đối soát bù: đếm lượt đang chờ/chạy (test chờ về 0 thay vì đoán theo đồng hồ) và cách chờ (tiêm được).
#[derive(Default)]
pub struct MakeupState {
    pending: std::sync::atomic::AtomicUsize,
    waiter: Mutex<Option<Arc<dyn Fn() + Send + Sync>>>,
}

impl MakeupState {
    /// Số lượt bù đã xếp mà chưa chạy xong.
    pub fn pending(&self) -> usize {
        self.pending.load(std::sync::atomic::Ordering::SeqCst)
    }

    /// Thay cách chờ trước mỗi lượt bù (mặc định ngủ ~1,5 s). Chỉ cho test: biến "đợi bao lâu" thành "đợi sự kiện".
    #[doc(hidden)]
    pub fn set_waiter(&self, f: impl Fn() + Send + Sync + 'static) {
        *self.waiter.lock().unwrap_or_else(|e| e.into_inner()) = Some(Arc::new(f));
    }

    fn wait(&self) {
        let w = self.waiter.lock().unwrap_or_else(|e| e.into_inner()).clone();
        match w {
            Some(f) => f(),
            None => std::thread::sleep(RECONCILE_MAKEUP_DELAY),
        }
    }
}

fn reconcile_pass(state: &Arc<AppState>, always: bool, attempt: u32, startup: bool) {
    if !state.activation.supported() {
        return;
    }
    let Ok(store) = state.store() else { return };
    let mut progress = |p: Progress| state.hubs.activation.emit(ActivationEvent::Progress { progress: (&p).into() });
    let result = if startup { state.activation.reconcile_startup(store, &mut progress) } else { state.activation.reconcile(store, &mut progress) };
    match result {
        Ok(r) => {
            let dto = ReconcileReportDto::from(&r);
            if always || dto.is_notable() {
                state.hubs.activation.emit(ActivationEvent::Reconciled { report: dto });
            }
            if r.busy > 0 && attempt < RECONCILE_MAKEUP_PASSES && !state.scans.is_shutting_down() {
                let guard = MakeupGuard::new(state);
                // nếu không dựng được luồng, closure (và `guard`) bị drop ⇒ `pending` tự giảm
                let _ = std::thread::Builder::new().name("fontatlas-reconcile-makeup".into()).spawn(move || {
                    let st = Arc::clone(&guard.0);
                    st.reconcile_makeup.wait();
                    // app có thể đã tắt trong lúc chờ: không chạy lượt bù sau khi tắt
                    if !st.scans.is_shutting_down() {
                        reconcile_pass(&st, false, attempt + 1, false); // lượt bù luôn là lượt thường: không xoá lý do auto của phiên hiện tại
                    }
                    drop(guard);
                });
            }
        }
        Err(e) => log::warn!("đối soát kích hoạt lỗi: {e}"),
    }
}

/// Xoá collection: gỡ font collection đang giữ TRƯỚC khi xoá hàng (bảng hợp đồng Plan 7).
pub fn before_delete_collection(state: &AppState, id: i64) -> Result<(), CmdError> {
    if !state.activation.supported() {
        return Ok(());
    }
    state.activation.on_collection_deleted(state.store()?, id, &mut |_| {})?;
    Ok(())
}

/// Thoát app: gỡ đăng ký scope session (persistent giữ nguyên).
pub fn on_exit(state: &AppState) {
    if !state.activation.supported() {
        return;
    }
    if let Ok(store) = state.store()
        && let Err(e) = state.activation.release_all_case_apps(store)
    {
        log::warn!("gỡ lý do app của Case lúc thoát lỗi: {e}");
    }
    if let Ok(store) = state.store()
        && let Err(e) = state.activation.shutdown(store)
    {
        log::warn!("gỡ font session lúc thoát lỗi: {e}");
    }
}
