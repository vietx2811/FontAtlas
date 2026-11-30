//! Phát hiện process Font Atlas KHÁC đang chạy (chỉ đọc danh sách process; không bao giờ kill/đụng tới chúng).
//! Dùng để bỏ qua dọn đăng ký session mồ côi khi có hai instance cùng chạy (đăng ký session là của cả phiên đăng nhập).
//! So khớp theo tên file thực thi của chính mình: tên chung chung (vd. "app" ở bản debug) chỉ làm ta bỏ qua dọn, an toàn hơn là gỡ nhầm.
use std::path::{Path, PathBuf};

/// Thuần: có process nào khác (pid khác, cùng tên file thực thi) trong danh sách không. Process CON của chính mình (ppid == pid của ta, vd. probe
/// font-request chạy lại `current_exe`) không tính là instance khác; server `app --mcp` (AI app giữ sống lâu, chỉ đọc, không đăng ký font)
/// cũng không.
pub fn other_in(own_pid: u32, own_exe: &Path, procs: impl IntoIterator<Item = (u32, u32, PathBuf)>, is_mcp: &dyn Fn(u32) -> bool) -> bool {
    let Some(name) = own_exe.file_name() else { return false };
    procs.into_iter().any(|(pid, ppid, p)| pid != own_pid && ppid != own_pid && p.file_name() == Some(name) && !is_mcp(pid))
}

/// Tham số dòng lệnh trong bộ đệm `KERN_PROCARGS2`: `argc` (i32), đường dẫn thực thi, các `\0` đệm, rồi `argc` chuỗi kết thúc `\0`
/// (phần sau là biến môi trường, không đọc).
fn args_of_procargs(buf: &[u8]) -> Vec<&[u8]> {
    let Some((head, rest)) = buf.split_first_chunk::<4>() else { return vec![] };
    let argc = i32::from_ne_bytes(*head).max(0) as usize;
    let Some(exe_end) = rest.iter().position(|b| *b == 0) else { return vec![] };
    let rest = &rest[exe_end..];
    let Some(start) = rest.iter().position(|b| *b != 0) else { return vec![] };
    rest[start..].split(|b| *b == 0).take(argc).collect()
}

/// Process này có đang chạy chế độ `--mcp` không. Không đọc được tham số → coi là không (an toàn: chỉ làm GUI bỏ qua dọn).
#[cfg(target_os = "macos")]
pub fn is_mcp_process(pid: u32) -> bool {
    let mut mib = [libc::CTL_KERN, libc::KERN_PROCARGS2, pid as libc::c_int];
    let mut len: libc::size_t = 0;
    // SAFETY: sysctl chỉ đọc; gọi lần đầu lấy kích thước, lần hai ghi vào bộ đệm đúng kích thước đó.
    unsafe {
        if libc::sysctl(mib.as_mut_ptr(), 3, std::ptr::null_mut(), &mut len, std::ptr::null_mut(), 0) != 0 || len == 0 {
            return false;
        }
        let mut buf = vec![0u8; len];
        if libc::sysctl(mib.as_mut_ptr(), 3, buf.as_mut_ptr().cast(), &mut len, std::ptr::null_mut(), 0) != 0 {
            return false;
        }
        buf.truncate(len);
        args_of_procargs(&buf).iter().skip(1).any(|a| *a == crate::mcp::MCP_FLAG.as_bytes())
    }
}

#[cfg(not(target_os = "macos"))]
pub fn is_mcp_process(_pid: u32) -> bool {
    false
}

