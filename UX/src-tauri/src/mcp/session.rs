//! Phiên đọc: `AppState` KHÔNG boot (không migrate, quét, bật font, broker, font request), hai DB mở chỉ đọc và đòi đúng
//! phiên bản; mở lại kết nối ở mỗi lần gọi (app có thể đã cập nhật hoặc dựng lại file), Index dựng khi cần và bỏ khi file đổi.

use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

use fontatlas_store::{LIBRARY_FILE, Store, USER_FILE};

use crate::index_bundle::{IndexBundle, current_model_version};
use crate::services::activation::NoActivation;
use crate::state::{AppDirs, AppState};

use super::tools::ToolError;

/// Khoá trong `user.db` (bảng settings). Thiếu = bật đọc; "0" = mọi tool trả lỗi.
pub const SETTING_READ: &str = "ai_mcp_read";
/// Case, Collection, Tag, tên nguồn: thiếu = TẮT (plan Q1); "1" = bật.
pub const SETTING_CASES: &str = "ai_mcp_cases";
/// "1" = chỉ font giấy phép mở (mọi tool, cả tổng số); thiếu = tắt.
pub const SETTING_OPEN_ONLY: &str = "ai_mcp_open_only";

type Stamp = [Option<(u64, SystemTime)>; 4];

fn stamp(dir: &Path) -> Stamp {
    [LIBRARY_FILE.to_string(), format!("{LIBRARY_FILE}-wal"), USER_FILE.to_string(), format!("{USER_FILE}-wal")]
        .map(|f| std::fs::metadata(dir.join(f)).ok().and_then(|m| Some((m.len(), m.modified().ok()?))))
}

pub struct Session {
    dirs: AppDirs,
    state: Option<Arc<AppState>>,
    /// Dấu của các file lúc Index hiện tại được dựng.
    built_at: Option<Stamp>,
}

pub struct Ready {
    pub state: Arc<AppState>,
    /// Case/Collection/Tag được chia sẻ.
    pub share_cases: bool,
    pub open_only: bool,
    /// Hai công tắc gửi đường dẫn / file font (mặc định tắt).
    pub share_paths: bool,
    pub share_files: bool,
    /// Ảnh mẫu chữ (mặc định bật).
    pub share_previews: bool,
}

impl Session {
    pub fn new(dirs: AppDirs) -> Session {
        Session { dirs, state: None, built_at: None }
    }

    /// Gọi trước mỗi tool: mở kết nối mới (kiểm phiên bản), kiểm công tắc, dựng lại Index nếu dữ liệu đã đổi.
    pub fn ready(&mut self) -> Result<Ready, ToolError> {
        let dir = self.dirs.data.clone();
        let now = stamp(&dir);
        let store = Store::open_reader_strict(&dir)?;
        // công tắc đọc lại ở MỖI lần gọi
        if store.setting(SETTING_READ)?.as_deref() == Some("0") {
            return Err(ToolError::new("ai_read_disabled"));
        }
        let share_cases = store.setting(SETTING_CASES)?.as_deref() == Some("1");
        let open_only = store.setting(SETTING_OPEN_ONLY)?.as_deref() == Some("1");
        let share_paths = store.setting(crate::services::ai_control::SETTING_PATHS)?.as_deref() == Some("1");
        let share_files = store.setting(crate::services::ai_control::SETTING_FILES)?.as_deref() == Some("1");
        let share_previews = store.setting(crate::services::ai_control::SETTING_PREVIEWS)?.as_deref() != Some("0");
        let user = Store::open_reader_strict(&dir)?;
        let state = match &self.state {
            Some(state) => {
                // thay kết nối trong chỗ
                *state.store()?.lock().map_err(|_| ToolError::new("internal"))? = store;
                *state.user()?.lock().map_err(|_| ToolError::new("internal"))? = user;
                Arc::clone(state)
            }
            None => {
                let state = AppState::new(self.dirs.clone(), Box::new(NoActivation));
                let _ = state.store.set(Mutex::new(store));
                let _ = state.user.set(Mutex::new(user));
                self.state = Some(Arc::clone(&state));
                state
            }
        };
        if self.built_at != Some(now) {
            let reader = Store::open_reader_strict(&dir)?;
            let bundle = IndexBundle::build(&reader, Some(&current_model_version())).map_err(|e| {
                eprintln!("fontatlas mcp: index: {}", e.code);
                ToolError::new("index_unavailable")
            })?;
            if let Ok(mut slot) = state.index.write() {
                *slot = Some(Arc::new(bundle));
            }
            crate::services::duplicates::invalidate_cache();
            self.built_at = Some(now);
        }
        Ok(Ready { state, share_cases, open_only, share_paths, share_files, share_previews })
    }
}
