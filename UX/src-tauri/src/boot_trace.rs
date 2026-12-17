//! Mốc thời gian lúc mở app (chẩn đoán khởi động chậm). Mỗi dòng nhật ký: `boot +<ms từ lúc vào run()> <mốc> [<ms của bước>]`.
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Instant;

static START: OnceLock<Instant> = OnceLock::new();
/// Chỉ ghi vài lệnh đầu của giao diện.
const FIRST_IPC: u32 = 16;

fn since_start() -> u128 {
    START.get_or_init(Instant::now).elapsed().as_millis()
}

pub fn start() {
    since_start();
}

pub fn mark(name: &str) {
    log::info!("boot +{}ms {name}", since_start());
}

/// Chạy một bước và ghi thời gian của nó.
pub fn step<T>(name: &str, f: impl FnOnce() -> T) -> T {
    let t = Instant::now();
    let r = f();
    done(name, t);
    r
}

pub fn done(name: &str, started: Instant) {
    log::info!("boot +{}ms {name} {}ms", since_start(), started.elapsed().as_millis());
}

pub fn ipc(command: &str) {
    static SEEN: AtomicU32 = AtomicU32::new(0);
    if SEEN.load(Ordering::Relaxed) < FIRST_IPC && SEEN.fetch_add(1, Ordering::Relaxed) < FIRST_IPC {
        mark(&format!("ipc {command}"));
    }
}
