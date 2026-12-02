//! Library M2: hàng đợi sao chép nền vào Thư viện (chỉ dùng thư mục tạm).
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use app_lib::dto::library::FaceKeyDto;
use app_lib::services::activation::NoActivation;
use app_lib::services::{boot, library, library_copy, library_home, library_ops, sources};
use app_lib::state::{AppDirs, AppState, Deps};

fn state_with(root: &Path, free: Option<Arc<AtomicU64>>) -> Arc<AppState> {
    let mut deps = Deps::production();
    if let Some(f) = free {
        deps.disk_free = Box::new(move |_| Ok(f.load(Ordering::SeqCst)));
    }
    let st = AppState::with_deps(AppDirs::under(&root.join("data")), Box::new(NoActivation), deps);
    boot::run_boot(&st);
    st
}

fn roboto() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("crates/fontatlas-core/tests/fixtures/roboto.ttf")
}

/// Một font trong một thư mục theo dõi; trả (state, hash, đường dẫn gốc).
fn with_one_font(root: &Path, free: Option<Arc<AtomicU64>>) -> (Arc<AppState>, [u8; 32], PathBuf) {
    let st = state_with(root, free);
    let dir = root.join("Fonts");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::copy(roboto(), dir.join("roboto.ttf")).unwrap();
    sources::add_source(&st, dir.to_str().unwrap()).unwrap();
    assert!(st.scans.wait_idle(Duration::from_secs(60)));
    let hash: Vec<u8> = st.with_store(|s| Ok(s.conn().query_row("SELECT hash FROM files", [], |r| r.get(0)).unwrap())).unwrap();
    (st, hash.try_into().unwrap(), dir.join("roboto.ttf"))
}

