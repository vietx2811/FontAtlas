//! Kênh app ↔ `app --mcp` (spec MCP v2 §1): socket Unix trong thư mục dữ liệu, quyền 0600, không đi qua mạng. Một dòng JSON mỗi
//! yêu cầu, một dòng JSON mỗi phản hồi. App nghe; tiến trình MCP (chỉ đọc DB) gửi lệnh bật/tắt tới đây.
//! An toàn: chỉ nhận kết nối cùng uid (`getpeereid`); khi khởi động chỉ xoá socket CŨ nếu đúng là socket của chính ta và không ai trả lời.

use std::io::{BufRead, BufReader, Read, Write};
use std::os::unix::fs::{FileTypeExt, MetadataExt, PermissionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::os::fd::AsRawFd;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use super::ai_control::{self, AiOutcome, AiRequest, ShareRequest};
use super::ai_presence::{self, PresenceMsg};
use crate::state::AppState;

pub const SOCKET_FILE: &str = "mcp.sock";
/// `sockaddr_un.sun_path` của macOS dài 104 byte; chừa chỗ cho NUL.
const MAX_PATH_BYTES: usize = 100;
const MAX_LINE: usize = 64 * 1024;
const IO_TIMEOUT: Duration = Duration::from_secs(60);
/// Phía MCP chờ ngắn hơn: quá thời gian = app bận (khác "không chạy"), AI không nên thử lại ngay vì lệnh có thể vẫn đang chạy.
const CLIENT_WRITE_TIMEOUT: Duration = Duration::from_secs(5);
const CLIENT_READ_TIMEOUT: Duration = Duration::from_secs(25);
const NOTIFY_TIMEOUT: Duration = Duration::from_millis(200);

/// Socket mà tiến trình này đã mở (để chỉ xoá đúng của mình khi thoát; app thứ hai không bind được thì không đụng).
static OWNED: std::sync::Mutex<Vec<PathBuf>> = std::sync::Mutex::new(Vec::new());

/// Gọi lúc thoát app: xoá socket mình đã mở để MCP thấy ngay app không chạy.
pub fn stop(data: &Path) {
    let path = socket_path(data);
    if let Ok(mut g) = OWNED.lock()
        && let Some(i) = g.iter().position(|p| *p == path)
    {
        g.remove(i);
        let _ = std::fs::remove_file(&path);
    }
}

/// Thư mục dự phòng khi đường dẫn thư mục dữ liệu quá dài cho `sun_path`: cố định (không theo `$TMPDIR`, vì app AI và app có thể
/// khác môi trường), riêng từng người dùng, tên file theo băm của thư mục dữ liệu để nhiều thư mục dữ liệu không đụng nhau.
fn fallback_path(data: &Path) -> PathBuf {
    let h = blake3::hash(data.as_os_str().as_encoded_bytes()).to_hex();
    PathBuf::from(format!("/tmp/fontatlas-{}", euid())).join(format!("{}.sock", &h.as_str()[..16]))
}

/// Cả app và `app --mcp` tính cùng một đường từ thư mục dữ liệu.
pub fn socket_path(data: &Path) -> PathBuf {
    let p = data.join(SOCKET_FILE);
    if p.as_os_str().len() <= MAX_PATH_BYTES { p } else { fallback_path(data) }
}

/// Thư mục chứa socket phải của ta và đóng với người khác: thư mục dữ liệu không được ghi bởi nhóm/người khác; thư mục dự phòng
/// được tạo 0700 và kiểm bằng lstat (không theo symlink).
fn check_parent(path: &Path) -> std::io::Result<()> {
    let dir = path.parent().ok_or_else(|| std::io::Error::other("socket_no_parent"))?;
    let fallback = dir.parent() == Some(Path::new("/tmp")) && dir.file_name().is_some_and(|n| n.to_string_lossy().starts_with("fontatlas-"));
    if fallback && std::fs::symlink_metadata(dir).is_err() {
        std::fs::create_dir(dir)?;
        std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))?;
    }
    let m = std::fs::symlink_metadata(dir)?;
    if !m.file_type().is_dir() || m.uid() != euid() || m.mode() & 0o022 != 0 {
        return Err(std::io::Error::other("socket_dir_not_private"));
    }
    Ok(())
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
enum Wire {
    Ai { req: AiRequest },
    Share { req: ShareRequest },
    Presence { msg: PresenceMsg },
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Reply {
    ok: bool,
    code: Option<String>,
    outcome: Option<AiOutcome>,
}

fn euid() -> u32 {
    // SAFETY: hàm không tham số, không lỗi.
    unsafe { libc::geteuid() }
}

fn same_user(stream: &UnixStream) -> bool {
    let (mut uid, mut gid): (libc::uid_t, libc::gid_t) = (0, 0);
    // SAFETY: fd hợp lệ trong suốt lời gọi; con trỏ trỏ vào biến cục bộ.
    let r = unsafe { libc::getpeereid(stream.as_raw_fd(), &mut uid, &mut gid) };
    r == 0 && uid == euid()
}

/// Socket cũ còn sót: chỉ xoá khi đúng là socket của chính ta (không phải file/symlink khác) và không ai đang nghe.
fn clear_stale(path: &Path) -> std::io::Result<bool> {
    let meta = match std::fs::symlink_metadata(path) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(true),
        Err(e) => return Err(e),
    };
    if !meta.file_type().is_socket() || meta.uid() != euid() {
        return Ok(false); // không phải của ta: không đụng
    }
    match UnixStream::connect(path) {
        Ok(_) => return Ok(false), // một app khác đang chạy
        // chỉ "không ai nghe" mới chứng minh socket đã chết; lỗi khác (hàng đợi đầy, hết thời gian) = có thể đang sống
        Err(e) if e.kind() == std::io::ErrorKind::ConnectionRefused => {}
        Err(_) => return Ok(false),
    }
    std::fs::remove_file(path)?;
    Ok(true)
}

