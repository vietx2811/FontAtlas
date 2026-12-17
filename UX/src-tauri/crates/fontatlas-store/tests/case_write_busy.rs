//! Thêm font vào Pairing đọc rồi mới ghi: một kết nối khác ghi user.db xen giữa không được làm lượt này lỗi "database is locked".
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use fontatlas_store::{FaceKey, Store};

#[test]
fn adding_to_a_pairing_waits_for_other_writers_instead_of_failing() {
    let td = tempfile::tempdir().unwrap();
    let (mut s, _) = Store::open(td.path()).unwrap();
    let (mut other, _) = Store::open(td.path()).unwrap();
    let stop = Arc::new(AtomicBool::new(false));
    let stopped = stop.clone();
    let writer = std::thread::spawn(move || {
        let mut i = 0u32;
        while !stopped.load(Ordering::SeqCst) {
            i += 1;
            other.set_setting("ui.busy", &i.to_string()).unwrap();
        }
    });
    let result = (0..400u32).try_for_each(|i| s.add_to_latest_case(&[FaceKey { hash: [7; 32], face_index: i % 50 }], "added").map(|_| ()));
    stop.store(true, Ordering::SeqCst);
    writer.join().unwrap();
    result.unwrap();
}
