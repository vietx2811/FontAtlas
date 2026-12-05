//! Trạng thái AI đang nối/đang gọi, nhận từ `app --mcp` qua `mcp.sock`. Giữ trong bộ nhớ; chỉ "lần dùng gần nhất" lưu ở setting.
//! `clientInfo` do client tự khai: chỉ để hiển thị, không dùng cho quyền nào.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::dto::ai_presence::{AiClientDto, AiClientKindDto, AiPresenceDto};
use crate::state::AppState;

pub const SETTING_SEEN: &str = "ai_mcp_seen";
/// Nhịp tim của tiến trình MCP, và thời gian im lặng thì coi là đã đóng.
pub const BEAT: Duration = Duration::from_secs(15);
const SESSION_TTL: Duration = Duration::from_secs(40);
/// Mất tin "gọi xong" thì tự hết bận.
const CALL_TTL: Duration = Duration::from_secs(30);
/// Đa số tool xong trong vài ms: giữ "bận" đủ lâu để nhịp phát (250 ms) thấy được.
const BUSY_HOLD: Duration = Duration::from_millis(500);
const MAX_SESSIONS: usize = 16;
const MAX_CALLS: usize = 32;
const MAX_SEEN: usize = 16;
const TICK: Duration = Duration::from_millis(250);
const SAVE_EVERY: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PresenceEvent {
    Hello,
    Beat,
    CallStart,
    CallEnd,
    Bye,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PresenceMsg {
    /// Ngẫu nhiên mỗi tiến trình MCP.
    pub session: u64,
    pub client: String,
    pub event: PresenceEvent,
    #[serde(default)]
    pub tool: Option<String>,
    /// Số thứ tự lượt gọi trong phiên (để các lượt song song không đè nhau).
    #[serde(default)]
    pub call: u64,
    /// Chỉ ở `CallEnd`.
    #[serde(default)]
    pub ok: Option<bool>,
    /// Bundle id của app đã mở tiến trình MCP (chỉ trong `ai_icon::KNOWN_BUNDLES`).
    #[serde(default)]
    pub bundle: Option<String>,
}

/// Chỉ chuỗi đã thấy thật trên máy mới được ánh xạ; còn lại là `Other` kèm tên client tự khai.
fn kind_of(client: &str) -> AiClientKindDto {
    if client.eq_ignore_ascii_case("claude-code") { AiClientKindDto::ClaudeCode } else { AiClientKindDto::Other }
}

fn label(kind: AiClientKindDto, cleaned: &str) -> String {
    match kind {
        AiClientKindDto::ClaudeDesktop => "Claude".into(),
        AiClientKindDto::ClaudeCode => "Claude Code".into(),
        AiClientKindDto::Codex => "Codex".into(),
        AiClientKindDto::Chatgpt => "ChatGPT".into(),
        AiClientKindDto::Cursor => "Cursor".into(),
        AiClientKindDto::Vscode => "VS Code".into(),
        AiClientKindDto::Other => cleaned.to_string(),
    }
}

struct Session {
    kind: AiClientKindDto,
    name: String,
    heard: Instant,
    calls: HashMap<u64, Instant>,
    hold_until: Option<Instant>,
    bundle: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Seen {
    kind: AiClientKindDto,
    name: String,
    tool: String,
    at: i64,
    #[serde(default)]
    ok: Option<bool>,
    #[serde(skip)]
    calls: u32,
    /// Nhớ để mục "đã dùng" vẫn có icon khi app AI đã đóng.
    #[serde(default)]
    bundle: Option<String>,
}

#[derive(Default)]
pub struct Registry {
    sessions: HashMap<u64, Session>,
    seen: Vec<Seen>,
    loaded: bool,
    dirty: bool,
}

impl Registry {
    /// `tool` đã được người gọi kiểm là tool có thật.
    fn apply(&mut self, msg: &PresenceMsg, tool: Option<&str>, now: Instant, epoch: i64) {
        if msg.event == PresenceEvent::Bye {
            self.sessions.remove(&msg.session);
            return;
        }
        let cleaned = super::ai_control::clean_app(&msg.client);
        let kind = kind_of(&cleaned);
        let name = label(kind, &cleaned);
        if !self.sessions.contains_key(&msg.session)
            && self.sessions.len() >= MAX_SESSIONS
            && let Some(old) = self.sessions.iter().min_by_key(|(_, s)| s.heard).map(|(k, _)| *k)
        {
            self.sessions.remove(&old);
        }
        let s = self.sessions.entry(msg.session).or_insert_with(|| Session { kind, name: name.clone(), heard: now, calls: HashMap::new(), hold_until: None, bundle: None });
        s.heard = now;
        if let Some(b) = msg.bundle.as_ref().filter(|b| super::ai_icon::KNOWN_BUNDLES.contains(&b.as_str())) {
            s.bundle = Some(b.clone());
        }
        let bundle = s.bundle.clone();
        (s.kind, s.name) = (kind, name.clone());
        match msg.event {
            PresenceEvent::CallStart => {
                if s.calls.len() < MAX_CALLS {
                    s.calls.insert(msg.call, now);
                }
                s.hold_until = Some(now + BUSY_HOLD);
                if let Some(tool) = tool {
                    let calls = self.seen.iter().find(|e| e.kind == kind && e.name == name).map_or(0, |e| e.calls);
                    self.seen.retain(|e| !(e.kind == kind && e.name == name));
                    self.seen.insert(0, Seen { kind, name, tool: tool.to_string(), at: epoch, ok: None, calls: calls.saturating_add(1), bundle });
                    self.seen.truncate(MAX_SEEN);
                    self.dirty = true;
                }
            }
            PresenceEvent::CallEnd => {
                s.calls.remove(&msg.call);
                if let Some(e) = self.seen.iter_mut().find(|e| e.kind == kind && e.name == name) {
                    e.ok = msg.ok;
                    self.dirty = true;
                }
            }
            _ => {}
        }
    }

    fn snapshot(&mut self, now: Instant) -> AiPresenceDto {
        self.sessions.retain(|_, s| now.saturating_duration_since(s.heard) < SESSION_TTL);
        for s in self.sessions.values_mut() {
            s.calls.retain(|_, at| now.saturating_duration_since(*at) < CALL_TTL);
        }
        let mut clients: Vec<AiClientDto> = self
            .seen
            .iter()
            .map(|e| AiClientDto { kind: e.kind, name: e.name.clone(), open: false, busy: false, calls: e.calls, last_tool: Some(e.tool.clone()), last_ok: e.ok, last_used_at: Some(e.at), icon_png: icon(e.bundle.as_deref(), e.kind) })
            .collect();
        let mut live: Vec<&Session> = self.sessions.values().collect();
        live.sort_by(|a, b| a.name.cmp(&b.name));
        for s in live {
            let busy = !s.calls.is_empty() || s.hold_until.is_some_and(|t| now < t);
            match clients.iter_mut().find(|c| c.kind == s.kind && c.name == s.name) {
                Some(c) => {
                    c.open = true;
                    if c.icon_png.is_none() {
                        c.icon_png = icon(s.bundle.as_deref(), s.kind);
                    }
                    c.busy |= busy;
                }
                None => clients.push(AiClientDto { kind: s.kind, name: s.name.clone(), open: true, busy, calls: 0, last_tool: None, last_ok: None, last_used_at: None, icon_png: icon(s.bundle.as_deref(), s.kind) }),
            }
        }
        // đang mở trước, rồi mới dùng nhất
        clients.sort_by(|a, b| (b.open, b.last_used_at, &a.name).cmp(&(a.open, a.last_used_at, &b.name)));
        AiPresenceDto { busy: clients.iter().any(|c| c.busy), clients }
    }

    fn load(&mut self, state: &AppState) {
        if self.loaded {
            return;
        }
        if let Ok(v) = state.with_store(|s| Ok(s.setting(SETTING_SEEN)?)) {
            let stored: Vec<Seen> = v.and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default();
            for e in stored {
                if self.seen.len() < MAX_SEEN && !self.seen.iter().any(|x| x.kind == e.kind && x.name == e.name) {
                    self.seen.push(e);
                }
            }
            self.loaded = true;
        }
    }

    fn save(&mut self, state: &AppState) {
        // chưa đọc được bản cũ thì không đè
        if !self.dirty || !self.loaded {
            return;
        }
        let Ok(json) = serde_json::to_string(&self.seen) else { return };
        if state.with_store(|s| Ok(s.set_setting(SETTING_SEEN, &json)?)).is_ok() {
            self.dirty = false;
        }
    }
}

/// `claude_code` chạy trong terminal/trình soạn thảo: không mượn icon của app chứa nó.
fn icon(parent: Option<&str>, kind: AiClientKindDto) -> Option<String> {
    if kind == AiClientKindDto::ClaudeCode {
        return None;
    }
    super::ai_icon::bundle_of_kind(kind).or(parent).and_then(super::ai_icon::icon_for)
}

pub type Presence = Mutex<Registry>;

fn lock(state: &AppState) -> std::sync::MutexGuard<'_, Registry> {
    state.ai_presence.lock().unwrap_or_else(|e| e.into_inner())
}

/// Một tin từ socket.
pub fn receive(state: &AppState, msg: &PresenceMsg) {
    let tool = msg.tool.as_deref().filter(|t| crate::mcp::is_tool(t));
    let epoch = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
    let mut r = lock(state);
    r.load(state);
    r.apply(msg, tool, Instant::now(), epoch);
}

/// Lệnh `ai_presence`.
pub fn snapshot(state: &AppState) -> AiPresenceDto {
    let mut r = lock(state);
    r.load(state);
    r.snapshot(Instant::now())
}

/// Luồng nền: phát ảnh chụp khi đổi (tối đa 4 lần/giây) và lưu "lần dùng gần nhất" thưa.
pub fn watch(state: Arc<AppState>, emit: impl Fn(AiPresenceDto) + Send + 'static) {
    let _ = std::thread::Builder::new().name("ai-presence".into()).spawn(move || {
        let mut last = AiPresenceDto { busy: false, clients: Vec::new() };
        let mut saved: Option<Instant> = None;
        loop {
            std::thread::sleep(TICK);
            let now = {
                let mut r = lock(&state);
                // chưa có AI nào thì không đụng DB
                if saved.is_none_or(|t| t.elapsed() >= SAVE_EVERY) && r.dirty {
                    r.save(&state);
                    saved = Some(Instant::now());
                }
                r.snapshot(Instant::now())
            };
            if now != last {
                emit(now.clone());
                last = now;
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn msg(session: u64, client: &str, event: PresenceEvent, call: u64) -> PresenceMsg {
        PresenceMsg { session, client: client.into(), event, tool: None, call, ok: None, bundle: None }
    }

    #[test]
    fn open_busy_and_expiry() {
        let mut r = Registry::default();
        let t = Instant::now();
        r.apply(&msg(1, "claude-code", PresenceEvent::Hello, 0), None, t, 100);
        let s = r.snapshot(t);
        assert_eq!((s.busy, s.clients[0].kind, s.clients[0].open, s.clients[0].last_used_at), (false, AiClientKindDto::ClaudeCode, true, None));

        r.apply(&msg(1, "claude-code", PresenceEvent::CallStart, 1), Some("search_fonts"), t, 101);
        r.apply(&msg(1, "claude-code", PresenceEvent::CallEnd, 1), None, t, 101);
        let c = r.snapshot(t).clients[0].clone();
        assert_eq!((c.calls, c.last_tool.as_deref(), c.last_ok), (1, Some("search_fonts"), None));
        r.apply(&PresenceMsg { ok: Some(false), ..msg(1, "claude-code", PresenceEvent::CallEnd, 1) }, None, t, 101);
        assert_eq!(r.snapshot(t).clients[0].last_ok, Some(false));
        // xong ngay vẫn còn "bận" trong khoảng giữ
        assert!(r.snapshot(t + Duration::from_millis(100)).busy);
        assert!(!r.snapshot(t + BUSY_HOLD).busy);

        // mất CallEnd và im lặng
        r.apply(&msg(1, "claude-code", PresenceEvent::CallStart, 2), Some("get_font"), t, 102);
        assert!(r.snapshot(t + Duration::from_secs(5)).busy);
        let s = r.snapshot(t + SESSION_TTL);
        assert_eq!((s.busy, s.clients[0].open, s.clients[0].last_tool.as_deref(), s.clients[0].last_used_at), (false, false, Some("get_font"), Some(102)));
    }

    #[test]
    fn parallel_calls_two_sessions_and_bye() {
        let mut r = Registry::default();
        let t = Instant::now();
        let later = t + Duration::from_secs(2);
        for c in [1, 2] {
            r.apply(&msg(1, "Some Client", PresenceEvent::CallStart, c), None, t, 1);
        }
        r.apply(&msg(2, "Some Client", PresenceEvent::Hello, 0), None, t, 1);
        r.apply(&msg(1, "Some Client", PresenceEvent::CallEnd, 1), None, t, 1);
        let s = r.snapshot(later);
        assert_eq!((s.clients.len(), s.busy, s.clients[0].kind, s.clients[0].name.as_str()), (1, true, AiClientKindDto::Other, "Some Client"));
        r.apply(&msg(1, "Some Client", PresenceEvent::Bye, 0), None, t, 1);
        let s = r.snapshot(later);
        assert_eq!((s.busy, s.clients[0].open), (false, true), "phiên 2 còn mở");
    }

    #[test]
    fn limits_and_cleaning() {
        let mut r = Registry::default();
        let t = Instant::now();
        for i in 0..40 {
            r.apply(&msg(i, &format!("c{i}\u{202E}{}", "x".repeat(80)), PresenceEvent::CallStart, 0), Some("get_font"), t + Duration::from_millis(i), i as i64);
        }
        let s = r.snapshot(t + Duration::from_millis(40));
        assert_eq!(r.sessions.len(), MAX_SESSIONS);
        assert_eq!(r.seen.len(), MAX_SEEN);
        assert!(s.clients.iter().all(|c| c.name.chars().count() <= 40 && !c.name.contains('\u{202E}')));
    }
}
