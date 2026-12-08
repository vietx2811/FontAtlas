//! Hàng tải file xem trước Google Fonts: tối đa `SLOTS` lượt tải song song, gộp các yêu cầu cùng file thành MỘT lượt,
//! ưu tiên font đang rê, và huỷ được khi thẻ ra khỏi màn. Không có luồng riêng: luồng gọi tự tải khi tới lượt.

use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};

/// Số lượt tải song song tối đa.
pub const SLOTS: usize = fontatlas_gfonts::preview::CONCURRENCY;
/// Việc nạp trước (`Idle`) không chiếm hết chỗ: luôn chừa một chỗ cho thẻ đang hiện / đang rê.
const IDLE_SLOTS: usize = SLOTS - 1;
/// Số vé "huỷ trước khi tới" được nhớ (lệnh huỷ có thể chạy trước lệnh xin).
const EARLY_CANCELS: usize = 256;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Default)]
pub enum Priority {
    Idle,
    #[default]
    Visible,
    Urgent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    Done,
    Cancelled,
    Failed,
}

#[derive(Default)]
pub struct PreviewQueue {
    inner: Mutex<Inner>,
    changed: Condvar,
}

#[derive(Default)]
struct Inner {
    jobs: HashMap<String, Job>,
    results: HashMap<u64, Outcome>,
    early: VecDeque<String>,
    running: usize,
    seq: u64,
}

struct Job {
    waiters: Vec<Waiter>,
    running: bool,
    cancel: Arc<AtomicBool>,
    /// Lần xin gần nhất: cùng ưu tiên thì việc mới xin (đang hiện) làm trước.
    seq: u64,
}

struct Waiter {
    id: u64,
    ticket: Option<String>,
    prio: Priority,
}

impl Job {
    fn prio(&self) -> Priority {
        self.waiters.iter().map(|w| w.prio).max().unwrap_or(Priority::Idle)
    }
}

impl Inner {
    /// Tới lượt người này tải việc `key` chưa: còn chỗ, việc chưa ai tải, là việc đáng làm nhất, và người này đứng đầu việc đó.
    fn next_for(&self, key: &str, id: u64) -> bool {
        let Some(job) = self.jobs.get(key) else { return false };
        if job.running || job.waiters.first().map(|w| w.id) != Some(id) {
            return false;
        }
        let limit = if job.prio() == Priority::Idle { IDLE_SLOTS } else { SLOTS };
        if self.running >= limit {
            return false;
        }
        let best = self.jobs.iter().filter(|(_, j)| !j.running && !j.waiters.is_empty()).max_by_key(|(_, j)| (j.prio(), j.seq));
        best.is_some_and(|(k, _)| k == key)
    }

    fn finish(&mut self, key: &str, out: Outcome) {
        self.running -= 1;
        let Some(job) = self.jobs.get_mut(key) else { return };
        // người mới xin trong lúc lượt đã huỷ đang dọn: xếp hàng lại với cờ huỷ mới
        if out == Outcome::Cancelled && !job.waiters.is_empty() {
            job.running = false;
            job.cancel = Arc::default();
            return;
        }
        let job = self.jobs.remove(key).expect("vừa thấy");
        for w in job.waiters {
            self.results.insert(w.id, out);
        }
    }

    fn drop_waiters(&mut self, gone: impl Fn(&Waiter) -> bool) -> u32 {
        let mut ids = Vec::new();
        self.jobs.retain(|_, job| {
            job.waiters.retain(|w| {
                let out = gone(w);
                if out {
                    ids.push(w.id);
                }
                !out
            });
            if job.waiters.is_empty() {
                job.cancel.store(true, Ordering::SeqCst);
            }
            // việc đang tải giữ lại tới khi lượt tải trả về
            job.running || !job.waiters.is_empty()
        });
        for &id in &ids {
            self.results.insert(id, Outcome::Cancelled);
        }
        ids.len() as u32
    }
}

