//! Library M4: nhận Organized Library (B7) làm Library — chỉ khi người dùng bấm, có xem trước và hoàn tác.
//! Thư mục `<gốc>/Library` của B7 (đã là một nguồn thư mục) trở thành nguồn Library tại chỗ (không chép, không quét lại), rồi MỘT lần
//! sắp xếp lại bỏ tầng class: `<Class>/<Họ>/<file>` → `<Họ>/<file>`. Mỗi file đổi chỗ được ghi nhật ký như "Sắp xếp lại" nên hoàn tác
//! bằng `organized_resort_undo(batchId)`; font đang bật được chuyển sang đường mới.
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use fontatlas_store::SourceKind;
use serde::Serialize;
use ts_rs::TS;

use crate::error::CmdError;
use crate::services::organized::{self, free_dest, safe_component};
use crate::services::{library_home, sources};
use crate::state::AppState;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AdoptPreviewDto {
    /// Có Organized Library để nhận và Library hiện còn trống.
    pub available: bool,
    /// Lý do không nhận được (`not_configured` | `library_not_empty` | `busy`), nếu có.
    pub problem: Option<String>,
    pub library_dir: Option<String>,
    pub files: u32,
    /// Số file sẽ đổi thư mục (bỏ tầng class).
    pub moves: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct AdoptResultDto {
    #[ts(type = "number")]
    pub batch_id: i64,
    pub moved: u32,
    pub failed: u32,
}

struct Mv {
    hash: [u8; 32],
    from: PathBuf,
    to: PathBuf,
    class_key: String,
    family: String,
}

fn moves(state: &AppState, lib: &Path) -> Result<Vec<Mv>, CmdError> {
    let files = state.with_store(|s| Ok(s.organized_files()?))?;
    let taken: HashSet<String> = files.iter().map(|f| f.dest_path.clone()).collect();
    let mut planned: HashSet<PathBuf> = HashSet::new();
    let mut out = Vec::new();
    for f in &files {
        let cur = PathBuf::from(&f.dest_path);
        let Ok(rel) = cur.strip_prefix(lib) else { continue };
        let parts: Vec<_> = rel.components().collect();
        // chỉ file đúng dạng <Class>/<Họ>/<file>
        if parts.len() != 3 || !cur.exists() {
            continue;
        }
        let family = parts[1].as_os_str().to_string_lossy().into_owned();
        let class_key = match parts[0].as_os_str().to_string_lossy().to_lowercase().as_str() {
            "unclassified" => "uncertain".to_string(),
            k => k.to_string(),
        };
        let dir = lib.join(safe_component(&family, "Unnamed"));
        let name = cur.file_name().and_then(|n| n.to_str()).unwrap_or("font").to_string();
        let to = free_dest(&dir, &name, &f.hash, &|d: &Path| d.exists() || taken.contains(&*d.to_string_lossy()) || planned.contains(d));
        planned.insert(to.clone());
        out.push(Mv { hash: f.hash, from: cur, to, class_key, family });
    }
    Ok(out)
}

fn check(state: &AppState) -> Result<PathBuf, &'static str> {
    let root = state.with_user(|u| Ok(u.setting(organized::SETTING_ROOT)?)).ok().flatten().filter(|s| !s.is_empty()).ok_or("not_configured")?;
    let lib = Path::new(&root).join(organized::LIBRARY_DIR);
    if !lib.is_dir() {
        return Err("not_configured");
    }
    // Library hiện tại phải trống (chưa có font nào đăng ký, hàng đợi rỗng) — trừ khi đã chính là thư mục này
    if !library_home::same_place(&library_home::root(state), &lib) {
        let n = state.with_store(|s| Ok(s.library_source()?.map(|l| s.source_location_count(l.id)).transpose()?.unwrap_or(0))).unwrap_or(1);
        let q = state.with_store(|s| Ok(s.library_queue_stats()?)).map(|q| q.pending + q.copying).unwrap_or(1);
        if n > 0 || q > 0 {
            return Err("library_not_empty");
        }
    }
    Ok(lib)
}

