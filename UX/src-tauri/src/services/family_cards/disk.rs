//! Thẻ đã dựng lưu trong thư mục cache (không phải user.db): mở lại app trên cùng dữ liệu thì khỏi dựng.
//! Sai khoá, hỏng hay thiếu tệp đều chỉ có nghĩa là dựng lại.

use std::collections::HashMap;

use super::{Built, CardFacts, CardMeta, WATCH, Watch};
use crate::dto::family_cards::FamilyCardDto;
use crate::dto::library::FaceKeyDto;
use crate::services::gf;
use crate::state::AppState;

const FILE: &str = "family-cards.json";

#[derive(serde::Serialize)]
struct Out<'a> {
    key: &'a str,
    cost_ms: u64,
    cards: &'a [FamilyCardDto],
    meta: &'a [CardMeta],
    faces: &'a HashMap<String, Vec<FaceKeyDto>>,
    facts: &'a HashMap<String, CardFacts>,
}

#[derive(serde::Deserialize)]
struct In {
    key: String,
    cost_ms: u64,
    cards: Vec<FamilyCardDto>,
    meta: Vec<CardMeta>,
    faces: HashMap<String, Vec<FaceKeyDto>>,
    facts: HashMap<String, CardFacts>,
}

/// Bản app nào dựng thì bản đó đọc: cập nhật hay build lại đều bỏ tệp cũ.
fn exe_stamp() -> Option<&'static str> {
    static STAMP: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    STAMP
        .get_or_init(|| {
            let m = std::fs::metadata(std::env::current_exe().ok()?).ok()?;
            let at = m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_nanos();
            Some(format!("{}:{}:{at}", env!("CARGO_PKG_VERSION"), m.len()))
        })
        .as_deref()
}

/// Dấu BỀN (sống qua lần mở sau) của mọi dữ liệu thẻ đọc. Lấy TRƯỚC khi dựng.
pub(super) fn key(state: &AppState) -> Option<String> {
    let dir = state.dirs.data.clone();
    let db = {
        let mut g = WATCH.lock().ok()?;
        if g.as_ref().is_none_or(|w| w.dir != dir) {
            *g = Some(Watch { dir: dir.clone(), store: fontatlas_store::Store::open_reader(&dir).ok()? });
        }
        g.as_ref()?.store.card_marker().ok()?
    };
    let catalog = if gf::enabled(state) { gf::index(state) } else { None };
    let catalog = catalog.map(|ix| (ix.catalog.repo_commit.clone(), ix.catalog.families.len()));
    // khôi phục từ gói thay file DB: bộ đếm có thể trùng số cũ, inode thì không
    let files: Vec<Option<u64>> = ["library.db", "user.db"].iter().map(|f| std::fs::metadata(dir.join(f)).ok().map(|m| std::os::unix::fs::MetadataExt::ino(&m))).collect();
    let installed = std::fs::metadata(gf::managed_dir(state)).and_then(|m| m.modified()).ok();
    Some(format!("{}|{db:?}|{files:?}|{catalog:?}|{}|{installed:?}|{}", exe_stamp()?, gf::tags_stamp(state), dir.display()))
}

pub(super) fn save(state: &AppState, key: &str, cost: std::time::Duration, b: &Built) {
    let out = Out { key, cost_ms: cost.as_millis() as u64, cards: &b.cards, meta: &b.meta, faces: &b.faces, facts: &b.facts };
    let write = || -> std::io::Result<()> {
        std::fs::create_dir_all(&state.dirs.cache)?;
        let tmp = state.dirs.cache.join(format!("{FILE}.{}.tmp", std::process::id()));
        let mut w = std::io::BufWriter::new(std::fs::File::create(&tmp)?);
        serde_json::to_writer(&mut w, &out)?;
        std::io::Write::flush(&mut w)?;
        std::fs::rename(&tmp, state.dirs.cache.join(FILE))
    };
    if let Err(e) = write() {
        log::warn!("không lưu được đệm thẻ: {e}");
    }
}

pub(super) fn load(state: &AppState, key: &str) -> Option<(Built, std::time::Duration)> {
    let bytes = std::fs::read(state.dirs.cache.join(FILE)).ok()?;
    let v: In = serde_json::from_slice(&bytes).ok()?;
    if v.key != key || v.meta.len() != v.cards.len() {
        return None;
    }
    let built = Built { cards: v.cards, meta: v.meta, faces: v.faces, facts: v.facts };
    Some((built, std::time::Duration::from_millis(v.cost_ms)))
}