impl PreviewQueue {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Chờ tới lượt rồi gọi `fetch` (hoặc chờ lượt tải cùng `key` của người khác). `fetch` phải trả `Cancelled`
    /// sớm khi cờ được bật (chỉ bật khi không còn ai chờ file này).
    pub fn run(&self, key: &str, ticket: Option<&str>, prio: Priority, fetch: impl Fn(&AtomicBool) -> Outcome) -> Outcome {
        let mut g = self.lock();
        if let Some(i) = ticket.and_then(|t| g.early.iter().position(|e| e == t)) {
            g.early.remove(i);
            return Outcome::Cancelled;
        }
        g.seq += 1;
        let id = g.seq;
        let job = g.jobs.entry(key.to_string()).or_insert_with(|| Job { waiters: Vec::new(), running: false, cancel: Arc::default(), seq: id });
        job.seq = id;
        job.waiters.push(Waiter { id, ticket: ticket.map(str::to_string), prio });
        self.changed.notify_all();
        loop {
            if let Some(out) = g.results.remove(&id) {
                return out;
            }
            if g.next_for(key, id) {
                g.running += 1;
                let cancel = {
                    let job = g.jobs.get_mut(key).expect("việc vừa chọn");
                    job.running = true;
                    job.cancel.clone()
                };
                self.changed.notify_all();
                drop(g);
                // một lượt tải hỏng không được giữ chỗ mãi
                let out = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| fetch(&cancel))).unwrap_or(Outcome::Failed);
                g = self.lock();
                g.finish(key, out);
                self.changed.notify_all();
                continue;
            }
            g = self.changed.wait(g).unwrap_or_else(|e| e.into_inner());
        }
    }

    /// Bỏ các yêu cầu mang vé này; trả số yêu cầu đang chờ đã huỷ.
    pub fn cancel(&self, tickets: &[String]) -> u32 {
        let mut g = self.lock();
        let mut n = 0;
        for t in tickets {
            let found = g.drop_waiters(|w| w.ticket.as_deref() == Some(t));
            if found == 0 {
                if g.early.len() >= EARLY_CANCELS {
                    g.early.pop_front();
                }
                g.early.push_back(t.clone());
            }
            n += found;
        }
        self.changed.notify_all();
        n
    }

    /// Huỷ mọi yêu cầu (xoá cache).
    pub fn cancel_all(&self) {
        self.lock().drop_waiters(|_| true);
        self.changed.notify_all();
    }

    /// Đang có lượt tải hoặc đang xếp hàng.
    pub fn active(&self) -> bool {
        !self.lock().jobs.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    /// Cổng giữ các lượt tải giả cho tới khi test mở; ghi lại thứ tự bắt đầu và số chạy cùng lúc.
    #[derive(Default)]
    struct Net {
        q: PreviewQueue,
        open: (Mutex<std::collections::HashSet<String>>, Condvar),
        started: Mutex<Vec<String>>,
    }

    impl Net {
        fn fetch(&self, key: &str, cancel: &AtomicBool) -> Outcome {
            self.started.lock().unwrap().push(key.into());
            let mut open = self.open.0.lock().unwrap();
            while !open.remove(key) {
                if cancel.load(Ordering::SeqCst) {
                    return Outcome::Cancelled;
                }
                open = self.open.1.wait_timeout(open, Duration::from_millis(5)).unwrap().0;
            }
            Outcome::Done
        }
        fn release(&self, key: &str) {
            self.open.0.lock().unwrap().insert(key.into());
            self.open.1.notify_all();
        }
        fn started(&self) -> Vec<String> {
            self.started.lock().unwrap().clone()
        }
        fn waiters(&self) -> usize {
            self.q.lock().jobs.values().map(|j| j.waiters.len()).sum()
        }
    }

    fn until(what: &str, f: impl Fn() -> bool) {
        let t = Instant::now();
        while !f() {
            assert!(t.elapsed() < Duration::from_secs(5), "chờ quá lâu: {what}");
            std::thread::sleep(Duration::from_millis(2));
        }
    }

    /// Xin ở luồng khác; chờ tới khi yêu cầu đã vào hàng.
    fn ask(net: &Arc<Net>, key: &str, ticket: &str, prio: Priority) -> mpsc::Receiver<Outcome> {
        let before = net.waiters();
        let (tx, rx) = mpsc::channel();
        let (n, k, t) = (net.clone(), key.to_string(), ticket.to_string());
        std::thread::spawn(move || {
            let out = n.q.run(&k, Some(&t), prio, |c| n.fetch(&k, c));
            let _ = tx.send(out);
        });
        until("vào hàng", || net.waiters() > before);
        rx
    }

    fn got(rx: &mpsc::Receiver<Outcome>) -> Outcome {
        rx.recv_timeout(Duration::from_secs(5)).expect("không có kết quả")
    }

    #[test]
    fn at_most_four_downloads_run_at_once_and_none_waits_for_the_others() {
        let net = Arc::new(Net::default());
        let rx: Vec<_> = (0..6).map(|i| ask(&net, &format!("f{i}"), &format!("t{i}"), Priority::Visible)).collect();
        until("bốn lượt chạy", || net.started().len() == 4);
        std::thread::sleep(Duration::from_millis(30));
        assert_eq!(net.started(), ["f0", "f1", "f2", "f3"], "đúng bốn lượt song song, không phải một");
        net.release("f2");
        assert_eq!(got(&rx[2]), Outcome::Done);
        until("chỗ trống được dùng", || net.started().len() == 5);
        assert_eq!(net.started()[4], "f5", "cùng ưu tiên: yêu cầu mới làm trước");
        for k in ["f0", "f1", "f3", "f4", "f5"] {
            net.release(k);
        }
        for r in [0, 1, 3, 4, 5] {
            assert_eq!(got(&rx[r]), Outcome::Done);
        }
        assert!(!net.q.active());
    }

    #[test]
    fn requests_for_one_file_share_one_download() {
        let net = Arc::new(Net::default());
        let a = ask(&net, "x", "a", Priority::Visible);
        let b = ask(&net, "x", "b", Priority::Urgent);
        net.release("x");
        assert_eq!((got(&a), got(&b)), (Outcome::Done, Outcome::Done));
        assert_eq!(net.started(), ["x"]);
    }

    #[test]
    fn hovered_font_jumps_the_queue_and_prefetch_leaves_a_slot_free() {
        let net = Arc::new(Net::default());
        let _idle: Vec<_> = (0..4).map(|i| ask(&net, &format!("i{i}"), &format!("i{i}"), Priority::Idle)).collect();
        until("ba lượt nạp trước", || net.started().len() == 3);
        std::thread::sleep(Duration::from_millis(30));
        assert_eq!(net.started().len(), 3, "nạp trước chừa một chỗ");
        let _v = ask(&net, "seen", "v", Priority::Visible);
        until("thẻ đang hiện lấy chỗ chừa", || net.started().len() == 4);
        assert_eq!(net.started()[3], "seen");
        let _old = ask(&net, "other", "o", Priority::Visible);
        let _h = ask(&net, "hover", "h", Priority::Urgent);
        let _newer = ask(&net, "newer", "n", Priority::Visible);
        net.release("seen");
        until("lượt kế", || net.started().len() == 5);
        assert_eq!(net.started()[4], "hover");
        // nâng ưu tiên bằng cách xin lại cùng file
        let _boost = ask(&net, "other", "o2", Priority::Urgent);
        net.release("hover");
        until("lượt kế nữa", || net.started().len() == 6);
        assert_eq!(net.started()[5], "other");
    }

    #[test]
    fn cancelling_a_queued_card_means_it_is_never_downloaded() {
        let net = Arc::new(Net::default());
        let _busy: Vec<_> = (0..4).map(|i| ask(&net, &format!("b{i}"), &format!("b{i}"), Priority::Visible)).collect();
        until("đầy chỗ", || net.started().len() == 4);
        let gone = ask(&net, "gone", "g", Priority::Visible);
        assert_eq!(net.q.cancel(&["g".into()]), 1);
        assert_eq!(got(&gone), Outcome::Cancelled);
        net.release("b0");
        std::thread::sleep(Duration::from_millis(50));
        assert!(!net.started().contains(&"gone".to_string()));
    }

    #[test]
    fn a_running_download_stops_only_when_nobody_waits_for_it() {
        let net = Arc::new(Net::default());
        let a = ask(&net, "x", "a", Priority::Visible);
        let b = ask(&net, "x", "b", Priority::Visible);
        until("đang tải", || net.started().len() == 1);
        assert_eq!(net.q.cancel(&["b".into()]), 1);
        assert_eq!(got(&b), Outcome::Cancelled, "người huỷ được trả ngay");
        std::thread::sleep(Duration::from_millis(30));
        assert!(a.try_recv().is_err(), "còn người chờ thì tải tiếp");
        assert_eq!(net.q.cancel(&["a".into()]), 1);
        assert_eq!(got(&a), Outcome::Cancelled);
        until("hết việc", || !net.q.active());
    }

    #[test]
    fn asking_again_while_a_cancelled_download_winds_down_starts_it_again() {
        let q = Arc::new(PreviewQueue::default());
        let (started_tx, started) = mpsc::channel();
        let (go_tx, go) = mpsc::channel::<()>();
        let (tx, first) = mpsc::channel();
        let q1 = q.clone();
        let go = Mutex::new(go);
        std::thread::spawn(move || {
            let out = q1.run("x", Some("a"), Priority::Visible, |c| {
                let _ = started_tx.send(());
                let _ = go.lock().unwrap().recv(); // còn đang dọn dù đã bị huỷ
                if c.load(Ordering::SeqCst) { Outcome::Cancelled } else { Outcome::Done }
            });
            let _ = tx.send(out);
        });
        started.recv_timeout(Duration::from_secs(5)).unwrap();
        q.cancel(&["a".into()]);
        let (tx2, second) = mpsc::channel();
        let q2 = q.clone();
        std::thread::spawn(move || {
            let _ = tx2.send(q2.run("x", Some("b"), Priority::Visible, |c| {
                assert!(!c.load(Ordering::SeqCst), "lượt mới có cờ huỷ mới");
                Outcome::Done
            }));
        });
        until("người thứ hai vào hàng", || q.lock().jobs.get("x").is_some_and(|j| !j.waiters.is_empty()));
        go_tx.send(()).unwrap();
        assert_eq!(got(&first), Outcome::Cancelled);
        assert_eq!(got(&second), Outcome::Done);
    }

    #[test]
    fn a_cancel_that_arrives_before_its_request_still_counts() {
        let q = PreviewQueue::default();
        assert_eq!(q.cancel(&["late".into()]), 0);
        assert_eq!(q.run("x", Some("late"), Priority::Visible, |_| panic!("không được tải")), Outcome::Cancelled);
        assert_eq!(q.run("x", Some("late"), Priority::Visible, |_| Outcome::Done), Outcome::Done, "vé chỉ bị huỷ một lần");
    }

    #[test]
    fn failure_reaches_every_waiter_and_a_later_request_retries() {
        let q = PreviewQueue::default();
        assert_eq!(q.run("x", None, Priority::Visible, |_| Outcome::Failed), Outcome::Failed);
        assert_eq!(q.run("x", None, Priority::Visible, |_| Outcome::Done), Outcome::Done);
        assert!(!q.active());
    }
}
