//! Báo cho app đang chạy: AI nào đang nối / đang gọi tool nào. Gửi và quên trên luồng riêng; app đóng thì bỏ.
//! Không bao giờ gửi tham số, ref hay tên font; tool không chờ và không lỗi vì kênh này.

use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, SyncSender, sync_channel};
use std::sync::{Arc, Mutex};

use crate::services::ai_presence::{BEAT, PresenceEvent, PresenceMsg};
use crate::services::ai_socket;

#[derive(Clone)]
pub struct Reporter {
    data: PathBuf,
    session: u64,
    client: Arc<Mutex<String>>,
    calls: Arc<AtomicU64>,
    bundle: Option<String>,
    tx: SyncSender<PresenceMsg>,
}

impl Reporter {
    pub fn start(data: PathBuf) -> Reporter {
        let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos() as u64).unwrap_or(0);
        let session = nanos ^ (u64::from(std::process::id()) << 40);
        let (tx, rx) = sync_channel(32);
        let r = Reporter { data, session, client: Arc::default(), calls: Arc::default(), bundle: crate::services::ai_icon::parent_bundle(), tx };
        let worker = r.clone_for_worker();
        let _ = std::thread::Builder::new().name("mcp-presence".into()).spawn(move || run(worker, rx));
        r
    }

    fn clone_for_worker(&self) -> (PathBuf, u64, Arc<Mutex<String>>, Option<String>) {
        (self.data.clone(), self.session, self.client.clone(), self.bundle.clone())
    }

    fn msg(&self, event: PresenceEvent, tool: Option<&str>, call: u64) -> PresenceMsg {
        let client = self.client.lock().unwrap_or_else(|e| e.into_inner()).clone();
        PresenceMsg { session: self.session, client, event, tool: tool.map(String::from), call, ok: None, bundle: self.bundle.clone() }
    }

    fn push(&self, m: PresenceMsg) {
        let _ = self.tx.try_send(m); // đầy thì bỏ
    }

    /// Sau `initialize`.
    pub fn hello(&self, client: &str) {
        *self.client.lock().unwrap_or_else(|e| e.into_inner()) = client.chars().take(120).collect();
        self.push(self.msg(PresenceEvent::Hello, None, 0));
    }

    pub fn call_start(&self, tool: &str) -> u64 {
        let call = self.calls.fetch_add(1, Ordering::Relaxed) + 1;
        self.push(self.msg(PresenceEvent::CallStart, Some(tool), call));
        call
    }

    pub fn call_end(&self, call: u64, ok: bool) {
        self.push(PresenceMsg { ok: Some(ok), ..self.msg(PresenceEvent::CallEnd, None, call) });
    }

    /// Khi stdin đóng: gửi thẳng vì tiến trình sắp thoát.
    pub fn bye(&self) {
        let _ = ai_socket::notify(&self.data, &self.msg(PresenceEvent::Bye, None, 0));
    }
}

fn run((data, session, client, bundle): (PathBuf, u64, Arc<Mutex<String>>, Option<String>), rx: Receiver<PresenceMsg>) {
    let mut greeted = false;
    loop {
        let m = match rx.recv_timeout(BEAT) {
            Ok(m) => m,
            Err(RecvTimeoutError::Timeout) if greeted => {
                let client = client.lock().unwrap_or_else(|e| e.into_inner()).clone();
                PresenceMsg { session, client, event: PresenceEvent::Beat, tool: None, call: 0, ok: None, bundle: bundle.clone() }
            }
            Err(RecvTimeoutError::Timeout) => continue,
            Err(RecvTimeoutError::Disconnected) => return,
        };
        greeted = true;
        let _ = ai_socket::notify(&data, &m);
    }
}
