//! Library M3: "Chuyển Library…" — đưa cả thư mục Library sang chỗ khác (đổi tên nếu cùng ổ, chép + kiểm hash nếu khác ổ, bản cũ vào
//! Thùng rác), đổi tiền tố đường dẫn trong chỉ mục (hash/phân tích giữ nguyên), bật lại font đang bật.
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use fontatlas_store::FaceKey;

use crate::dto::tasks::{TaskKind, TaskOutcome, TaskState, TaskUnit};
use crate::error::CmdError;
use crate::services::tasks::{TaskGuard, TaskSpec};
use crate::services::{gf, library_home};
use crate::state::AppState;

const ERR_KEY: &str = "lib.err.move";

/// Vì sao một vị trí KHÔNG dùng được làm gốc Library (mã ổn định cho giao diện), hoặc `None` nếu dùng được. `new` đã chuẩn hoá.
pub fn location_problem(state: &AppState, old: &Path, new: &Path) -> Option<&'static str> {
    if !new.is_absolute() {
        return Some("not_absolute");
    }
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let sys = [Path::new("/System"), Path::new("/Library/Fonts"), Path::new("/usr"), Path::new("/bin"), Path::new("/sbin"), Path::new("/private/etc")];
    let home_fonts = home.as_ref().map(|h| h.join("Library/Fonts"));
    if new.parent().is_none()
        || sys.iter().any(|s| new.starts_with(s))
        || home_fonts.as_ref().is_some_and(|f| new.starts_with(f))
        || home.as_ref().is_some_and(|h| new == h.as_path())
    {
        return Some("system_dir");
    }
    if new.starts_with(old) || old.starts_with(new) {
        return Some("nested");
    }
    // trùng/lồng thư mục theo dõi: Library không được nằm trong (hay chứa) thư mục người dùng tự quản
    let watched: Vec<PathBuf> =
        state.with_user(|u| Ok(u.sources()?.into_iter().filter(|s| s.kind != fontatlas_store::SourceKind::Library).filter_map(|s| s.path).map(PathBuf::from).collect())).unwrap_or_default();
    if watched.iter().any(|w| {
        let w = library_home::canonical(w).unwrap_or_else(|| w.clone());
        new.starts_with(&w) || w.starts_with(new)
    }) {
        return Some("overlaps_source");
    }
    if std::fs::read_dir(new).is_ok_and(|mut d| d.next().is_some()) {
        return Some("not_empty");
    }
    if !writable(new) {
        return Some("not_writable");
    }
    // khác ổ: phải chép toàn bộ → cần chỗ trống ≥ cỡ Library + 1 GB
    let mut at = new;
    while !at.exists() {
        match at.parent() {
            Some(x) => at = x,
            None => break,
        }
    }
    // khác ổ: chép cả Library → cần chỗ trống ≥ cỡ Library + 1 GB; cùng ổ (chỉ đổi tên) vẫn cần ≥ 1 GB cho các lần chép sau
    let need = if old.exists() && !gf::same_volume(old, at) { gf::dir_size(old).saturating_add(1 << 30) } else { 1 << 30 };
    if (state.deps.disk_free)(at).unwrap_or(0) < need {
        return Some("not_enough_space");
    }
    None
}

/// Ghi thử được (thư mục cha gần nhất đang có nếu `p` chưa tồn tại) — không tạo thư mục nào.
fn writable(p: &Path) -> bool {
    let mut at = p;
    while !at.exists() {
        match at.parent() {
            Some(x) => at = x,
            None => return false,
        }
    }
    let probe = at.join(format!(".fa-write-test-{}", std::process::id()));
    let ok = std::fs::write(&probe, b"x").is_ok();
    let _ = std::fs::remove_file(&probe);
    ok
}

