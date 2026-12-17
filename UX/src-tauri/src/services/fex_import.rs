//! Nhập FontExplorer X → Font Sets và tags: chép DB ra chỗ tạm, ghép theo PostScript + family, áp và hoàn tác.
//! Không nhập trạng thái bật và Smart Set. File nguồn chỉ được đọc.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};

use fontatlas_store::{FaceKey, FexCandidate, FexFont, FexLibrary, FexPlan, FexPlanSet, FexSource};
use unicode_normalization::UnicodeNormalization;

use crate::dto::fex::{FexDetectDto, FexReportDto, FexUndoDto};
use std::ffi::OsString;
use crate::error::CmdError;
use crate::state::AppState;

const MAX_DB_BYTES: u64 = 1 << 30;

fn fold(s: &str) -> String {
    s.nfc().collect::<String>().to_lowercase()
}

struct Copy {
    dir: PathBuf,
}

impl Drop for Copy {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn not_fex_db(message: impl Into<String>) -> CmdError {
    CmdError::new("not_fex_db", message)
}

/// Đọc qua bản chép trong cache; trả thư viện FEX, băm nội dung và đường dẫn nguồn.
fn load(state: &AppState, path: &str) -> Result<(FexLibrary, String, String), CmdError> {
    let src = Path::new(path);
    let meta = std::fs::metadata(src).map_err(|e| CmdError::not_found(format!("không đọc được file: {e}")))?;
    if !meta.is_file() || meta.len() > MAX_DB_BYTES {
        return Err(not_fex_db("không phải FontDatabase của FontExplorer X"));
    }
    let mut head = [0u8; 16];
    std::fs::File::open(src)
        .and_then(|mut f| f.read_exact(&mut head))
        .map_err(|_| not_fex_db("không phải FontDatabase của FontExplorer X"))?;
    if &head != b"SQLite format 3\0" {
        return Err(not_fex_db("không phải FontDatabase của FontExplorer X"));
    }
    static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let n = SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    let copy = Copy { dir: state.dirs.cache.join(format!("fex-{}-{n}", std::process::id())) };
    std::fs::create_dir_all(&copy.dir).map_err(|e| CmdError::internal(e.to_string()))?;
    let db = copy.dir.join("db.sqlite");
    std::fs::copy(src, &db).map_err(|e| CmdError::internal(e.to_string()))?;
    let wal = PathBuf::from(format!("{path}-wal"));
    if wal.metadata().is_ok_and(|m| m.is_file() && m.len() <= MAX_DB_BYTES) {
        std::fs::copy(&wal, copy.dir.join("db.sqlite-wal")).map_err(|e| CmdError::internal(e.to_string()))?;
    }
    let mut hasher = blake3::Hasher::new();
    let file = std::fs::File::open(&db).map_err(|e| CmdError::internal(e.to_string()))?;
    hasher.update_reader(file).map_err(|e| CmdError::internal(e.to_string()))?;
    let hash = hasher.finalize().to_hex().to_string();
    let lib = fontatlas_store::read_fex_db(&db).map_err(|e| not_fex_db(e.to_string()))?;
    let canonical = std::fs::canonicalize(src).unwrap_or_else(|_| src.to_path_buf());
    Ok((lib, hash, canonical.to_string_lossy().into_owned()))
}

struct Matcher {
    by_name: HashMap<(String, String), Vec<FexCandidate>>,
}

impl Matcher {
    fn new(candidates: Vec<FexCandidate>) -> Self {
        let mut by_name: HashMap<(String, String), Vec<FexCandidate>> = HashMap::new();
        for c in candidates {
            by_name.entry((fold(&c.ps), fold(&c.family))).or_default().push(c);
        }
        // bản còn trên đĩa trước, rồi bản trong Library; đường dẫn để lần nào cũng chọn như nhau
        for list in by_name.values_mut() {
            list.sort_by(|a, b| (!a.on_disk, !a.in_library, &a.path, a.key.face_index).cmp(&(!b.on_disk, !b.in_library, &b.path, b.key.face_index)));
        }
        Self { by_name }
    }

