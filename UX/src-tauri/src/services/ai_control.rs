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
/// Hai công tắc riêng, mặc định TẮT: chỉ người dùng đổi trong app (không có tool nào đổi được).
pub const SETTING_PATHS: &str = "ai_mcp_paths";
pub const SETTING_FILES: &str = "ai_mcp_files";
/// Ảnh mẫu chữ cho AI (`render_specimen`): thiếu = BẬT; "0" = tắt.
pub const SETTING_PREVIEWS: &str = "ai_mcp_previews";
/// Trần file font AI nhận: 5 MB/file, 20 file/phút.
pub const MAX_FILE_BYTES: u64 = 5 * 1024 * 1024;
pub const MAX_FILES_PER_MIN: i64 = 20;
pub const MAX_PATHS_PER_MIN: i64 = 200;
pub const MAX_SPECIMENS_PER_MIN: i64 = 60;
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

/// Mọi lệnh từ AI đi qua một cổng: kiểm hạn mức → làm → ghi nhật ký là MỘT bước, nên các kết nối song song không cộng dồn vượt trần.
static GATE: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn gate() -> std::sync::MutexGuard<'static, ()> {
    GATE.lock().unwrap_or_else(|e| e.into_inner())
}

/// Số face đã thật sự được xét trong 1 giờ qua. Lệnh bị từ chối vì hạn mức (`rate_limited`) không tính: AI thử lại không tự khoá mình.
fn used_last_hour(state: &AppState) -> Result<i64, CmdError> {
    state.with_store(|s| {
        let n: i64 = s
            .conn()
            .query_row("SELECT COALESCE(SUM(done + skipped + failed), 0) FROM u.ai_log WHERE ts > ?1 AND codes NOT LIKE 'rate_limited%'", [now() - 3600], |r| r.get(0))
            .map_err(fontatlas_store::StoreError::from)?;
        Ok(n)
    })
}