fn wait(what: &str, f: impl Fn() -> bool) {
    let t = Instant::now();
    while t.elapsed() < Duration::from_secs(20) {
        if f() {
            return;
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    panic!("hết giờ chờ: {what}");
}

fn loc(st: &AppState, h: &[u8; 32]) -> Option<PathBuf> {
    library_home::library_location(st, h)
}

fn idle(st: &AppState) -> bool {
    st.tasks.list().tasks.is_empty()
}

#[test]
fn queued_font_is_copied_verified_into_the_family_folder_and_becomes_the_library_location() {
    let d = tempfile::tempdir().unwrap();
    let (st, h, orig) = with_one_font(d.path(), None);
    let r = library_copy::queue(&st, &[h], false).unwrap();
    assert_eq!((r.queued, r.already), (1, 0));
    wait("bản chép", || loc(&st, &h).is_some() && idle(&st));
    let copy = loc(&st, &h).unwrap();
    assert_eq!(copy, d.path().join("data/Library/Roboto/roboto.ttf"));
    assert_eq!(std::fs::read(&copy).unwrap(), std::fs::read(roboto()).unwrap());
    assert!(orig.is_file(), "bản gốc không đụng");
    assert_eq!(st.with_store(|s| Ok(s.library_queue_stats()?)).unwrap(), Default::default());
    let t = st.with_store(|s| Ok(s.file_target(&h)?)).unwrap().unwrap();
    assert!(t.locations.iter().any(|l| l.in_library) && t.locations.iter().any(|l| !l.in_library));
    // xếp lại: đã có bản
    let r = library_copy::queue(&st, &[h, h], false).unwrap();
    assert_eq!((r.queued, r.already), (0, 1));
}

#[test]
fn favouriting_queues_a_library_copy_without_waiting() {
    let d = tempfile::tempdir().unwrap();
    let (st, h, _) = with_one_font(d.path(), None);
    let face = FaceKeyDto { hash_hex: h.iter().map(|b| format!("{b:02x}")).collect(), face_index: 0 };
    library::set_favorite(&st, &face, true).unwrap();
    wait("bản chép sau khi yêu thích", || loc(&st, &h).is_some());
}

#[test]
fn it_stops_when_the_disk_is_nearly_full_and_resumes_once_there_is_room() {
    let d = tempfile::tempdir().unwrap();
    let free = Arc::new(AtomicU64::new(100 << 20));
    let (st, h, _) = with_one_font(d.path(), Some(free.clone()));
    library_copy::queue(&st, &[h], false).unwrap();
    wait("dừng vì ổ đầy", || library_ops::status(&st).unwrap().queue.disk_low && idle(&st));
    assert!(loc(&st, &h).is_none(), "không chép khi ổ gần đầy");
    let q = library_ops::status(&st).unwrap().queue;
    assert_eq!((q.pending, q.disk_low), (1, true), "mục còn nguyên trong hàng đợi để tiếp tục");
    free.store(50 << 30, Ordering::SeqCst);
    library_copy::resume(&st).unwrap();
    wait("chép tiếp", || loc(&st, &h).is_some() && idle(&st));
    assert!(!library_ops::status(&st).unwrap().queue.disk_low);
}

#[test]
fn it_yields_while_a_google_download_or_folder_move_is_running() {
    let d = tempfile::tempdir().unwrap();
    let (st, h, _) = with_one_font(d.path(), None);
    st.gf.test_hold_folder_lock(true);
    library_copy::queue(&st, &[h], false).unwrap();
    wait("nhường", || library_ops::status(&st).unwrap().queue.paused);
    assert!(st.tasks.list().tasks.iter().any(|t| format!("{:?}", t.state) == "Paused"));
    assert!(loc(&st, &h).is_none());
    st.gf.test_hold_folder_lock(false);
    wait("chép khi hết bận", || loc(&st, &h).is_some() && idle(&st));
}

#[test]
fn a_vanished_source_is_marked_failed_and_not_retried_forever() {
    let d = tempfile::tempdir().unwrap();
    let (st, h, orig) = with_one_font(d.path(), None);
    st.gf.test_hold_folder_lock(true); // giữ hàng đợi lại để xoá file gốc trước khi chép
    library_copy::queue(&st, &[h], false).unwrap();
    std::fs::remove_file(&orig).unwrap();
    st.gf.test_hold_folder_lock(false);
    wait("failed", || st.with_store(|s| Ok(s.library_queue_stats()?)).unwrap().failed == 1 && idle(&st));
    assert!(loc(&st, &h).is_none());
}

#[test]
fn the_queue_survives_a_restart_and_a_stuck_copying_row_is_retried() {
    let d = tempfile::tempdir().unwrap();
    let (st, h, _) = with_one_font(d.path(), None);
    // xếp thẳng vào sổ (không bật bộ chép) rồi giả lập tắt đột ngột khi đang chép
    st.with_store(|s| {
        s.library_enqueue(&[h], "pin", "", None)?;
        s.library_queue_take(1)?;
        Ok(())
    })
    .unwrap();
    drop(st);
    let st2 = state_with(d.path(), None);
    wait("chép sau khi mở lại", || loc(&st2, &h).is_some() && idle(&st2));
}

#[test]
fn adobe_and_unknown_files_are_reported_unavailable() {
    let d = tempfile::tempdir().unwrap();
    let (st, h, _) = with_one_font(d.path(), None);
    let r = library_copy::queue(&st, &[[7; 32]], false).unwrap();
    assert_eq!((r.queued, r.unavailable), (0, 1));
    assert!(loc(&st, &h).is_none());
}

#[test]
fn two_fonts_with_the_same_family_and_file_name_but_different_content_both_land_in_the_library() {
    let d = tempfile::tempdir().unwrap();
    let st = state_with(d.path(), None);
    let mut hashes = Vec::new();
    for (i, tail) in [0u8, 1u8].into_iter().enumerate() {
        let dir = d.path().join(format!("src{i}"));
        std::fs::create_dir_all(&dir).unwrap();
        let mut b = std::fs::read(roboto()).unwrap();
        b.push(tail); // byte thừa cuối file: hash khác, vẫn đọc được
        std::fs::write(dir.join("roboto.ttf"), &b).unwrap();
        sources::add_source(&st, dir.to_str().unwrap()).unwrap();
        assert!(st.scans.wait_idle(Duration::from_secs(60)));
    }
    st.with_store(|s| {
        let mut q = s.conn().prepare("SELECT hash FROM files ORDER BY file_id").unwrap();
        hashes = q.query_map([], |r| r.get::<_, Vec<u8>>(0)).unwrap().flatten().map(|h| <[u8; 32]>::try_from(h).unwrap()).collect();
        Ok(())
    })
    .unwrap();
    assert_eq!(hashes.len(), 2);
    st.gf.test_hold_folder_lock(true); // xếp cả hai rồi mới cho chạy: cùng một lô song song
    library_copy::queue(&st, &hashes, false).unwrap();
    st.gf.test_hold_folder_lock(false);
    wait("cả hai bản chép", || loc(&st, &hashes[0]).is_some() && loc(&st, &hashes[1]).is_some() && idle(&st));
    let (a, b) = (loc(&st, &hashes[0]).unwrap(), loc(&st, &hashes[1]).unwrap());
    assert_ne!(a, b, "không đè nhau");
    assert_eq!(st.with_store(|s| Ok(s.library_queue_stats()?)).unwrap(), Default::default());
    assert_eq!(std::fs::read_dir(a.parent().unwrap()).unwrap().flatten().filter(|e| !e.file_name().to_string_lossy().starts_with('.')).count(), 2);
}