/// Bắt đầu chuyển. Trả id việc trong khay ("" nếu cùng thư mục).
pub fn start(state: &Arc<AppState>, new_path: &str) -> Result<String, CmdError> {
    let old = library_home::root(state);
    let Some(new) = library_home::canonical(Path::new(new_path.trim())) else { return Err(CmdError::new("not_writable", "bad_path")) };
    if library_home::same_place(&new, &old) {
        return Ok(String::new());
    }
    let old_canon = library_home::canonical(&old).unwrap_or_else(|| old.clone());
    if let Some(p) = location_problem(state, &old_canon, &new) {
        return Err(CmdError::new("not_writable", p));
    }
    let (_, total) = state.with_store(|s| Ok(s.library_totals()?))?;
    let spec = TaskSpec::new(TaskKind::LibraryMove, "task.libMove").group("lib:move").unit(TaskUnit::Bytes).total(Some(total));
    let id = state.tasks.begin(Some("lib:move"), spec, TaskState::Running);
    if !state.gf.claim_folder(&id) {
        state.tasks.finish(&id, TaskOutcome::Failed, None);
        return Err(CmdError::busy("đang tải hoặc đổi thư mục"));
    }
    state.library_copy.moving.store(true, Ordering::SeqCst);
    let st = Arc::clone(state);
    let tid = id.clone();
    let spawned = std::thread::Builder::new().name("library-move".into()).spawn(move || {
        let task = TaskGuard::new(&st.tasks, tid, ERR_KEY);
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| run(&st, &old, &new, &task))).unwrap_or_else(|_| Err("panic".into()));
        task.end(if r.is_ok() { TaskOutcome::Done } else { TaskOutcome::Failed });
        st.library_copy.moving.store(false, Ordering::SeqCst);
        st.gf.release_folder();
        if let Err(e) = r {
            log::warn!("chuyển Library lỗi: {e}");
        }
    });
    if spawned.is_err() {
        state.library_copy.moving.store(false, Ordering::SeqCst);
        state.gf.release_folder();
        state.tasks.finish(&id, TaskOutcome::Failed, Some(ERR_KEY));
        return Err(CmdError::new("io_failed", "thread"));
    }
    Ok(id)
}

// ---------- nhật ký chuyển (phục hồi sau crash) ----------

const JOURNAL_KEY: &str = "library_move_journal";

/// `copying`: đang đưa file sang (chưa đổi chỉ mục) · `switched`: chỉ mục + cài đặt đã đổi, còn dọn bản cũ.
#[derive(serde::Serialize, serde::Deserialize)]
struct Journal {
    old: String,
    new: String,
    phase: String,
}

fn write_journal(state: &AppState, old: &Path, new: &Path, phase: &str) {
    let j = Journal { old: old.to_string_lossy().into_owned(), new: new.to_string_lossy().into_owned(), phase: phase.into() };
    let _ = state.with_user(|u| Ok(u.set_setting(JOURNAL_KEY, &serde_json::to_string(&j).unwrap_or_default())?));
}

fn clear_journal(state: &AppState) {
    let _ = state.with_user(|u| Ok(u.set_setting(JOURNAL_KEY, "")?));
}