pub fn preview(state: &AppState) -> Result<AdoptPreviewDto, CmdError> {
    match check(state) {
        Err(p) => Ok(AdoptPreviewDto { available: false, problem: Some(p.into()), library_dir: None, files: 0, moves: 0 }),
        Ok(lib) => {
            let files = state.with_store(|s| Ok(s.organized_files()?.len() as u32))?;
            let m = moves(state, &lib)?.len() as u32;
            let busy = state.gf.busy();
            Ok(AdoptPreviewDto { available: !busy, problem: busy.then(|| "busy".into()), library_dir: Some(lib.to_string_lossy().into_owned()), files, moves: m })
        }
    }
}

pub fn apply(state: &Arc<AppState>) -> Result<AdoptResultDto, CmdError> {
    let lib = check(state).map_err(|p| CmdError::new(p, p))?;
    if !state.gf.claim_folder("adopt") {
        return Err(CmdError::busy("đang tải hoặc đổi thư mục"));
    }
    state.library_copy.moving.store(true, std::sync::atomic::Ordering::SeqCst);
    let r = (|| -> Result<AdoptResultDto, CmdError> {
        // 1) thư mục của B7 thành nguồn Library tại chỗ; nguồn Library mặc định (trống) bị bỏ
        let existing = state.with_user(|u| Ok(u.sources()?))?;
        let default_lib: Vec<i64> = existing.iter().filter(|s| s.kind == SourceKind::Library && s.path.as_deref() != lib.to_str()).map(|s| s.id).collect();
        for id in default_lib {
            sources::remove_source_unchecked(state, id)?;
        }
        let dir_src = existing.iter().find(|s| s.kind == SourceKind::Directory && s.path.as_deref() == lib.to_str()).map(|s| s.id);
        match dir_src {
            Some(id) => state.with_store(|s| Ok(s.convert_source_to_library(id, library_home::SOURCE_NAME)?))?,
            None => {
                state.with_user(|u| Ok(u.add_source(SourceKind::Library, library_home::SOURCE_NAME, Some(&lib))?))?;
            }
        }
        state.with_user(|u| Ok(u.set_setting(library_home::SETTING_ROOT, &lib.to_string_lossy())?))?;
        // 2) một lần bỏ tầng class (nhật ký + hoàn tác như "Sắp xếp lại"); font đang bật chuyển sang đường mới
        let mvs = moves(state, &lib)?;
        let batch = state.with_store(|s| Ok(s.organized_next_batch()?))?;
        let (mut moved, mut failed) = (0u32, 0u32);
        let mut hashes: Vec<[u8; 32]> = Vec::new();
        for m in &mvs {
            let ok = m.to.parent().is_none_or(|d| std::fs::create_dir_all(d).is_ok()) && std::fs::rename(&m.from, &m.to).is_ok();
            if !ok {
                failed += 1;
                continue;
            }
            let (f, t) = (m.from.to_string_lossy().into_owned(), m.to.to_string_lossy().into_owned());
            if state.with_store(|s| Ok(s.organized_apply_move(batch, &m.hash, &f, &t, &m.class_key, &m.family)?)).is_err() {
                let _ = std::fs::rename(&m.to, &m.from);
                failed += 1;
                continue;
            }
            prune_empty(m.from.parent(), &lib);
            hashes.push(m.hash);
            moved += 1;
        }
        organized::relocate_active(state, &hashes, &lib);
        // một lượt quét đang chạy/chờ có thể đã liệt kê đường CŨ (font vừa chép chưa kịp lập chỉ mục): quét lại sau khi đổi chỗ
        if let Some(id) = state.with_store(|s| Ok(s.library_source()?.map(|l| l.id)))? {
            state.scans.enqueue_follow_up(state, &[id]);
        }
        let _ = crate::services::preview::bump_generation(state);
        crate::index_bundle::request_rebuild(state, crate::index_bundle::RebuildWhy::ScanIdle);
        Ok(AdoptResultDto { batch_id: batch, moved, failed })
    })();
    state.library_copy.moving.store(false, std::sync::atomic::Ordering::SeqCst);
    state.gf.release_folder();
    r
}

fn prune_empty(mut d: Option<&Path>, stop: &Path) {
    while let Some(dir) = d {
        if dir == stop || !dir.starts_with(stop) || std::fs::remove_dir(dir).is_err() {
            break;
        }
        d = dir.parent();
    }
}
