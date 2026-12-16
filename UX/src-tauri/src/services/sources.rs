//! Nguồn font: danh sách, thêm (kiểm lồng nhau), xoá, quét lại.
use std::path::Path;
use std::sync::Arc;

use fontatlas_store::{Source, SourceKind, StoreError, cloud_provider_of};

use crate::dto::library::{RebuildLibraryReportDto, RemoveSourceReportDto, SourceDto};
use crate::error::CmdError;
use crate::state::AppState;

pub(crate) fn root_available(p: &str) -> bool {
    let p = Path::new(p);
    p.is_dir() && std::fs::read_dir(p).is_ok()
}

fn dto(state: &AppState, s: Source) -> Result<SourceDto, CmdError> {
    let face_count: i64 = state.with_store(|st| {
        Ok(st
            .conn()
            .query_row(
                // IN (subquery) chứ không EXISTS tương quan: EXISTS duyệt cả nguồn cho MỖI face (O(face × vị trí), 1,5k font ≈ 50 ms/lệnh)
                "SELECT count(*) FROM faces f WHERE f.file_id IN \
                 (SELECT file_id FROM file_locations WHERE source_id = ?1 AND missing = 0)",
                [s.id],
                |r| r.get(0),
            )
            .map_err(StoreError::from)?)
    })?;
    let cloud_only_count = state.with_store(|st| Ok(st.cloud_only_count(s.id)?))?;
    Ok(SourceDto {
        id: s.id,
        kind: s.kind.as_str().into(),
        available: s.path.as_deref().is_none_or(root_available),
        cloud_provider: s.path.as_deref().and_then(|p| cloud_provider_of(Path::new(p))).map(|c| c.as_str().to_string()),
        name: s.name,
        path: s.path,
        enabled: s.enabled,
        cloud_only_count,
        cloud_confirm: state.cloud_jobs.needs_confirm(s.id).map(|(count, bytes)| crate::dto::library::CloudConfirmDto { count, bytes }),
        face_count: face_count.max(0) as u32,
        last_scan: state.scans.last_scan(s.id),
        scanning: state.scans.is_scanning(s.id),
        not_in_library: (s.kind == SourceKind::Directory).then(|| state.with_store(|st| Ok(st.library_not_in_library(s.id)?)).unwrap_or(0)),
        auto_sync: (s.kind == SourceKind::Directory).then(|| crate::services::library_ops::auto_sync_on(state, s.id)),
    })
}

pub fn list_sources(state: &AppState) -> Result<Vec<SourceDto>, CmdError> {
    let sources = state.with_user(|u| Ok(u.sources()?))?;
    // nguồn hệ thống ẩn: `derived` (bản sao đổi tên) không hiện; `loose` (font lẻ) chỉ hiện khi đang có font
    let loose_in_use: bool = state.with_store(|s| {
        Ok(s.conn()
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM file_locations l WHERE l.source_id IN (SELECT source_id FROM u.sources WHERE kind='loose'))",
                [],
                |r| r.get::<_, bool>(0),
            )
            .map_err(StoreError::from)?)
    })?;
    let mut sources = sources;
    sources.sort_by_key(|s| s.kind != SourceKind::Library); // Thư viện luôn đứng đầu (sort ổn định giữ thứ tự còn lại)
    sources
        .into_iter()
        .filter(|s| match s.kind {
            // thư mục tải về của Online Sources là thư viện nội bộ, không phải Local Folder
            SourceKind::Derived | SourceKind::GoogleFonts => false,
            SourceKind::Loose => loose_in_use,
            _ => true,
        })
        .map(|s| dto(state, s))
        .collect()
}

pub fn add_source(state: &Arc<AppState>, path: &str) -> Result<SourceDto, CmdError> {
    let p = Path::new(path);
    if !p.is_dir() {
        return Err(CmdError::invalid_arg(format!("không phải thư mục: {path}")));
    }
    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.to_string());
    let id = match state.with_user(|u| Ok(u.add_source(SourceKind::Directory, &name, Some(p))?)) {
        Ok(id) => id,
        Err(mut e) if e.code == "nested_source" => {
            // tra thêm đường dẫn của nguồn đang chiếm chỗ
            let existing = e.detail.as_ref().and_then(|d| d["existingId"].as_i64());
            if let Some(eid) = existing
                && let Ok(src) = state.with_user(|u| Ok(u.source(eid)?))
            {
                e.detail = Some(serde_json::json!({ "existingId": eid, "existingPath": src.path }));
            }
            return Err(e);
        }
        Err(e) => return Err(e),
    };
    state.scans.enqueue(state, &[id]);
    state.cloud_watch.sync_in_background(state);
    let src = state.with_user(|u| Ok(u.source(id)?))?;
    dto(state, src)
}