/// Lúc mở app: nếu lần chuyển trước bị ngắt giữa chừng thì hoàn tất hoặc đảo lại cho nhất quán. Trả `true` nếu đã xử lý một nhật ký.
pub fn recover(state: &AppState) -> bool {
    let Some(raw) = state.with_user(|u| Ok(u.setting(JOURNAL_KEY)?)).ok().flatten().filter(|s| !s.is_empty()) else { return false };
    let Ok(j) = serde_json::from_str::<Journal>(&raw) else {
        clear_journal(state);
        return false;
    };
    let (old, new) = (PathBuf::from(&j.old), PathBuf::from(&j.new));
    let lib_path = state.with_store(|s| Ok(s.library_source()?.and_then(|l| l.path))).ok().flatten();
    let switched = lib_path.as_deref().is_some_and(|p| Path::new(p) == new);
    if switched {
        // chỉ mục đã ở chỗ mới: hoàn tất dọn (khác ổ: bản gốc còn lại ở chỗ cũ vào Thùng rác; cùng ổ: chỉ còn thư mục cũ rỗng)
        let _ = state.with_user(|u| Ok(u.set_setting(library_home::SETTING_ROOT, &j.new)?));
        if old.is_dir() && !gf::same_volume(&old, &new) {
            trash_tree(state, &old);
        }
        let _ = std::fs::remove_dir(&old);
    } else if old.is_dir() || new.is_dir() {
        // chỉ mục chưa đổi: đảo lại pha chép/đổi tên
        let same = !old.exists() || !new.exists() || gf::same_volume(&old, &new);
        let _ = std::fs::create_dir_all(&old);
        if let Ok(rd) = std::fs::read_dir(&new) {
            for e in rd.flatten() {
                let back = old.join(e.file_name());
                if same {
                    if !back.exists() {
                        let _ = std::fs::rename(e.path(), &back);
                    }
                } else if back.exists() {
                    // đã có bản gốc nguyên vẹn ở chỗ cũ: bản chép dở ở chỗ mới chỉ là của ta
                    let _ = if e.path().is_dir() { std::fs::remove_dir_all(e.path()) } else { std::fs::remove_file(e.path()) };
                }
            }
        }
        let _ = std::fs::remove_dir(&new);
    }
    clear_journal(state);
    true
}

fn active_keys(state: &AppState, root: &Path) -> Vec<FaceKey> {
    let prefix = root.to_string_lossy().into_owned();
    let faces = state.with_store(|s| Ok(s.faces_at(&[], &[prefix])?)).unwrap_or_default();
    let mut keys: Vec<FaceKey> = Vec::new();
    for (_, k) in faces {
        if keys.contains(&k) {
            continue;
        }
        let active = state
            .with_store(|s| {
                Ok(s.conn()
                    .query_row("SELECT EXISTS(SELECT 1 FROM u.activation_state WHERE hash=?1 AND state='active')", [&k.hash[..]], |r| r.get::<_, bool>(0))
                    .unwrap_or(false))
            })
            .unwrap_or(false);
        if active {
            keys.push(k);
        }
    }
    keys
}

/// Chép cây thư mục, mỗi file kiểm BLAKE3 với bản gốc. Trả số byte.
fn copy_tree_verified(src: &Path, dst: &Path) -> Result<u64, String> {
    use std::io::Read;
    let hash = |p: &Path| -> Result<[u8; 32], String> {
        let mut f = std::fs::File::open(p).map_err(|e| e.to_string())?;
        let mut h = blake3::Hasher::new();
        let mut buf = vec![0u8; 1 << 20];
        loop {
            let n = f.read(&mut buf).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            h.update(&buf[..n]);
        }
        Ok(*h.finalize().as_bytes())
    };
    let md = std::fs::metadata(src).map_err(|e| e.to_string())?;
    if md.is_dir() {
        std::fs::create_dir_all(dst).map_err(|e| e.to_string())?;
        let mut n = 0;
        for e in std::fs::read_dir(src).map_err(|e| e.to_string())?.flatten() {
            n += copy_tree_verified(&e.path(), &dst.join(e.file_name()))?;
        }
        return Ok(n);
    }
    let expect = hash(src)?;
    std::fs::copy(src, dst).map_err(|e| e.to_string())?;
    if hash(dst)? != expect {
        let _ = std::fs::remove_file(dst);
        return Err("verify_failed".into());
    }
    Ok(md.len())
}

