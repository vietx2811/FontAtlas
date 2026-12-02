//! Library M3: "Chuyển Library…" — đưa cả thư mục Library sang chỗ khác (đổi tên nếu cùng ổ, chép + kiểm hash nếu khác ổ, bản cũ vào
//! Thùng rác), đổi tiền tố đường dẫn trong chỉ mục (hash/phân tích giữ nguyên), bật lại font đang bật.
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use fontatlas_store::FaceKey;

use crate::dto::library::FaceKeyDto;
use crate::dto::tasks::{TaskKind, TaskOutcome, TaskState, TaskUnit};
use crate::error::CmdError;
use crate::services::tasks::{TaskGuard, TaskSpec};
use crate::services::{gf, library_home};
use crate::state::AppState;

const ERR_KEY: &str = "lib.err.move";

/// Bắt đầu chuyển. Trả id việc trong khay ("" nếu cùng thư mục).
pub fn start(state: &Arc<AppState>, new_path: &str) -> Result<String, CmdError> {
    let new = PathBuf::from(new_path.trim());
    let old = library_home::root(state);
    if !new.is_absolute() {
        return Err(CmdError::new("not_writable", "not_absolute"));
    }
    if new == old {
        return Ok(String::new());
    }
    if new.starts_with(&old) || old.starts_with(&new) {
        return Err(CmdError::new("not_writable", "nested"));
    }
    if std::fs::read_dir(&new).is_ok_and(|mut d| d.next().is_some()) {
        return Err(CmdError::new("not_writable", "not_empty"));
    }
    if !gf::dir_writable(&new) {
        return Err(CmdError::new("not_writable", "not_writable"));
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

fn dtos(keys: &[FaceKey]) -> Vec<FaceKeyDto> {
    keys.iter().map(FaceKeyDto::from).collect()
}

fn reactivate(state: &Arc<AppState>, keys: &[FaceKey]) {
    if keys.is_empty() {
        return;
    }
    if let Err(e) = crate::services::activation::activate(state, &dtos(keys), None, false, &mut |_| {}) {
        log::warn!("bật lại font sau khi chuyển Library lỗi: {}", e.code);
    }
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
    let active = active_keys(state, old);
    if !active.is_empty()
        && let Err(e) = crate::services::activation::deactivate_quiet(state, &dtos(&active), false)
    {
        return Err(format!("deactivate:{}", e.code));
    }
    let entries: Vec<PathBuf> = std::fs::read_dir(old).map(|rd| rd.flatten().map(|e| e.path()).collect()).unwrap_or_default();
    std::fs::create_dir_all(new).map_err(|e| e.to_string())?;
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
        reactivate(state, &active);
        return Err(e);
    }
    // pha B: đổi chỉ mục + cài đặt, rồi (khác ổ) đưa bản gốc vào Thùng rác
    let relocated = state.with_store(|s| Ok(s.relocate_library(old, new)?)).map_err(|e| e.code.to_string());
    if let Err(e) = relocated.and_then(|_| state.with_user(|u| Ok(u.set_setting(library_home::SETTING_ROOT, &new.to_string_lossy())?)).map_err(|e| e.code.to_string())) {
        // chỉ mục chưa đổi: đưa file về chỗ cũ
        for (from, to) in done.iter().rev() {
            if same {
                let _ = std::fs::rename(to, from);
            }
        }
        reactivate(state, &active);
        return Err(e);
    }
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
    let _ = crate::services::preview::bump_generation(state);
    crate::index_bundle::request_rebuild(state, crate::index_bundle::RebuildWhy::ScanIdle);
    reactivate(state, &active);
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