fn prune(state: &AppState) {
    let _ = state.with_store(|s| {
        s.conn().execute("DELETE FROM u.ai_log WHERE ts < ?1", [now() - RETENTION_SECS]).map_err(fontatlas_store::StoreError::from)?;
        s.conn().execute("DELETE FROM u.ai_share_log WHERE ts < ?1", [now() - RETENTION_SECS]).map_err(fontatlas_store::StoreError::from)?;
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

/// (mã, là lỗi?) — `None` = đã làm xong.
fn code_of(o: &FileOutcomeDto) -> Option<(&'static str, bool)> {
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
        // font do Adobe quản: bỏ qua có mã (không phải lỗi), theo spec §2.6
        FileOutcomeDto::Failed { code, .. } if code == "managed_by_adobe" => ("managed_by_adobe", false),
        FileOutcomeDto::Failed { .. } => ("failed", true),
    })
}

fn all_refused(req: &AiRequest, code: &str) -> Vec<AiItem> {
    req.faces.iter().map(|f| AiItem { face: f.clone(), code: code.to_string() }).collect()
}

fn open_only(state: &AppState) -> Result<bool, CmdError> {
    state.with_store(|s| Ok(s.setting("ai_mcp_open_only")?.as_deref() == Some("1")))
}

/// Công tắc "chỉ giấy phép mở" kiểm lại ở phía app (không tin riêng tiến trình MCP): face ngoài tập mở = không có.
fn license_open(state: &AppState, f: &FaceKeyDto) -> bool {
    let Ok(h) = blake3::Hash::from_hex(&f.hash_hex) else { return false };
    state
        .with_store(|s| {
            let class: Option<String> = s
                .conn()
                .query_row(
                    "SELECT f.license_class FROM faces f JOIN files fi ON fi.file_id = f.file_id WHERE fi.hash = ?1 AND f.face_index = ?2",
                    rusqlite::params![h.as_bytes().to_vec(), f.face_index],
                    |r| r.get(0),
                )
                .ok()
                .flatten();
            Ok(matches!(class.as_deref(), Some("ofl" | "apache")))
        })
        .unwrap_or(false)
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

/// Lệnh bị từ chối vì hạn mức: gộp vào dòng từ chối ngay trước (cùng app, cùng loại, < 5 phút, không có dòng thật xen giữa) để AI thử lại liên tục không làm đầy nhật ký.
fn log_rejected(state: &AppState, req: &AiRequest) -> Result<i64, CmdError> {
    let n = req.faces.len() as i64;
    let merged = state.with_store(|s| {
        let last: Option<(i64, String, String, i64)> = s
            .conn()
            .query_row("SELECT id, app, action, ts FROM u.ai_log ORDER BY id DESC LIMIT 1", [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .ok();
        let Some((id, app, action, ts)) = last else { return Ok(None) };
        let same = app == req.app && action == req.action.as_str() && ts > now() - 300;
        let rejected: bool = s.conn().query_row("SELECT codes LIKE 'rate_limited%' FROM u.ai_log WHERE id = ?1", [id], |r| r.get(0)).unwrap_or(false);
        if !(same && rejected) {
            return Ok(None);
        }
        s.conn()
            .execute("UPDATE u.ai_log SET ts = ?2, requested = requested + ?3, skipped = skipped + ?3 WHERE id = ?1", rusqlite::params![id, now(), n])
            .map_err(fontatlas_store::StoreError::from)?;
        Ok(Some(id))
    })?;
    match merged {
        Some(id) => Ok(id),
        None => write_log(state, req, 0, req.faces.len(), 0, &["rate_limited"], &[]),
    }
}

/// Thực hiện một lệnh bật/tắt từ AI. Mọi lỗi thuộc tham số trả `Err` (mã); việc từng face không làm được nằm trong kết quả.
pub fn handle(state: &Arc<AppState>, mut req: AiRequest) -> Result<AiOutcome, CmdError> {
    if !enabled(state)? {
        return Err(CmdError::new("ai_activate_disabled", "AI bật/tắt font đang tắt"));
    }
    req.app = clean_app(&req.app);
    for f in &mut req.faces {
        f.hash_hex.make_ascii_lowercase();
    }
    req.faces.sort_by(|a, b| (&a.hash_hex, a.face_index).cmp(&(&b.hash_hex, b.face_index)));
    req.faces.dedup();
    if req.faces.is_empty() || req.faces.len() > MAX_PER_CALL {
        return Err(CmdError::invalid_arg("faces"));
    }
    let _gate = gate();
    prune(state);
    let undo_until = now() + UNDO_WINDOW_SECS;

    // công tắc giấy phép mở: kiểm lại ở đây; face ngoài tập mở không bao giờ tới engine
    let mut skipped: Vec<AiItem> = Vec::new();
    if open_only(state)? {
        let (ok, hidden): (Vec<_>, Vec<_>) = req.faces.drain(..).partition(|f| license_open(state, f));
        skipped.extend(hidden.into_iter().map(|face| AiItem { face, code: "not_available".into() }));
        req.faces = ok;
    }
    if req.faces.is_empty() {
        let log_id = write_log(state, &req, 0, skipped.len(), 0, &vec!["not_available"; skipped.len()], &[])?;
        return Ok(AiOutcome { log_id, action: req.action, app: req.app, done: vec![], skipped, failed: vec![], undo_until });
    }

    if used_last_hour(state)? + req.faces.len() as i64 > MAX_PER_HOUR {
        skipped.extend(all_refused(&req, "rate_limited"));
        let log_id = log_rejected(state, &req)?;
        return Ok(AiOutcome { log_id, action: req.action, app: req.app, done: vec![], skipped, failed: vec![], undo_until });
    }

    let before = scopes_by_hash(state)?;
    let report = match req.action {
        AiAction::Activate => super::activation::activate(state, &req.faces, Some(req.scope.unwrap_or(ScopeDto::Session)), false, &mut |_| {})?,
        AiAction::Deactivate => super::activation::deactivate_quiet(state, &req.faces, false)?,
    };

    // kết quả theo file → theo face được yêu cầu
    let mut done = Vec::new();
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
                    let scope = if req.action == AiAction::Deactivate { before.get(&f.hash_hex).cloned().unwrap_or_else(|| "session".into()) } else { String::new() };
                    undo.push(UndoFace { face: f.clone(), scope });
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

fn hashes_where(report: &crate::dto::activation::ActivationReportDto, ok: impl Fn(&FileOutcomeDto) -> bool) -> std::collections::HashSet<String> {
    report.results.iter().filter(|r| !ok(&r.outcome)).map(|r| r.hash_hex.clone()).collect()
}

/// Hoàn tác một lệnh: chỉ đảo face còn đúng trạng thái AI đã đặt (font người dùng tự đổi sau đó thì để nguyên), báo đủ kết quả, và chỉ
/// đánh dấu "đã hoàn tác" khi đảo hết. Không xoá file nào. Chiếm lệnh bằng UPDATE nguyên tử nên hai lần hoàn tác song song không chạy đôi.
pub fn undo(state: &Arc<AppState>, log_id: i64) -> Result<AiLogEntryDto, CmdError> {
    let _gate = gate();
    let claimed = state.with_store(|s| {
        Ok(s.conn()
            .execute("UPDATE u.ai_log SET undone_at = ?2 WHERE id = ?1 AND undone_at IS NULL", rusqlite::params![log_id, now()])
            .map_err(fontatlas_store::StoreError::from)?)
    })?;
    if claimed == 0 {
        return Err(if get_entry(state, log_id).is_ok() { CmdError::new("already_undone", "lệnh này đã được hoàn tác") } else { CmdError::not_found("ai_log") });
    }
    let release = |remaining: &[UndoFace]| {
        let json = serde_json::to_string(remaining).unwrap_or_else(|_| "[]".into());
        let _ = state.with_store(|s| {
            s.conn().execute("UPDATE u.ai_log SET undone_at = NULL, undo = ?2 WHERE id = ?1", rusqlite::params![log_id, json]).map_err(fontatlas_store::StoreError::from)?;
            Ok(())
        });
    };
    let (action, undo_json): (String, String) = state.with_store(|s| {
        s.conn().query_row("SELECT action, undo FROM u.ai_log WHERE id = ?1", [log_id], |r| Ok((r.get(0)?, r.get(1)?))).map_err(|_| CmdError::not_found("ai_log"))
    })?;
    let faces: Vec<UndoFace> = serde_json::from_str(&undo_json).unwrap_or_default();
    let active = scopes_by_hash(state)?;
    let mut remaining: Vec<UndoFace> = Vec::new();
    let result = (|| -> Result<(), CmdError> {
        if action == "activate" {
            // chỉ tắt những face vẫn đang bật
            let todo: Vec<&UndoFace> = faces.iter().filter(|u| active.contains_key(&u.face.hash_hex)).collect();
            if !todo.is_empty() {
                let keys: Vec<FaceKeyDto> = todo.iter().map(|u| u.face.clone()).collect();
                let report = super::activation::deactivate_quiet(state, &keys, false)?;
                let bad = hashes_where(&report, |o| matches!(o, FileOutcomeDto::Deactivated | FileOutcomeDto::AlreadyInactive));
                remaining.extend(todo.into_iter().filter(|u| bad.contains(&u.face.hash_hex)).cloned());
            }
        } else {
            // chỉ bật lại những face hiện đang tắt (người dùng đã tự bật thì thôi)
            for scope in ["session", "persistent"] {
                let todo: Vec<&UndoFace> = faces.iter().filter(|u| !active.contains_key(&u.face.hash_hex) && (u.scope == scope || (scope == "session" && u.scope.is_empty()))).collect();
                if todo.is_empty() {
                    continue;
                }
                let keys: Vec<FaceKeyDto> = todo.iter().map(|u| u.face.clone()).collect();
                let sc = if scope == "persistent" { ScopeDto::Persistent } else { ScopeDto::Session };
                let report = super::activation::activate(state, &keys, Some(sc), false, &mut |_| {})?;
                let bad = hashes_where(&report, |o| matches!(o, FileOutcomeDto::Activated | FileOutcomeDto::AlreadyActive | FileOutcomeDto::AlreadyAvailable { .. }));
                remaining.extend(todo.into_iter().filter(|u| bad.contains(&u.face.hash_hex)).cloned());
            }
        }
        Ok(())
    })();
    if let Err(e) = result {
        release(&faces);
        return Err(e);
    }
    if !remaining.is_empty() {
        release(&remaining);
        return Err(CmdError::new("undo_partial", "một số font chưa hoàn tác được"));
    }
    get_entry(state, log_id)
}

fn row_to_entry(r: &rusqlite::Row<'_>) -> rusqlite::Result<AiLogEntryDto> {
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
}

const LOG_COLS: &str = "id, ts, app, action, requested, done, skipped, failed, undone_at, undo, codes";

fn get_entry(state: &AppState, id: i64) -> Result<AiLogEntryDto, CmdError> {
    state.with_store(|s| s.conn().query_row(&format!("SELECT {LOG_COLS} FROM u.ai_log WHERE id = ?1"), [id], row_to_entry).map_err(|_| CmdError::not_found("ai_log")))
}

pub fn list_log(state: &AppState, offset: u32, limit: u32) -> Result<AiLogPageDto, CmdError> {
    prune(state);
    state.with_store(|s| {
        let total: i64 = s.conn().query_row("SELECT COUNT(*) FROM u.ai_log", [], |r| r.get(0)).map_err(fontatlas_store::StoreError::from)?;
        let mut st = s
            .conn()
            .prepare(&format!("SELECT {LOG_COLS} FROM u.ai_log ORDER BY id DESC LIMIT ?1 OFFSET ?2"))
            .map_err(fontatlas_store::StoreError::from)?;
        let rows = st.query_map([i64::from(limit.min(1000)), i64::from(offset)], row_to_entry).map_err(fontatlas_store::StoreError::from)?;
        let entries = rows.collect::<rusqlite::Result<Vec<_>>>().map_err(fontatlas_store::StoreError::from)?;
        Ok(AiLogPageDto { total: total as u32, entries })
    })
}

/// Xoá nhật ký, nhưng giữ các dòng thật trong 1 giờ qua: chúng là bộ đếm hạn mức (xoá để "mở khoá" hạn mức là lỗ hổng).
pub fn clear_log(state: &AppState) -> Result<(), CmdError> {
    let _gate = gate();
    state.with_store(|s| {
        s.conn()
            .execute("DELETE FROM u.ai_log WHERE ts <= ?1 OR codes LIKE 'rate_limited%'", [now() - 3600])
            .map_err(fontatlas_store::StoreError::from)?;
        s.conn().execute("DELETE FROM u.ai_share_log WHERE ts <= ?1", [now() - 3600]).map_err(fontatlas_store::StoreError::from)?;
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adobe_managed_is_a_skip_not_a_failure() {
        let o = FileOutcomeDto::Failed { code: "managed_by_adobe".into(), message: String::new() };
        assert_eq!(code_of(&o), Some(("managed_by_adobe", false)));
        let o = FileOutcomeDto::Failed { code: "io".into(), message: String::new() };
        assert_eq!(code_of(&o), Some(("failed", true)));
    }
}

// ---- gửi đường dẫn / file font cho AI (MCP v2 §0.1-0.2, §2.9) ----

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ShareKind {
    Path,
    File,
    Specimen,
}

impl ShareKind {
    fn as_str(self) -> &'static str {
        match self {
            ShareKind::Path => "path",
            ShareKind::File => "file",
            ShareKind::Specimen => "specimen",
        }
    }
    fn setting(self) -> &'static str {
        match self {
            ShareKind::Path => SETTING_PATHS,
            ShareKind::File => SETTING_FILES,
            ShareKind::Specimen => SETTING_PREVIEWS,
        }
    }
    fn disabled_code(self) -> &'static str {
        match self {
            ShareKind::Path => "font_path_disabled",
            ShareKind::File => "font_file_disabled",
            ShareKind::Specimen => "font_preview_disabled",
        }
    }
}

/// Đường dẫn do Adobe Creative Cloud / Adobe Fonts quản: không bao giờ gửi file hay đường dẫn (điều khoản Adobe).
pub fn is_adobe_managed(path: &str) -> bool {
    fn hit(p: &str) -> bool {
        let p = p.to_lowercase();
        p.contains("/adobe/coresync") || p.contains("/adobe/user data/coresync") || p.contains("/typekit/") || p.contains("/adobe fonts/") || p.contains("/livetype/")
    }
    // cả đường thô lẫn đường đã canonical hoá (symlink không lách được); chỉ stat
    hit(path) || std::fs::canonicalize(path).ok().and_then(|c| c.to_str().map(hit)).unwrap_or(false)
}

pub fn share_enabled(state: &AppState, kind: ShareKind) -> Result<bool, CmdError> {
    state.with_store(|s| {
        let v = s.setting(kind.setting())?;
        // ảnh mẫu mặc định BẬT; đường dẫn và file mặc định TẮT
        Ok(if kind == ShareKind::Specimen { v.as_deref() != Some("0") } else { v.as_deref() == Some("1") })
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShareRequest {
    pub kind: ShareKind,
    pub app: String,
    pub bytes: u64,
    pub license_class: Option<String>,
}

/// Phía app: công tắc là quyền quyết định cuối cùng (kiểm lại dù tiến trình MCP đã kiểm), hạn tốc độ file, rồi GHI nhật ký.
/// MCP chỉ đọc/gửi nội dung SAU khi lệnh này trả Ok: không ghi được nhật ký = không gửi.
pub fn share_record(state: &Arc<AppState>, mut req: ShareRequest) -> Result<(), CmdError> {
    if !share_enabled(state, req.kind)? {
        return Err(CmdError::new(req.kind.disabled_code(), "công tắc gửi cho AI đang tắt"));
    }
    req.app = clean_app(&req.app);
    if req.kind == ShareKind::File && req.bytes > MAX_FILE_BYTES {
        return Err(CmdError::new("file_too_large", "file quá lớn"));
    }
    let _gate = gate();
    prune(state);
    state.with_store(|s| {
        let (cap, code, msg) = match req.kind {
            ShareKind::File => (MAX_FILES_PER_MIN, "rate_limited", "quá nhiều file trong một phút"),
            ShareKind::Path => (MAX_PATHS_PER_MIN, "rate_limited", "quá nhiều đường dẫn trong một phút"),
            ShareKind::Specimen => (MAX_SPECIMENS_PER_MIN, "rate_limited", "quá nhiều ảnh mẫu trong một phút"),
        };
        let n: i64 = s
            .conn()
            .query_row("SELECT COUNT(*) FROM u.ai_share_log WHERE kind = ?1 AND ts > ?2", rusqlite::params![req.kind.as_str(), now() - 60], |r| r.get(0))
            .map_err(fontatlas_store::StoreError::from)?;
        if n >= cap {
            return Err(CmdError::new(code, msg));
        }
        s.conn()
            .execute(
                "INSERT INTO u.ai_share_log (ts, app, kind, bytes, license_class) VALUES (?1, ?2, ?3, ?4, ?5)",
                rusqlite::params![now(), req.app, req.kind.as_str(), req.bytes.min(MAX_FILE_BYTES) as i64, req.license_class.as_deref().filter(|c| !c.is_empty()).unwrap_or("unknown")],
            )
            .map_err(fontatlas_store::StoreError::from)?;
        Ok(())
    })
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AiShareEntryDto {
    #[ts(type = "number")]
    pub at: i64,
    pub app: String,
    /// `path` | `file` | `specimen`
    pub kind: String,
    #[ts(type = "number")]
    pub bytes: i64,
    pub license_class: Option<String>,
}

pub fn list_share_log(state: &AppState, limit: u32) -> Result<Vec<AiShareEntryDto>, CmdError> {
    prune(state);
    state.with_store(|s| {
        let mut st = s
            .conn()
            .prepare("SELECT ts, app, kind, bytes, license_class FROM u.ai_share_log ORDER BY id DESC LIMIT ?1")
            .map_err(fontatlas_store::StoreError::from)?;
        let rows = st
            .query_map([i64::from(limit.min(1000))], |r| Ok(AiShareEntryDto { at: r.get(0)?, app: r.get(1)?, kind: r.get(2)?, bytes: r.get(3)?, license_class: r.get(4)? }))
            .map_err(fontatlas_store::StoreError::from)?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>().map_err(fontatlas_store::StoreError::from)?)
    })
}