    fn find(&self, f: &FexFont) -> Option<FaceKey> {
        let list = self.by_name.get(&(fold(&f.ps), fold(&f.family)))?;
        let style = fold(&f.style);
        list.iter().find(|c| fold(&c.style) == style).or_else(|| list.first()).map(|c| c.key)
    }
}

struct Planned {
    plan: FexPlan,
    skipped_empty: Vec<String>,
    skipped_smart: Vec<String>,
    matched: u32,
    matched_fonts: u32,
    unmatched: Vec<String>,
}

/// Tag của một face: điểm sao và nhãn màu.
fn tag_names(f: &FexFont) -> impl Iterator<Item = String> {
    let rating = (f.rating > 0).then(|| format!("Rating {}", f.rating));
    let label = (f.label > 0).then(|| format!("Label {}", f.label));
    rating.into_iter().chain(label)
}

fn plan(lib: FexLibrary, matcher: &Matcher) -> Planned {
    let mut by_container: HashMap<i64, Vec<&FexFont>> = HashMap::new();
    for f in &lib.fonts {
        by_container.entry(f.container).or_default().push(f);
    }
    let mut unmatched = BTreeSet::new();
    let mut out = Planned { plan: FexPlan::default(), skipped_empty: Vec::new(), skipped_smart: lib.smart.clone(), matched: 0, matched_fonts: 0, unmatched: Vec::new() };
    for s in &lib.sets {
        let mut seen: HashSet<([u8; 32], u32)> = HashSet::new();
        let mut faces = Vec::new();
        for f in s.containers.iter().flat_map(|c| by_container.get(c).into_iter().flatten()) {
            match matcher.find(f) {
                Some(k) => {
                    if seen.insert((k.hash, k.face_index)) {
                        faces.push(k);
                    }
                }
                None => {
                    unmatched.insert(f.ps.clone());
                }
            }
        }
        if faces.is_empty() {
            out.skipped_empty.push(s.name.clone());
        } else {
            out.matched += faces.len() as u32;
            out.plan.sets.push(FexPlanSet { serial: s.serial, name: s.name.clone(), faces });
        }
    }
    for f in lib.fonts.iter().filter(|f| f.rating > 0 || f.label > 0) {
        let Some(k) = matcher.find(f) else {
            unmatched.insert(f.ps.clone());
            continue;
        };
        out.plan.tags.extend(tag_names(f).map(|t| (t, k)));
    }
    let fonts: HashSet<([u8; 32], u32)> =
        out.plan.sets.iter().flat_map(|s| &s.faces).chain(out.plan.tags.iter().map(|t| &t.1)).map(|k| (k.hash, k.face_index)).collect();
    out.matched_fonts = fonts.len() as u32;
    out.unmatched = unmatched.into_iter().collect();
    out
}

fn prepare(state: &AppState, path: &str) -> Result<(Planned, String, String), CmdError> {
    let (lib, hash, canonical) = load(state, path)?;
    let candidates = state.with_store(|s| Ok(s.fex_candidates()?))?;
    Ok((plan(lib, &Matcher::new(candidates)), hash, canonical))
}

const DIRS: [&str; 2] = ["Library/Application Support/Linotype/FontExplorer X", "Library/Application Support/FontExplorer X"];
const NAMES: [&str; 3] = ["FontExplorer X.fexsdb", "FontExplorer X.fexdb", "FontDatabase.db"];

/// Nơi cần xét. Bản debug (mọi lượt QA) không bao giờ dò HOME thật: chỉ tệp `FONTATLAS_FEX_DB`.
/// Bản phát hành bỏ qua biến đó và chỉ xét Application Support.
fn candidates(debug: bool, qa_db: Option<OsString>, home: Option<OsString>) -> Vec<PathBuf> {
    if debug {
        return qa_db.map(PathBuf::from).into_iter().collect();
    }
    let Some(home) = home.map(PathBuf::from) else { return Vec::new() };
    DIRS.iter().flat_map(|d| NAMES.map(|n| home.join(d).join(n))).collect()
}

/// Tệp đầu tiên đúng schema; tệp đúng tên mà không đọc được thì bỏ qua, không báo lỗi.
fn probe(state: &AppState, paths: Vec<PathBuf>) -> Option<FexDetectDto> {
    for path in paths {
        if !path.is_file() {
            continue;
        }
        let Some(path) = path.to_str() else { continue };
        let Ok((lib, _, canonical)) = load(state, path) else { continue };
        let filled: HashSet<i64> = lib.fonts.iter().map(|f| f.container).collect();
        let sets = lib.sets.iter().filter(|s| s.containers.iter().any(|c| filled.contains(c))).count();
        let tags: BTreeSet<String> = lib.fonts.iter().flat_map(tag_names).collect();
        return Some(FexDetectDto { path: canonical, sets: sets as u32, tags: tags.len() as u32 });
    }
    None
}

/// Dò dưới `home` theo quy tắc của bản phát hành.
pub fn detect(state: &AppState, home: &Path) -> Option<FexDetectDto> {
    probe(state, candidates(false, None, Some(home.as_os_str().to_owned())))
}

/// Cho lệnh `fex_detect`: chỉ đọc, không có gì thì `None`.
pub fn detect_auto(state: &AppState) -> Option<FexDetectDto> {
    probe(state, candidates(cfg!(debug_assertions), std::env::var_os("FONTATLAS_FEX_DB"), std::env::var_os("HOME")))
}

/// Xem trước: chưa ghi gì.
pub fn preview(state: &AppState, path: &str) -> Result<FexReportDto, CmdError> {
    let (p, hash, canonical) = prepare(state, path)?;
    let src = FexSource { hash: &hash, path: &canonical };
    let already = state.with_user(|u| Ok(u.fex_already(src, &p.plan)?))?;
    let (done, new): (Vec<_>, Vec<_>) = p.plan.sets.iter().partition(|s| already.contains(&s.serial));
    let tags: BTreeSet<String> = p.plan.tags.iter().map(|t| t.0.clone()).collect();
    Ok(FexReportDto {
        sets: new.iter().map(|s| s.name.clone()).collect(),
        already_imported: done.iter().map(|s| s.name.clone()).collect(),
        skipped_empty: p.skipped_empty,
        skipped_smart: p.skipped_smart,
        tags: tags.into_iter().collect(),
        matched: p.matched,
        matched_fonts: p.matched_fonts,
        unmatched: p.unmatched,
        undo: None,
    })
}

pub fn import(state: &AppState, path: &str) -> Result<FexReportDto, CmdError> {
    let _inv = crate::services::family_cards::InvalGuard::new();
    let (p, hash, canonical) = prepare(state, path)?;
    let src = FexSource { hash: &hash, path: &canonical };
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64);
    let done = state.with_user(|u| Ok(u.fex_apply(src, &p.plan, now)?))?;
    Ok(FexReportDto {
        sets: done.sets,
        already_imported: done.already,
        skipped_empty: p.skipped_empty,
        skipped_smart: p.skipped_smart,
        tags: done.tags,
        matched: p.matched,
        matched_fonts: p.matched_fonts,
        unmatched: p.unmatched,
        undo: (done.import_id != 0).then(|| done.import_id.to_string()),
    })
}

