//! AI bật/tắt font qua MCP (spec MCP v2 §1, §2.6). Chạy trong app (tiến trình `--mcp` chỉ đọc nên gửi lệnh qua socket cục bộ,
//! xem `ai_socket`). Không hộp xác nhận: an toàn dựa vào trần ≤ 50 face/lần, ≤ 200 face/giờ, nhật ký 30 ngày và Hoàn tác.
//! Chỉ nhận face có trong thư viện (Adobe không bao giờ có ở đây: không file, không đường dẫn). Kết quả chỉ là mã + số đếm.

use std::collections::HashMap;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dto::activation::{FileOutcomeDto, ScopeDto};
use crate::dto::library::FaceKeyDto;
use crate::error::CmdError;
use crate::state::AppState;

/// Công tắc trong `user.db`: thiếu = BẬT (owner 2026-12-03); "0" = tắt.
pub const SETTING_ACTIVATE: &str = "ai_mcp_activate";
pub const MAX_PER_CALL: usize = 50;
pub const MAX_PER_HOUR: i64 = 200;
/// Thời gian toast "Hoàn tác" (giây); sau đó hoàn tác từ Nhật ký.
pub const UNDO_WINDOW_SECS: i64 = 30;
const RETENTION_SECS: i64 = 30 * 24 * 3600;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum AiAction {
    Activate,
    Deactivate,
}