fn bind(path: &Path) -> std::io::Result<UnixListener> {
    if path.as_os_str().len() > MAX_PATH_BYTES {
        return Err(std::io::Error::other("socket_path_too_long"));
    }
    check_parent(path)?;
    if !clear_stale(path)? {
        return Err(std::io::Error::other("socket_in_use"));
    }
    // KHÔNG dùng umask: nó là của cả tiến trình, thư mục luồng khác tạo lúc đó sẽ mất quyền x và không vào được nữa.
    // Khoảng hở trước chmod vô hại: thư mục cha không cho người khác ghi (check_parent) và server từ chối uid khác (same_user).
    let l = UnixListener::bind(path)?;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))?;
    Ok(l)
}

fn serve_one(state: &Arc<AppState>, on_outcome: &(dyn Fn(&AiOutcome) + Send + Sync), stream: UnixStream) {
    if !same_user(&stream) {
        return;
    }
    let _ = stream.set_read_timeout(Some(IO_TIMEOUT));
    let _ = stream.set_write_timeout(Some(IO_TIMEOUT));
    let mut line = String::new();
    let mut reader = BufReader::new(&stream).take(MAX_LINE as u64);
    let reply = match reader.read_line(&mut line) {
        Ok(n) if n > 0 && line.ends_with('\n') => match serde_json::from_str::<Wire>(&line) {
            Ok(Wire::Ai { req }) => match ai_control::handle(state, req) {
                Ok(o) => {
                    on_outcome(&o);
                    Reply { ok: true, code: None, outcome: Some(o) }
                }
                Err(e) => Reply { ok: false, code: Some(e.code), outcome: None },
            },
            Ok(Wire::Share { req }) => match ai_control::share_record(state, req) {
                Ok(()) => Reply { ok: true, code: None, outcome: None },
                Err(e) => Reply { ok: false, code: Some(e.code), outcome: None },
            },
            Ok(Wire::Presence { msg }) => {
                ai_presence::receive(state, &msg);
                Reply { ok: true, code: None, outcome: None }
            }
            Err(_) => Reply { ok: false, code: Some("invalid_arg".into()), outcome: None },
        },
        _ => Reply { ok: false, code: Some("invalid_arg".into()), outcome: None },
    };
    let mut w = &stream;
    let _ = serde_json::to_writer(&mut w, &reply);
    let _ = w.write_all(b"\n");
}

/// Mở socket và nghe trên một luồng nền. `None` nếu không mở được (đường dẫn quá dài, cổng đã có app khác…): app vẫn chạy bình
/// thường, chỉ là AI không bật/tắt được (MCP báo `app_not_running`).
pub fn start(state: Arc<AppState>, on_outcome: impl Fn(&AiOutcome) + Send + Sync + 'static) -> Option<PathBuf> {
    let path = socket_path(&state.dirs.data);
    let listener = match bind(&path) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("fontatlas: ai socket: {e}");
            return None;
        }
    };
    if let Ok(mut g) = OWNED.lock() {
        g.push(path.clone());
    }
    let on_outcome: Arc<dyn Fn(&AiOutcome) + Send + Sync> = Arc::new(on_outcome);
    std::thread::Builder::new()
        .name("ai-socket".into())
        .spawn(move || {
            for conn in listener.incoming().flatten() {
                let (st, cb) = (state.clone(), on_outcome.clone());
                std::thread::spawn(move || serve_one(&st, cb.as_ref(), conn));
            }
        })
        .ok()?;
    Some(path)
}

