//! Đọc, sao lưu và ghi file cấu hình. File có thể chứa token: không đưa nội dung vào log hay lỗi.
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_BYTES: u64 = 50 * 1024 * 1024;
const BACKUP_MARK: &str = ".fontatlas-backup-";
pub const KEEP_BACKUPS: usize = 3;

/// `Ok(None)`: chưa có file. `Err`: không đọc được, không phải file thường hoặc quá lớn.
pub fn read(path: &Path) -> io::Result<Option<Vec<u8>>> {
    let meta = match fs::metadata(path) {
        Ok(m) => m,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e),
    };
    if !meta.is_file() || meta.len() > MAX_BYTES {
        return Err(io::Error::other("unsupported config file"));
    }
    let mut out = Vec::new();
    File::open(path)?.take(MAX_BYTES + 1).read_to_end(&mut out)?;
    if out.len() as u64 > MAX_BYTES {
        return Err(io::Error::other("unsupported config file"));
    }
    Ok(Some(out))
}

/// Tạo file MỚI, đặt quyền trước khi ghi nội dung, fsync.
fn write_new(path: &Path, bytes: &[u8], perms: Option<&fs::Permissions>) -> io::Result<()> {
    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut opts, 0o600);
    let mut f = opts.open(path)?;
    let done = (|| {
        if let Some(p) = perms {
            f.set_permissions(p.clone())?;
        }
        f.write_all(bytes)?;
        f.sync_all()
    })();
    if done.is_err() {
        let _ = fs::remove_file(path);
    }
    done
}

/// File thật phía sau chuỗi symlink (kể cả link trỏ tới file chưa có).
fn link_target(path: &Path) -> io::Result<PathBuf> {
    let mut p = path.to_path_buf();
    for _ in 0..16 {
        match fs::symlink_metadata(&p) {
            Ok(m) if m.file_type().is_symlink() => {
                let to = fs::read_link(&p)?;
                p = if to.is_absolute() { to } else { p.parent().unwrap_or(Path::new("")).join(to) };
            }
            Ok(_) => return Ok(p),
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(p),
            Err(e) => return Err(e),
        }
    }
    Err(io::Error::other("too many symlinks"))
}

/// Ghi nguyên tử: file tạm cùng thư mục rồi `rename`. Symlink: ghi vào đích, không thay link. Giữ quyền cũ; file mới 0600.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let target = link_target(path)?;
    let dir = target.parent().ok_or_else(|| io::Error::other("no parent directory"))?;
    fs::create_dir_all(dir)?;
    let perms = match fs::metadata(&target) {
        Ok(m) => Some(m.permissions()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => None,
        Err(e) => return Err(e),
    };
    let name = target.file_name().unwrap_or_default().to_string_lossy();
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or_default();
    let tmp = dir.join(format!(".{name}.fontatlas-tmp-{}-{nanos}", std::process::id()));
    write_new(&tmp, bytes, perms.as_ref())?;
    fs::rename(&tmp, &target).inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })
}

/// `yyyyMMdd-HHmmss` (UTC).
pub fn stamp(unix_secs: u64) -> String {
    let (days, rest) = ((unix_secs / 86_400) as i64, unix_secs % 86_400);
    // ngày kể từ 1970-01-01 → lịch Gregory
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}{month:02}{day:02}-{:02}{:02}{:02}", rest / 3600, rest % 3600 / 60, rest % 60)
}

/// Đúng mẫu bản sao lưu của chính file `name`.
fn is_backup_of(name: &str, candidate: &str) -> bool {
    candidate.strip_prefix(name).and_then(|r| r.strip_prefix(BACKUP_MARK)).is_some_and(|s| {
        s.len() == 15 && s.bytes().enumerate().all(|(i, b)| if i == 8 { b == b'-' } else { b.is_ascii_digit() })
    })
}

/// Sao lưu `bytes` cạnh `path` (cùng quyền), chỉ giữ `KEEP_BACKUPS` bản mới nhất của đúng file này. Trùng nội dung bản mới
/// nhất thì dùng lại bản đó (vài lần CLI lỗi liên tiếp không đẩy mất bản gốc).
pub fn backup(path: &Path, bytes: &[u8]) -> io::Result<PathBuf> {
    let dir = path.parent().ok_or_else(|| io::Error::other("no parent directory"))?;
    let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let perms = fs::metadata(path)?.permissions();
    let mut secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or_default();
    // bản sao mới phải đứng sau mọi bản đã có, kể cả khi hai lần trong cùng một giây
    let mut existing: Vec<String> = fs::read_dir(dir)?
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| is_backup_of(&name, n))
        .collect();
    existing.sort();
    if let Some(last) = existing.last().map(|n| dir.join(n))
        && read(&last).is_ok_and(|b| b.as_deref() == Some(bytes))
    {
        return Ok(last);
    }
    let made = loop {
        let candidate = format!("{name}{BACKUP_MARK}{}", stamp(secs));
        if existing.last().is_none_or(|last| *last < candidate) {
            match write_new(&dir.join(&candidate), bytes, Some(&perms)) {
                Ok(()) => break candidate,
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
                Err(e) => return Err(e),
            }
        }
        secs += 1;
    };
    existing.push(made.clone());
    for old in existing.iter().take(existing.len().saturating_sub(KEEP_BACKUPS)) {
        let _ = fs::remove_file(dir.join(old));
    }
    Ok(dir.join(made))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stamp_formats_utc_calendar() {
        assert_eq!(stamp(0), "19700101-000000");
        assert_eq!(stamp(951_868_799), "20000229-235959");
        assert_eq!(stamp(1_796_083_200), "20261201-000000");
    }

    #[test]
    fn backup_pattern_is_exact() {
        assert!(is_backup_of("a.json", "a.json.fontatlas-backup-20261201-000000"));
        for other in ["a.json", "a.json.bak", "b.json.fontatlas-backup-20261201-000000", "a.json.fontatlas-backup-20261201-000000.mine", "a.json.fontatlas-backup-today"] {
            assert!(!is_backup_of("a.json", other), "{other}");
        }
    }
}