/// Số liệu thật cho câu xác nhận gỡ nguồn (chỉ đọc).
pub fn remove_source_preview(state: &Arc<AppState>, id: i64) -> Result<RemoveSourceReportDto, CmdError> {
    state.with_user(|u| u.source(id).map(|_| ()).map_err(CmdError::from))?;
    state.with_store(|s| Ok(s.source_removal_report(id)?.into()))
}

pub fn remove_source(state: &Arc<AppState>, id: i64) -> Result<RemoveSourceReportDto, CmdError> {
    // Thư viện luôn có đúng một; chỉ đổi chỗ (gf/library), không gỡ qua lệnh này
    if state.with_user(|u| Ok(u.source(id)?.kind == SourceKind::Library))? {
        return Err(CmdError::invalid_arg("không gỡ được Thư viện"));
    }
    remove_source_unchecked(state, id)
}

/// Gỡ nguồn không kiểm loại (nội bộ: chuyển Thư viện sang chỗ khác gỡ bản ghi nguồn cũ).
pub(crate) fn remove_source_unchecked(state: &Arc<AppState>, id: i64) -> Result<RemoveSourceReportDto, CmdError> {
    // nguồn đang quét/chờ quét phải dừng trước, kẻo quét ghi vị trí mồ côi sau khi xoá
    if !state.scans.forget(state, id) {
        return Err(CmdError::busy("nguồn đang quét, chưa dừng kịp"));
    }
    let report: RemoveSourceReportDto = state.with_store(|s| Ok(s.remove_source(id)?.into()))?;
    state.cloud_watch.sync_in_background(state);
    // ảnh preview theo thế hệ: font vừa bị gỡ không được phục vụ từ URL cũ
    let _ = crate::services::preview::bump_generation(state);
    crate::services::activation::reconcile_now(state, false);
    crate::index_bundle::request_rebuild(state, crate::index_bundle::RebuildWhy::ScanIdle);
    Ok(report)
}

/// "Dựng lại thư viện": dừng mọi lần quét, xoá dữ liệu library.db (user.db và nguồn giữ nguyên), rồi quét lại mọi nguồn
/// thư mục. Font trả về dần; phân tích/embedding tính lại ở nền. `busy` nếu có lần quét chưa dừng kịp.
pub fn rebuild_library(state: &Arc<AppState>) -> Result<RebuildLibraryReportDto, CmdError> {
    let ids: Vec<i64> = state.with_user(|u| Ok(u.sources()?.into_iter().map(|s| s.id).collect()))?;
    for id in &ids {
        if !state.scans.forget(state, *id) {
            return Err(CmdError::busy("nguồn đang quét, chưa dừng kịp"));
        }
    }
    let r = state.with_store(|s| Ok(s.rebuild_library()?))?;
    let _ = crate::services::preview::bump_generation(state);
    let mut dirs = crate::services::scan::directory_source_ids(state)?;
    dirs.extend(crate::services::scan::unindexed_library_ids(state));
    state.scans.enqueue(state, &dirs);
    crate::services::activation::reconcile_now(state, false);
    crate::index_bundle::request_rebuild(state, crate::index_bundle::RebuildWhy::ScanIdle);
    Ok(RebuildLibraryReportDto {
        files_removed: r.files,
        faces_removed: r.faces,
        locations_removed: r.locations,
        sources_queued: dirs.len() as u32,
    })
}

/// `None` = mọi thư mục theo dõi, và Thư viện nếu còn file chưa lập chỉ mục.
pub fn rescan_sources(state: &Arc<AppState>, ids: Option<Vec<i64>>) -> Result<(), CmdError> {
    let ids = match ids {
        Some(v) => v,
        None => {
            let mut v = crate::services::scan::directory_source_ids(state)?;
            v.extend(crate::services::scan::unindexed_library_ids(state));
            v
        }
    };
    state.scans.enqueue(state, &ids);
    Ok(())
}
