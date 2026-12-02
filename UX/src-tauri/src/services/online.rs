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
    /// Số họ đang tải theo từng tài liệu: mỗi tài liệu một lượt tải một lúc.
    docs: Mutex<std::collections::HashMap<String, usize>>,
    recent: Mutex<Vec<AutoFetched>>,
}

const KEEP_RECENT: usize = 20;
/// Tối đa họ tải mới cho MỘT yêu cầu của plugin.
pub const MAX_FAMILIES_PER_REQUEST: usize = 10;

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
    // plugin hỏi lại đúng lúc việc tải xong: `ensure` có thể đang bật cùng font → lần bật của ta gặp "bận". Thử lại vài lần ngắn;
    // khi bản kia xong, lần của ta thấy "đã bật" và coi là thành công.
    let mut result = activate_fetched(&act, &keys);
    for _ in 0..4 {
        match &result {
            Err((code, _)) if code != "conflict" => {
                std::thread::sleep(std::time::Duration::from_millis(150));
                result = activate_fetched(&act, &keys);
            }
            _ => break,
        }
    }
    match result {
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
        let Some(ix) = gf::index(state) else {
            // chưa có danh mục (FE chưa mở Online Sources, hoặc mới cài): làm mới nền và báo "đang tải"; làm xong thì TỰ tải + bật các họ
            // đã xin (không đợi plugin hỏi lại: hộp thoại "Missing Fonts" của InDesign chặn việc hỏi lại)
            if doc.is_none() {
                return vec![false; missing.len()];
            }
            let (st, d, reqs) = (Arc::clone(state), doc.map(String::from), missing.to_vec());
            let queued = gf::refresh_then(
                state,
                Box::new(move |s| {
                    if gf::index(s).is_some() {
                        AppOnline(&st).fetch_in_background(app, d.as_deref(), &reqs);
                    } else {
                        // vẫn không có danh mục (mất mạng): ghi nhận để lần hỏi sau biết
                        for m in &reqs {
                            log(&st, app, &d, &label(m), "offline", None);
                        }
                    }
                }),
            );
            return vec![queued; missing.len()];
        };
        let mut started: HashSet<String> = HashSet::new();
        // một lượt tải một lúc cho mỗi tài liệu: lượt trước chưa xong thì chỉ trả lời "đang tải" cho họ đang tải, không mở thêm việc
        let busy_doc = doc.is_some_and(|d| state.online.docs.lock().unwrap_or_else(|e| e.into_inner()).get(d).is_some_and(|n| *n > 0));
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
                if busy_doc {
                    return gf::is_fetching(state, &fam);
                }
                // trần số họ tải mới mỗi yêu cầu: tài liệu khổng lồ không làm ngập hàng đợi chung
                if started.len() > MAX_FAMILIES_PER_REQUEST {
                    return false;
                }
                let (st, d, f2, req) = (Arc::clone(state), doc.map(String::from), fam.clone(), label(m));
                let key = doc.map(String::from);
                if let Some(k) = &key {
                    *state.online.docs.lock().unwrap_or_else(|e| e.into_inner()).entry(k.clone()).or_insert(0) += 1;
                }
                let on_done: gf::OnDone = Box::new(move |r| {
                    if let Some(k) = &key {
                        let mut g = st.online.docs.lock().unwrap_or_else(|e| e.into_inner());
                        if let Some(n) = g.get_mut(k) {
                            *n = n.saturating_sub(1);
                            if *n == 0 {
                                g.remove(k);
                            }
                        }
                    }
                    finish(&st, app, d, f2, req, r)
                });
                let ok = gf::ensure_family_auto(state, &fam, Some(on_done)).is_ok();
                if !ok && let Some(k) = doc {
                    // không khởi động được: trả lại phần đã cộng
                    let mut g = state.online.docs.lock().unwrap_or_else(|e| e.into_inner());
                    if let Some(n) = g.get_mut(k) {
                        *n = n.saturating_sub(1);
                        if *n == 0 {
                            g.remove(k);
                        }
                    }
                }
                ok
            })
            .collect()
    }
}

// ---------- OnlineSource / LocalIndex cho `resolve_missing` (kiểm file thiết kế trong app) ----------

use fontatlas_activate::{LocalIndex, MissingFont, OnlineError, OnlineFace, OnlineFamily, OnlineSource};

fn online_err(e: gf::GfError) -> OnlineError {
    match e {
        gf::GfError::Offline(m) => OnlineError::Offline(m),
        gf::GfError::Disabled => OnlineError::Disabled,
        gf::GfError::ShaMismatch(m) => OnlineError::ShaMismatch(m),
        gf::GfError::NotInCatalog => OnlineError::NotInCatalog,
        gf::GfError::NotWritable(m) => OnlineError::NotWritable(m),
        other => OnlineError::IoFailed(other.to_string()),
    }
}

/// Google Fonts làm `OnlineSource`: `lookup` đọc cache danh mục (không mạng); `fetch` tải + lập chỉ mục và CHỜ xong
/// (gọi trên luồng việc, không phải luồng broker/UI).
pub struct GfOnline<'a>(pub &'a Arc<AppState>);

impl OnlineSource for GfOnline<'_> {
    fn lookup(&self, font: &MissingFont) -> Result<Option<OnlineFamily>, OnlineError> {
        let clean = |s: &Option<String>| s.as_deref().map(str::trim).filter(|s| !s.is_empty()).map(String::from);
        let found = gf::lookup(self.0, clean(&font.ps).as_deref(), clean(&font.family).as_deref()).map_err(online_err)?;
        Ok(found.map(|f| OnlineFamily { family: f.family, faces: f.faces.into_iter().map(|(ps, version)| OnlineFace { postscript_name: ps, version }).collect() }))
    }

    fn fetch(&self, family: &OnlineFamily) -> Result<Vec<FaceKey>, OnlineError> {
        let (tx, rx) = std::sync::mpsc::channel();
        gf::ensure_family_auto(self.0, &family.family, Some(Box::new(move |r| drop(tx.send(r))))).map_err(online_err)?;
        rx.recv().map_err(|_| OnlineError::IoFailed("việc tải bị gián đoạn".into()))?.map_err(online_err)
    }
}

/// Thư viện làm `LocalIndex`: chỉ xét nguồn KHÔNG phải thư mục tải về của Google. Chỉ mục không lưu chuỗi phiên bản nên khớp
/// theo PostScript name (tham số `version` bị bỏ qua ở v1).
pub struct LibraryLocal<'a>(pub &'a AppState);

impl LocalIndex for LibraryLocal<'_> {
    fn find(&self, postscript_name: &str, _version: &str) -> Option<FaceKey> {
        gf::local_face_by_ps(self.0, postscript_name)
    }
}
