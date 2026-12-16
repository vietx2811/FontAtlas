//! Dựng lại chỉ mục của các nguồn KHÔNG quét được bằng thư mục khi library.db mất/hỏng.
//! Library và thư mục theo dõi do lượt quét lo; font lẻ, bản sao đổi tên và thư mục Google cũ được lập chỉ mục lại ở đây.
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use fontatlas_store::{Source, SourceKind};

use crate::services::gf;
use crate::state::AppState;

type Record = BTreeSet<(i64, String)>;

fn record(state: &AppState) -> Option<Record> {
    state.with_store(|s| Ok(s.loose_record()?)).ok().map(|v| v.into_iter().collect())
}

fn sources(state: &AppState) -> Vec<Source> {
    state.with_user(|u| Ok(u.sources()?)).unwrap_or_default()
}

fn paths_of(state: &AppState, id: i64) -> Option<Vec<String>> {
    state.with_store(|s| Ok(s.source_paths(id)?)).ok()
}

/// Ghi lại font lẻ đang có. Mục cũ mà file không thấy (ổ chưa cắm) được giữ; file còn mà không còn chỉ mục là đã bỏ có chủ ý.
pub fn remember_loose(state: &AppState) {
    let Some(old) = record(state) else { return };
    let mut new = Record::new();
    for s in sources(state).iter().filter(|s| s.kind == SourceKind::Loose) {
        let Some(now) = paths_of(state, s.id) else { return };
        new.extend(now.into_iter().map(|p| (s.id, p)));
        new.extend(old.iter().filter(|(id, p)| *id == s.id && !Path::new(p).exists()).cloned());
    }
    if new != old {
        let rows: Vec<(i64, String)> = new.into_iter().collect();
        if let Err(e) = state.with_store(|s| Ok(s.set_loose_record(&rows)?)) {
            log::warn!("lưu đường dẫn font lẻ lỗi: {}", e.message);
        }
    }
}

/// Lúc mở app: nguồn nào không còn vị trí nào mà file vẫn trên đĩa thì lập chỉ mục lại.
pub fn restore_file_sources(state: &AppState) {
    let Some(rec) = record(state) else { return };
    for s in sources(state).iter().filter(|s| s.enabled) {
        if !paths_of(state, s.id).is_some_and(|p| p.is_empty()) {
            continue;
        }
        let files: Vec<PathBuf> = match s.kind {
            SourceKind::Loose => rec.iter().filter(|(id, _)| *id == s.id).map(|(_, p)| PathBuf::from(p)).collect(),
            SourceKind::Derived => state.with_store(|st| Ok(st.derived_paths()?)).unwrap_or_default(),
            SourceKind::GoogleFonts => s
                .path
                .as_deref()
                .map(|d| gf::installed_in(Path::new(d)).values().flat_map(|(d, p)| gf::prov_font_paths(d, p)).collect())
                .unwrap_or_default(),
            _ => continue,
        };
        let total = files.len();
        let files: Vec<PathBuf> = files.into_iter().filter(|p| p.is_file()).collect();
        if files.len() < total {
            log::warn!("dựng lại nguồn {}: bỏ qua {} đường dẫn không còn file", s.id, total - files.len());
        }
        if files.is_empty() {
            continue;
        }
        log::warn!("lập chỉ mục lại {} file của nguồn {}", files.len(), s.id);
        if let Err(e) = state.with_store(|st| Ok(st.import_files(s.id, &files)?)) {
            log::warn!("dựng lại nguồn {} lỗi: {}", s.id, e.message);
        }
    }
    remember_loose(state);
}