impl AiAction {
    fn as_str(self) -> &'static str {
        match self {
            AiAction::Activate => "activate",
            AiAction::Deactivate => "deactivate",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiRequest {
    pub action: AiAction,
    /// Tên app AI (từ `clientInfo` của MCP), đã làm sạch ở phía nhận.
    pub app: String,
    pub faces: Vec<FaceKeyDto>,
    /// Chỉ cho `activate`; mặc định phiên.
    #[serde(default)]
    pub scope: Option<ScopeDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, rename_all = "camelCase")]
pub struct AiItem {
    pub face: FaceKeyDto,
    pub code: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AiOutcome {
    #[ts(type = "number")]
    pub log_id: i64,
    pub action: AiAction,
    pub app: String,
    pub done: Vec<FaceKeyDto>,
    pub skipped: Vec<AiItem>,
    pub failed: Vec<AiItem>,
    #[ts(type = "number")]
    pub undo_until: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct UndoFace {
    face: FaceKeyDto,
    /// `session` | `persistent` (đăng ký trước khi tắt, để bật lại đúng phạm vi).
    scope: String,
}

/// Sự kiện `ai-activation` cho giao diện (toast "Claude vừa bật 3 font"): chỉ số lượng, không khoá font.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AiEventDto {
    #[ts(type = "number")]
    pub log_id: i64,
    pub app: String,
    pub action: AiAction,
    pub done: u32,
    pub skipped: u32,
    pub failed: u32,
    #[ts(type = "number")]
    pub undo_until: i64,
}

impl From<&AiOutcome> for AiEventDto {
    fn from(o: &AiOutcome) -> Self {
        AiEventDto { log_id: o.log_id, app: o.app.clone(), action: o.action, done: o.done.len() as u32, skipped: o.skipped.len() as u32, failed: o.failed.len() as u32, undo_until: o.undo_until }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AiLogPageDto {
    pub total: u32,
    pub entries: Vec<AiLogEntryDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AiLogEntryDto {
    #[ts(type = "number")]
    pub id: i64,
    /// Epoch giây.
    #[ts(type = "number")]
    pub at: i64,
    pub app: String,
    pub action: AiAction,
    pub requested: u32,
    pub done: u32,
    pub skipped: u32,
    pub failed: u32,
    /// Mã bỏ qua/lỗi (có thể lặp): giao diện hiện lý do; không tên font, không đường dẫn.
    pub skip_codes: Vec<String>,
    pub undone: bool,
    /// Còn hoàn tác được (chưa hoàn tác, có việc để đảo).
    pub can_undo: bool,
}

fn now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

/// Tên app AI chỉ để hiển thị: bỏ ký tự điều khiển/định dạng, cắt 40 ký tự.
pub fn clean_app(s: &str) -> String {
    let t: String = s.chars().filter(|c| !c.is_control() && !matches!(c, '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}' | '\u{FEFF}')).take(40).collect();
    let t = t.trim().to_string();
    if t.is_empty() { "AI".into() } else { t }
}

pub fn enabled(state: &AppState) -> Result<bool, CmdError> {
    state.with_store(|s| Ok(s.setting(SETTING_ACTIVATE)?.as_deref() != Some("0")))
}

pub fn set_enabled(state: &AppState, on: bool) -> Result<(), CmdError> {
    state.with_store(|s| Ok(s.set_setting(SETTING_ACTIVATE, if on { "1" } else { "0" })?))
}

fn used_last_hour(state: &AppState) -> Result<i64, CmdError> {
    state.with_store(|s| {
        let n: i64 = s.conn().query_row("SELECT COALESCE(SUM(requested), 0) FROM u.ai_log WHERE ts > ?1", [now() - 3600], |r| r.get(0)).map_err(fontatlas_store::StoreError::from)?;
        Ok(n)
    })
}

fn prune(state: &AppState) {
    let _ = state.with_store(|s| {
        s.conn().execute("DELETE FROM u.ai_log WHERE ts < ?1", [now() - RETENTION_SECS]).map_err(fontatlas_store::StoreError::from)?;
        Ok(())
    });
}

/// Phạm vi đang đăng ký của từng hash (để bật lại đúng khi hoàn tác một lệnh tắt).
fn scopes_by_hash(state: &AppState) -> Result<HashMap<String, String>, CmdError> {
    state.with_store(|s| {
        Ok(s.activation_rows()?
            .into_iter()
            .filter(|a| a.state == fontatlas_store::DesiredState::Active)
            .map(|a| (blake3::Hash::from_bytes(a.hash).to_hex().to_string(), a.scope.as_str().to_string()))
            .collect())
    })
}

fn code_of(o: &FileOutcomeDto) -> Option<(&'static str, bool)> {
    // (mã, là lỗi?) — None = đã làm xong
    Some(match o {
        FileOutcomeDto::Activated | FileOutcomeDto::Deactivated => return None,
        FileOutcomeDto::AlreadyActive => ("already_active", false),
        FileOutcomeDto::AlreadyInactive => ("already_inactive", false),
        FileOutcomeDto::AlreadyAvailable { .. } => ("already_available", false),
        FileOutcomeDto::Ready => ("not_changed", false),
        FileOutcomeDto::Busy => ("busy", false),
        FileOutcomeDto::NeedsConfirmation { .. } => ("needs_confirmation", false),
        FileOutcomeDto::HeldByCollections { .. } | FileOutcomeDto::KeptActive { .. } => ("held_by_font_list", false),
        FileOutcomeDto::MissingFile => ("file_missing", false),
        FileOutcomeDto::NotDownloaded => ("cloud_not_downloaded", false),
        FileOutcomeDto::Failed { .. } => ("failed", true),
    })
}

fn all_refused(req: &AiRequest, code: &str) -> Vec<AiItem> {
    req.faces.iter().map(|f| AiItem { face: f.clone(), code: code.to_string() }).collect()
}

fn write_log(state: &AppState, req: &AiRequest, done: usize, skipped: usize, failed: usize, codes: &[&str], undo: &[UndoFace]) -> Result<i64, CmdError> {
    let undo = serde_json::to_string(undo).unwrap_or_else(|_| "[]".into());
    let codes = codes.join(",");
    state.with_store(|s| {
        s.conn()
            .execute(
                "INSERT INTO u.ai_log (ts, app, action, requested, done, skipped, failed, undo, codes) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                rusqlite::params![now(), req.app, req.action.as_str(), req.faces.len() as i64, done as i64, skipped as i64, failed as i64, undo, codes],
            )
            .map_err(fontatlas_store::StoreError::from)?;
        Ok(s.conn().last_insert_rowid())
    })
}

/// Thực hiện một lệnh bật/tắt từ AI. Mọi lỗi thuộc tham số trả `Err` (mã); việc từng face không làm được nằm trong kết quả.
pub fn handle(state: &Arc<AppState>, mut req: AiRequest) -> Result<AiOutcome, CmdError> {
    if !enabled(state)? {
        return Err(CmdError::new("ai_activate_disabled", "AI bật/tắt font đang tắt"));
    }
    req.app = clean_app(&req.app);
    req.faces.sort_by(|a, b| (&a.hash_hex, a.face_index).cmp(&(&b.hash_hex, b.face_index)));
    req.faces.dedup();
    if req.faces.is_empty() || req.faces.len() > MAX_PER_CALL {
        return Err(CmdError::invalid_arg("faces"));
    }
    prune(state);
    let undo_until = now() + UNDO_WINDOW_SECS;
    if used_last_hour(state)? + req.faces.len() as i64 > MAX_PER_HOUR {
        let skipped = all_refused(&req, "rate_limited");
        let log_id = write_log(state, &req, 0, skipped.len(), 0, &vec!["rate_limited"; skipped.len()], &[])?;
        return Ok(AiOutcome { log_id, action: req.action, app: req.app, done: vec![], skipped, failed: vec![], undo_until });
    }

    let before = scopes_by_hash(state)?;
    let report = match req.action {
        AiAction::Activate => super::activation::activate(state, &req.faces, Some(req.scope.unwrap_or(ScopeDto::Session)), false, &mut |_| {})?,
        AiAction::Deactivate => super::activation::deactivate_quiet(state, &req.faces, false)?,
    };

    // kết quả theo file → theo face được yêu cầu
    let mut done = Vec::new();
    let mut skipped = Vec::new();
    let mut failed = Vec::new();
    let mut undo = Vec::new();
    let mut seen: std::collections::HashSet<(String, u32)> = Default::default();
    for r in &report.results {
        let faces: Vec<FaceKeyDto> = req
            .faces
            .iter()
            .filter(|f| f.hash_hex == r.hash_hex && (r.requested_faces.is_empty() || r.requested_faces.contains(&f.face_index)))
            .cloned()
            .collect();
        for f in faces {
            if !seen.insert((f.hash_hex.clone(), f.face_index)) {
                continue;
            }
            match code_of(&r.outcome) {
                None => {
                    if req.action == AiAction::Deactivate {
                        let scope = before.get(&f.hash_hex).cloned().unwrap_or_else(|| "session".into());
                        undo.push(UndoFace { face: f.clone(), scope });
                    } else {
                        undo.push(UndoFace { face: f.clone(), scope: String::new() });
                    }
                    done.push(f);
                }
                Some((code, true)) => failed.push(AiItem { face: f, code: code.into() }),
                Some((code, false)) => skipped.push(AiItem { face: f, code: code.into() }),
            }
        }
    }
    // face không thấy trong báo cáo (không có trong thư viện) = không tìm thấy
    for f in &req.faces {
        if !seen.contains(&(f.hash_hex.clone(), f.face_index)) {
            skipped.push(AiItem { face: f.clone(), code: "file_missing".into() });
        }
    }
    let codes: Vec<&str> = skipped.iter().chain(failed.iter()).map(|i| i.code.as_str()).collect();
    let log_id = write_log(state, &req, done.len(), skipped.len(), failed.len(), &codes, &undo)?;
    Ok(AiOutcome { log_id, action: req.action, app: req.app, done, skipped, failed, undo_until })
}

/// Hoàn tác một lệnh: đảo đúng các face đã đổi (bật → tắt; tắt → bật lại đúng phạm vi cũ). Không xoá file nào.
pub fn undo(state: &Arc<AppState>, log_id: i64) -> Result<AiLogEntryDto, CmdError> {
    let (action, undo_json, undone): (String, String, Option<i64>) = state.with_store(|s| {
        s.conn()
            .query_row("SELECT action, undo, undone_at FROM u.ai_log WHERE id = ?1", [log_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .map_err(|_| CmdError::not_found("ai_log"))
    })?;
    if undone.is_some() {
        return Err(CmdError::new("already_undone", "lệnh này đã được hoàn tác"));
    }
    let faces: Vec<UndoFace> = serde_json::from_str(&undo_json).unwrap_or_default();
    if action == "activate" {
        let keys: Vec<FaceKeyDto> = faces.iter().map(|u| u.face.clone()).collect();
        if !keys.is_empty() {
            super::activation::deactivate_quiet(state, &keys, false)?;
        }
    } else {
        for scope in ["session", "persistent"] {
            let keys: Vec<FaceKeyDto> = faces.iter().filter(|u| u.scope == scope || (scope == "session" && u.scope.is_empty())).map(|u| u.face.clone()).collect();
            if !keys.is_empty() {
                let sc = if scope == "persistent" { ScopeDto::Persistent } else { ScopeDto::Session };
                super::activation::activate(state, &keys, Some(sc), false, &mut |_| {})?;
            }
        }
    }
    state.with_store(|s| {
        s.conn().execute("UPDATE u.ai_log SET undone_at = ?2 WHERE id = ?1", rusqlite::params![log_id, now()]).map_err(fontatlas_store::StoreError::from)?;
        Ok(())
    })?;
    list_log(state, 0, 1000)?.entries.into_iter().find(|e| e.id == log_id).ok_or_else(|| CmdError::not_found("ai_log"))
}

pub fn list_log(state: &AppState, offset: u32, limit: u32) -> Result<AiLogPageDto, CmdError> {
    prune(state);
    state.with_store(|s| {
        let total: i64 = s.conn().query_row("SELECT COUNT(*) FROM u.ai_log", [], |r| r.get(0)).map_err(fontatlas_store::StoreError::from)?;
        let mut st = s
            .conn()
            .prepare("SELECT id, ts, app, action, requested, done, skipped, failed, undone_at, undo, codes FROM u.ai_log ORDER BY id DESC LIMIT ?1 OFFSET ?2")
            .map_err(fontatlas_store::StoreError::from)?;
        let rows = st
            .query_map([i64::from(limit.min(1000)), i64::from(offset)], |r| {
                let action: String = r.get(3)?;
                let undone: Option<i64> = r.get(8)?;
                let undo: String = r.get(9)?;
                let codes: String = r.get(10)?;
                Ok(AiLogEntryDto {
                    id: r.get(0)?,
                    at: r.get(1)?,
                    app: r.get(2)?,
                    action: if action == "activate" { AiAction::Activate } else { AiAction::Deactivate },
                    requested: r.get::<_, i64>(4)? as u32,
                    done: r.get::<_, i64>(5)? as u32,
                    skipped: r.get::<_, i64>(6)? as u32,
                    failed: r.get::<_, i64>(7)? as u32,
                    skip_codes: codes.split(',').filter(|c| !c.is_empty()).map(String::from).collect(),
                    undone: undone.is_some(),
                    can_undo: undone.is_none() && undo != "[]",
                })
            })
            .map_err(fontatlas_store::StoreError::from)?;
        let entries = rows.collect::<rusqlite::Result<Vec<_>>>().map_err(fontatlas_store::StoreError::from)?;
        Ok(AiLogPageDto { total: total as u32, entries })
    })
}

pub fn clear_log(state: &AppState) -> Result<(), CmdError> {
    state.with_store(|s| {
        s.conn().execute("DELETE FROM u.ai_log", []).map_err(fontatlas_store::StoreError::from)?;
        Ok(())
    })
}