fn run(state: &Arc<AppState>, old: &Path, new: &Path, task: &TaskGuard) -> Result<(), String> {
    // chờ mục đang chép dở (nếu có) xong để không ghi vào thư mục cũ giữa chừng
    let t = Instant::now();
    while state.with_store(|s| Ok(s.library_queue_stats()?)).map(|q| q.copying).unwrap_or(0) > 0 && t.elapsed() < Duration::from_secs(60) {
        std::thread::sleep(Duration::from_millis(100));
    }
    // font đang bật KHÔNG bị tắt: sau khi chỉ mục đổi, chuyển đăng ký sang đường mới (đăng ký mới trước, gỡ đường cũ sau — cơ chế `relocate`)
    let active = active_keys(state, old);
    let entries: Vec<PathBuf> = std::fs::read_dir(old).map(|rd| rd.flatten().map(|e| e.path()).collect()).unwrap_or_default();
    std::fs::create_dir_all(new).map_err(|e| e.to_string())?;
    write_journal(state, old, new, "copying");
    let same = gf::same_volume(old, new);
    // pha A: đưa từng mục sang chỗ mới (chép thì chưa đụng bản gốc)
    let mut done: Vec<(PathBuf, PathBuf)> = Vec::new();
    let mut bytes = 0u64;
    let phase_a = (|| -> Result<(), String> {
        for from in &entries {
            let to = new.join(from.file_name().unwrap_or_default());
            if to.exists() {
                return Err("exists".into());
            }
            if same {
                std::fs::rename(from, &to).map_err(|e| e.to_string())?;
            } else {
                bytes += copy_tree_verified(from, &to)?;
            }
            done.push((from.clone(), to));
            task.progress(bytes, None);
        }
        Ok(())
    })();
    if let Err(e) = phase_a {
        for (from, to) in done.iter().rev() {
            if same {
                let _ = std::fs::rename(to, from);
            } else {
                let _ = if to.is_dir() { std::fs::remove_dir_all(to) } else { std::fs::remove_file(to) }; // chỉ là bản chép dở của ta
            }
        }
        let _ = std::fs::remove_dir(new);
        clear_journal(state);
        return Err(e);
    }
    // pha B: đổi chỉ mục + cài đặt trong MỘT giao dịch, rồi (khác ổ) đưa bản gốc vào Thùng rác
    let relocated = state.with_store(|s| Ok(s.relocate_library(old, new)?)).map_err(|e| e.code.to_string());
    if let Err(e) = relocated {
        // chỉ mục + cài đặt chưa đổi (giao dịch đã huỷ): đưa file về chỗ cũ
        for (from, to) in done.iter().rev() {
            if same {
                let _ = std::fs::rename(to, from);
            } else {
                let _ = if to.is_dir() { std::fs::remove_dir_all(to) } else { std::fs::remove_file(to) };
            }
        }
        let _ = std::fs::remove_dir(new);
        clear_journal(state);
        return Err(e);
    }
    write_journal(state, old, new, "switched");
    // đăng ký font đang bật sang đường mới NGAY (trước khi bản cũ vào Thùng rác): đăng ký mới trước, gỡ đường cũ sau
    let hashes: Vec<[u8; 32]> = active.iter().map(|k| k.hash).collect();
    crate::services::organized::relocate_active(state, &hashes, new);
    if !same {
        for (from, _) in &done {
            if from.is_dir() {
                trash_tree(state, from);
            } else {
                let _ = crate::trash::trash_for(state, from);
            }
        }
    }
    let _ = std::fs::remove_dir(old);
    clear_journal(state);
    let _ = crate::services::preview::bump_generation(state);
    crate::index_bundle::request_rebuild(state, crate::index_bundle::RebuildWhy::ScanIdle);
    Ok(())
}

/// Đưa mọi file trong cây (rồi các thư mục rỗng) vào Thùng rác.
fn trash_tree(state: &AppState, dir: &Path) {
    if let Ok(rd) = std::fs::read_dir(dir) {
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() {
                trash_tree(state, &p);
            } else {
                let _ = crate::trash::trash_for(state, &p);
            }
        }
    }
    let _ = std::fs::remove_dir(dir);
}