pub fn undo(state: &AppState, token: &str) -> Result<FexUndoDto, CmdError> {
    let _inv = crate::services::family_cards::InvalGuard::new();
    let id: i64 = token.parse().map_err(|_| CmdError::invalid_arg("mã hoàn tác không hợp lệ"))?;
    for set in state.with_user(|u| Ok(u.fex_import_sets(id)?))? {
        crate::services::library::before_delete_collection(state, set)?;
    }
    let done = state.with_user(|u| Ok(u.fex_undo(id)?))?;
    Ok(FexUndoDto { removed: done.removed, edited: done.edited })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn os(s: &str) -> Option<OsString> {
        Some(s.into())
    }

    /// Bản debug (mọi lượt QA) không bao giờ dò HOME thật; chỉ xét tệp QA chỉ định.
    #[test]
    fn debug_builds_only_look_at_the_qa_database() {
        assert!(candidates(true, None, os("/h")).is_empty());
        assert_eq!(candidates(true, os("/tmp/x.db"), os("/h")), [PathBuf::from("/tmp/x.db")]);
    }

    #[test]
    fn release_ignores_the_qa_variable_and_never_looks_in_downloads() {
        let found = candidates(false, os("/tmp/x.db"), os("/h"));
        assert!(!found.is_empty());
        assert!(found.iter().all(|p| p.starts_with("/h/Library/Application Support")), "{found:?}");
        assert!(candidates(false, None, None).is_empty());
    }
}