/// Phía `app --mcp`: gửi một lệnh tới app đang chạy. Lỗi là mã: `app_not_running`, hoặc mã của lệnh (`ai_activate_disabled`, …).
pub fn send(data: &Path, req: AiRequest) -> Result<AiOutcome, String> {
    match roundtrip(data, &Wire::Ai { req })? {
        Some(o) => Ok(o),
        None => Err("internal".into()),
    }
}

/// Xin app kiểm công tắc + ghi nhật ký TRƯỚC khi MCP đọc/gửi đường dẫn hoặc file. Lỗi = mã; Ok = được gửi.
pub fn record_share(data: &Path, req: ShareRequest) -> Result<(), String> {
    roundtrip(data, &Wire::Share { req }).map(|_| ())
}

/// Tin trạng thái: chờ rất ngắn và nuốt mọi lỗi ở phía gọi. Vẫn đọc một dòng trả lời để app kịp kiểm uid trước khi ta đóng.
pub fn notify(data: &Path, msg: &PresenceMsg) -> Result<(), String> {
    exchange(data, &Wire::Presence { msg: msg.clone() }, NOTIFY_TIMEOUT, NOTIFY_TIMEOUT).map(|_| ())
}

fn roundtrip(data: &Path, wire: &Wire) -> Result<Option<AiOutcome>, String> {
    exchange(data, wire, CLIENT_READ_TIMEOUT, CLIENT_WRITE_TIMEOUT)
}

fn exchange(data: &Path, wire: &Wire, read: Duration, write: Duration) -> Result<Option<AiOutcome>, String> {
    let path = socket_path(data);
    // chỉ nối vào socket của chính ta
    match std::fs::symlink_metadata(&path) {
        Ok(m) if m.file_type().is_socket() && m.uid() == euid() => {}
        _ => return Err("app_not_running".into()),
    }
    let stream = UnixStream::connect(&path).map_err(|_| "app_not_running".to_string())?;
    let _ = stream.set_read_timeout(Some(read));
    let _ = stream.set_write_timeout(Some(write));
    let io_code = |e: std::io::Error| match e.kind() {
        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut => "app_busy".to_string(),
        _ => "app_not_running".to_string(),
    };
    let mut w = &stream;
    serde_json::to_writer(&mut w, wire).map_err(|_| "internal".to_string())?;
    w.write_all(b"\n").map_err(io_code)?;
    let mut line = String::new();
    BufReader::new(&stream).take(4 * MAX_LINE as u64).read_line(&mut line).map_err(io_code)?;
    let reply: Reply = serde_json::from_str(&line).map_err(|_| "internal".to_string())?;
    if reply.ok { Ok(reply.outcome) } else { Err(reply.code.unwrap_or_else(|| "internal".into())) }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Mở socket không được đổi quyền của file/thư mục mà luồng KHÁC đang tạo (umask là của cả tiến trình).
    #[test]
    fn binding_never_changes_the_mode_of_what_other_threads_create() {
        let tmp = tempfile::tempdir().unwrap();
        let sock = tmp.path().join("s.sock");
        let stop = std::sync::atomic::AtomicBool::new(false);
        std::thread::scope(|s| {
            s.spawn(|| {
                while !stop.load(std::sync::atomic::Ordering::Relaxed) {
                    drop(bind(&sock).unwrap());
                    std::fs::remove_file(&sock).unwrap();
                }
            });
            let bad = (0..3000).find_map(|i| {
                let d = tmp.path().join(format!("d{i}"));
                std::fs::create_dir(&d).unwrap();
                let mode = std::fs::metadata(&d).unwrap().mode() & 0o777;
                (mode & 0o700 != 0o700).then_some((i, mode))
            });
            stop.store(true, std::sync::atomic::Ordering::Relaxed);
            assert_eq!(bad, None, "(lượt, quyền) của thư mục bị tạo sai");
        });
        // vẫn chỉ chủ sở hữu đọc/ghi được socket
        let _l = bind(&sock).unwrap();
        assert_eq!(std::fs::symlink_metadata(&sock).unwrap().mode() & 0o777, 0o600);
    }
}