#[cfg(target_os = "macos")]
fn processes() -> Vec<(u32, u32, PathBuf)> {
    use std::ffi::OsStr;
    use std::os::unix::ffi::OsStrExt;
    // SAFETY: gọi libproc với bộ đệm do ta cấp đúng kích thước; kết quả chỉ đọc.
    unsafe {
        let n = libc::proc_listallpids(std::ptr::null_mut(), 0);
        if n <= 0 {
            return vec![];
        }
        let mut pids = vec![0 as libc::pid_t; n as usize + 64];
        let got = libc::proc_listallpids(pids.as_mut_ptr().cast(), (pids.len() * std::mem::size_of::<libc::pid_t>()) as libc::c_int);
        if got <= 0 {
            return vec![];
        }
        let mut out = vec![];
        for &pid in pids.iter().take(got as usize).filter(|p| **p > 0) {
            let mut buf = vec![0u8; 4096];
            let len = libc::proc_pidpath(pid, buf.as_mut_ptr().cast(), buf.len() as u32);
            if len > 0 {
                let mut info: libc::proc_bsdinfo = std::mem::zeroed();
                let sz = std::mem::size_of::<libc::proc_bsdinfo>() as libc::c_int;
                let ppid = if libc::proc_pidinfo(pid, libc::PROC_PIDTBSDINFO, 0, (&raw mut info).cast(), sz) == sz { info.pbi_ppid } else { 0 };
                out.push((pid as u32, ppid, PathBuf::from(OsStr::from_bytes(&buf[..len as usize]))));
            }
        }
        out
    }
}

#[cfg(not(target_os = "macos"))]
fn processes() -> Vec<(u32, u32, PathBuf)> {
    vec![]
}

/// Có Font Atlas khác đang chạy không. Không đọc được (không lấy được đường file của mình) → coi là không.
pub fn another_running() -> bool {
    let Ok(exe) = std::env::current_exe() else { return false };
    other_in(std::process::id(), &exe, processes(), &is_mcp_process)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(s: &str) -> PathBuf {
        PathBuf::from(s)
    }

    fn none(_: u32) -> bool {
        false
    }

    #[test]
    fn an_mcp_server_process_is_not_another_instance() {
        let me = p("/Applications/Font Atlas.app/Contents/MacOS/app");
        let mcp = |pid: u32| pid == 11 || pid == 12;
        assert!(!other_in(10, &me, [(10, 1, me.clone()), (11, 900, me.clone()), (12, 901, me.clone())], &mcp));
        assert!(other_in(10, &me, [(10, 1, me.clone()), (11, 900, me.clone()), (13, 1, me.clone())], &mcp), "GUI thứ hai vẫn tính");
    }

    #[test]
    fn procargs_buffer_yields_only_the_arguments() {
        let mut buf = 2i32.to_ne_bytes().to_vec();
        buf.extend_from_slice(b"/x/app\0\0\0\0/x/app\0--mcp\0HOME=/nowhere\0--mcp-not-an-arg\0");
        assert_eq!(args_of_procargs(&buf), vec![&b"/x/app"[..], b"--mcp"]);
        assert!(args_of_procargs(b"").is_empty() && args_of_procargs(&3i32.to_ne_bytes()).is_empty());
    }

    #[test]
    fn same_name_other_pid_is_another_instance() {
        let me = p("/Applications/Font Atlas.app/Contents/MacOS/Font Atlas");
        assert!(other_in(10, &me, [(10, 1, me.clone()), (11, 1, p("/Volumes/X/Font Atlas.app/Contents/MacOS/Font Atlas"))], &none));
    }

    #[test]
    fn my_own_child_process_is_not_another_instance() {
        // probe font-request: current_exe chạy lại với PROBE_FLAG, ppid = pid của ta
        let me = p("/a/Font Atlas");
        assert!(!other_in(10, &me, [(10, 1, me.clone()), (50, 10, me.clone())], &none));
        assert!(other_in(10, &me, [(10, 1, me.clone()), (50, 10, me.clone()), (60, 1, me.clone())], &none));
    }

    #[test]
    fn only_myself_or_other_names_is_not() {
        let me = p("/a/Font Atlas");
        assert!(!other_in(10, &me, [(10, 1, me.clone()), (12, 1, p("/usr/bin/zsh")), (13, 1, p("/Applications/Adobe Illustrator 2027/Adobe Illustrator"))], &none));
        assert!(!other_in(10, &me, [], &none));
    }

    #[test]
    fn real_process_list_includes_me_but_no_other_unless_another_runs() {
        // không khẳng định "không có instance khác" (máy QA có thể chạy nhiều bản); chỉ kiểm hàm không panic và thấy chính mình
        if cfg!(target_os = "macos") {
            let me = std::process::id();
            assert!(processes().iter().any(|(pid, _, _)| *pid == me));
        }
        let _ = another_running();
    }
}
