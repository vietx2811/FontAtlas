//! Online Sources, phần kích hoạt: font thiếu (broker `ensure` từ plugin) có trên Google Fonts → tải ngầm (việc trong khay `auto=1`)
//! → kích hoạt ở `on_done` → nhật ký "downloaded" + ghi nhớ để Hoàn tác (tắt đúng các face vừa bật, không xoá file).
use std::collections::HashSet;
use std::sync::{Arc, Mutex};

use fontatlas_activate::activate_fetched;
use fontatlas_broker::{FontReq, OnlineFallback};
use fontatlas_store::{AutoApp, AutoLogEntry, FaceKey};

use crate::services::gf;
use crate::state::AppState;

/// Một lần tự tải + bật xong, còn Hoàn tác được.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AutoFetched {
    pub family: String,
    /// Chỉ các face MỚI bật lần này (đã bật từ trước thì không nằm đây: Hoàn tác không được tắt font người dùng đang dùng).
    pub faces: Vec<FaceKey>,
}

#[derive(Default)]
pub struct OnlineState {
    recent: Mutex<Vec<AutoFetched>>,
}

const KEEP_RECENT: usize = 20;

impl OnlineState {
    fn push(&self, f: AutoFetched) {
        let mut g = self.recent.lock().unwrap_or_else(|e| e.into_inner());
        g.retain(|x| x.family != f.family);
        g.push(f);
        let n = g.len();
        if n > KEEP_RECENT {
            g.drain(..n - KEEP_RECENT);
        }
    }
    fn take(&self, family: &str) -> Option<AutoFetched> {
        let mut g = self.recent.lock().unwrap_or_else(|e| e.into_inner());
        let i = g.iter().position(|x| x.family.eq_ignore_ascii_case(family))?;
        Some(g.remove(i))
    }
    pub fn recent(&self) -> Vec<AutoFetched> {
        self.recent.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
}

/// Hoàn tác lần tự tải gần nhất của `family`: tắt các face vừa bật. Trả số face đã xử lý (0 = không có gì để hoàn tác).
pub fn undo(state: &AppState, family: &str) -> Result<usize, crate::error::CmdError> {
    let Some(f) = state.online.take(family) else { return Ok(0) };
    let store = state.store()?;
    state
        .activation
        .deactivate_faces(store, &f.faces, fontatlas_activate::DeactivatePolicy::Ask, &mut |_| {})
        .map_err(|e| crate::error::CmdError::internal(e.to_string()))?;
    Ok(f.faces.len())
}

/// Các lần tự tải còn Hoàn tác được (mới nhất cuối).
pub fn recent_dtos(state: &AppState) -> Vec<crate::dto::gf::GfAutoFetchedDto> {
    state.online.recent().into_iter().map(|f| crate::dto::gf::GfAutoFetchedDto { family: f.family, face_count: f.faces.len() as u32 }).collect()
}

fn label(f: &FontReq) -> String {
    f.ps.clone().filter(|s| !s.trim().is_empty()).or_else(|| f.family.clone()).unwrap_or_default()
}

fn log(state: &AppState, app: AutoApp, doc: &Option<String>, requested: &str, outcome: &str, hash: Option<[u8; 32]>) {
    let _ = state.with_store(|s| {
        s.log_auto(&AutoLogEntry { app, doc: doc.clone(), requested: requested.to_string(), outcome: outcome.to_string(), hash })
            .map_err(|e| crate::error::CmdError::internal(e.to_string()))
    });
}

/// Việc xong (luồng việc của gf): bật các face vừa tải bằng đường kích hoạt tự động rồi ghi nhận kết quả.
fn finish(state: &Arc<AppState>, app: AutoApp, doc: Option<String>, family: String, requested: String, result: Result<Vec<FaceKey>, gf::GfError>) {
    let keys = match result {
        Ok(k) if !k.is_empty() => k,
        Ok(_) => return log(state, app, &doc, &requested, "failed", None),
        Err(e) => return log(state, app, &doc, &requested, if e.code() == "offline" { "offline" } else { "failed" }, None),
    };
    let Ok(store) = state.store() else { return };
    let act = |k: &[FaceKey]| state.activation.activate_auto(store, k, app);
    match activate_fetched(&act, &keys) {
        Ok(fresh) => {
            log(state, app, &doc, &requested, "downloaded", keys.first().map(|k| k.hash));
            state.online.push(AutoFetched { family, faces: fresh });
        }
        Err((code, _)) => log(state, app, &doc, &requested, if code == "conflict" { "conflict" } else { "failed" }, keys.first().map(|k| k.hash)),
    }
}

/// Nguồn trực tuyến của broker: tra danh mục (cache, không mạng) rồi tải ngầm. Không chặn phản hồi broker.
pub struct AppOnline<'a>(pub &'a Arc<AppState>);

impl OnlineFallback for AppOnline<'_> {
    fn fetch_in_background(&self, app: AutoApp, doc: Option<&str>, missing: &[FontReq]) -> Vec<bool> {
        let state = self.0;
        if !gf::enabled(state) {
            return vec![false; missing.len()];
        }
        let Some(ix) = gf::index(state) else { return vec![false; missing.len()] };
        let mut started: HashSet<String> = HashSet::new();
        missing
            .iter()
            .map(|m| {
                let fam = match ix.lookup_missing(m.ps.as_deref().map(str::trim).filter(|s| !s.is_empty()), m.family.as_deref().map(str::trim).filter(|s| !s.is_empty())) {
                    Some(f) => f.family.clone(),
                    None => return false,
                };
                // Nhiều style cùng họ trong một yêu cầu: một việc, một lần bật.
                if !started.insert(fontatlas_gfonts::index::norm(&fam)) {
                    return true;
                }
                let (st, d, f2, req) = (Arc::clone(state), doc.map(String::from), fam.clone(), label(m));
                let on_done: gf::OnDone = Box::new(move |r| finish(&st, app, d, f2, req, r));
                gf::ensure_family_auto(state, &fam, Some(on_done)).is_ok()
            })
            .collect()
    }
}
