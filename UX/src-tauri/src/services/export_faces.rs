//! Xuất font ra thư mục người dùng chọn: CHÉP (không bao giờ di chuyển), mỗi hash một file, trùng tên thêm " (2)".
//! Không tự tải font cloud, không chép font Adobe, không bao giờ ghi vào thư mục font của hệ thống/người dùng.
use std::collections::HashSet;
use std::fs::OpenOptions;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use fontatlas_store::FaceKey;

use crate::dto::export::*;
use crate::dto::library::FaceKeyDto;
use crate::dto::tasks::{TaskOutcome, TaskState};
use crate::error::CmdError;
use crate::services::tasks::{TaskGuard, TaskSpec};
use crate::state::AppState;

/// Từ số font này trở lên mới hiện một việc "task.export" trên khay.
pub const TASK_MIN: usize = 8;
const ZIP_NAME: &str = "FontAtlas Fonts";
const ZIP_NAME_MAX: usize = 120;

/// Tên file zip an toàn từ tên người dùng: bỏ `/ \ : \0`, ký tự điều khiển và "..", bỏ dấu chấm/khoảng trắng ở đầu và cuối,
/// cắt ~120 byte (không cắt giữa ký tự UTF-8); rỗng sau khi lọc → "FontAtlas Fonts". Không gồm đuôi `.zip`.
pub fn sanitize_zip_name(raw: Option<&str>) -> String {
    let Some(raw) = raw else { return ZIP_NAME.to_string() };
    let mut s: String = raw.chars().filter(|c| !c.is_control() && !matches!(c, '/' | '\\' | ':' | '\0')).collect();
    while s.contains("..") {
        s = s.replace("..", "");
    }
    let trim = |x: &str| x.trim_matches(|c: char| c == '.' || c.is_whitespace()).to_string();
    let mut s = trim(&s);
    if s.len() > ZIP_NAME_MAX {
        let mut end = ZIP_NAME_MAX;
        while !s.is_char_boundary(end) {
            end -= 1;
        }
        s.truncate(end);
        s = trim(&s);
    }
    if s.is_empty() { ZIP_NAME.to_string() } else { s }
}

/// Thư mục font: không bao giờ là đích xuất.
fn protected_dirs() -> Vec<PathBuf> {
    let mut v = vec![PathBuf::from("/Library/Fonts"), PathBuf::from("/System/Library/Fonts")];
    if let Some(h) = std::env::var_os("HOME") {
        v.push(Path::new(&h).join("Library/Fonts"));
    }
    v.into_iter().map(|p| std::fs::canonicalize(&p).unwrap_or(p)).collect()
}

fn check_dest(dest: &str) -> Result<PathBuf, CmdError> {
    let p = std::fs::canonicalize(dest).map_err(|_| CmdError::invalid_arg("thư mục đích không tồn tại"))?;
    if !p.is_dir() {
        return Err(CmdError::invalid_arg("đích phải là thư mục"));
    }
    if protected_dirs().iter().any(|d| p.starts_with(d)) {
        return Err(CmdError::new("export_dest_protected", "không xuất vào thư mục font của hệ thống hoặc người dùng"));
    }
    Ok(p)
}

/// `name.ttf` → `name (2).ttf`, `name (3).ttf`… cho tới khi `taken(candidate)` sai.
fn unique_name(name: &str, taken: &dyn Fn(&str) -> bool) -> String {
    if !taken(name) {
        return name.to_string();
    }
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    (2..)
        .map(|n| format!("{stem} ({n}){ext}"))
        .find(|c| !taken(c))
        .expect("vô hạn")
}

fn crc32(data: &[u8]) -> u32 {
    let mut table = [0u32; 256];
    for (i, t) in table.iter_mut().enumerate() {
        let mut c = i as u32;
        for _ in 0..8 {
            c = if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 };
        }
        *t = c;
    }
    !data.iter().fold(!0u32, |c, b| table[((c ^ *b as u32) & 0xFF) as usize] ^ (c >> 8))
}

/// Ghi zip "stored" (không nén), không zip64: ≤ 65 535 mục, mỗi file và tổng < 4 GiB.
struct ZipOut<W: Write> {
    w: W,
    pos: u64,
    entries: Vec<(String, u32, u32, u32)>, // tên, crc, size, offset
}

impl<W: Write> ZipOut<W> {
    fn new(w: W) -> Self {
        ZipOut { w, pos: 0, entries: Vec::new() }
    }
    fn put(&mut self, b: &[u8]) -> std::io::Result<()> {
        self.w.write_all(b)?;
        self.pos += b.len() as u64;
        Ok(())
    }
    fn add(&mut self, name: &str, data: &[u8]) -> std::io::Result<()> {
        if data.len() as u64 >= u32::MAX as u64 / 2 || self.pos + data.len() as u64 >= u32::MAX as u64 - (1 << 20) || self.entries.len() >= 65_000 {
            return Err(std::io::Error::other("zip quá lớn"));
        }
        let crc = crc32(data);
        let off = self.pos as u32;
        let n = name.as_bytes();
        let mut h = Vec::with_capacity(30 + n.len());
        h.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
        h.extend_from_slice(&[20, 0, 0, 0x08, 0, 0, 0, 0, 0x21, 0]); // version, flags (UTF-8), method 0, time, date 1980-01-01
        h.extend_from_slice(&crc.to_le_bytes());
        h.extend_from_slice(&(data.len() as u32).to_le_bytes());
        h.extend_from_slice(&(data.len() as u32).to_le_bytes());
        h.extend_from_slice(&(n.len() as u16).to_le_bytes());
        h.extend_from_slice(&0u16.to_le_bytes());
        h.extend_from_slice(n);
        self.put(&h)?;
        self.put(data)?;
        self.entries.push((name.to_string(), crc, data.len() as u32, off));
        Ok(())
    }
    fn finish(mut self) -> std::io::Result<W> {
        let start = self.pos as u32;
        let entries = std::mem::take(&mut self.entries);
        for (name, crc, size, off) in &entries {
            let n = name.as_bytes();
            let mut h = Vec::with_capacity(46 + n.len());
            h.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
            h.extend_from_slice(&[20, 0, 20, 0, 0, 0x08, 0, 0, 0, 0, 0x21, 0]);
            h.extend_from_slice(&crc.to_le_bytes());
            h.extend_from_slice(&size.to_le_bytes());
            h.extend_from_slice(&size.to_le_bytes());
            h.extend_from_slice(&(n.len() as u16).to_le_bytes());
            h.extend_from_slice(&[0u8; 12]); // extra, comment, disk, thuộc tính trong + ngoài
            h.extend_from_slice(&off.to_le_bytes());
            h.extend_from_slice(n);
            self.put(&h)?;
        }
        let size = self.pos as u32 - start;
        let mut e = Vec::with_capacity(22);
        e.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
        e.extend_from_slice(&[0, 0, 0, 0]);
        e.extend_from_slice(&(entries.len() as u16).to_le_bytes());
        e.extend_from_slice(&(entries.len() as u16).to_le_bytes());
        e.extend_from_slice(&size.to_le_bytes());
        e.extend_from_slice(&start.to_le_bytes());
        e.extend_from_slice(&0u16.to_le_bytes());
        self.put(&e)?;
        self.w.flush()?;
        Ok(self.w)
    }
}

enum Plan {
    Copy(PathBuf),
    Skip(ExportSkipReasonDto),
}

fn plan_of(state: &AppState, key: &FaceKey) -> Plan {
    let found = state.with_store(|s| Ok((s.face_local_path(key)?, s.face_path(key)?)));
    match found {
        Ok((Some(p), _)) => {
            if crate::services::ai_control::is_adobe_managed(&p.to_string_lossy()) {
                Plan::Skip(ExportSkipReasonDto::Adobe)
            } else {
                Plan::Copy(p)
            }
        }
        Ok((None, Some(p))) => {
            if crate::services::ai_control::is_adobe_managed(&p.to_string_lossy()) {
                Plan::Skip(ExportSkipReasonDto::Adobe)
            } else {
                Plan::Skip(ExportSkipReasonDto::CloudOnly)
            }
        }
        Ok((None, None)) => Plan::Skip(ExportSkipReasonDto::NoFile),
        Err(_) => Plan::Skip(ExportSkipReasonDto::Failed),
    }
}

/// Chép font của `faces` vào thư mục `dest`. Mỗi hash chỉ một file; face không chép được vào `skipped` kèm lý do.
pub fn export_faces_to_folder(state: &Arc<AppState>, faces: &[FaceKeyDto], dest: &str, opts: &ExportOptsDto) -> Result<ExportResultDto, CmdError> {
    export_with_cancel(state, faces, dest, opts, Arc::new(AtomicBool::new(false)))
}

fn export_with_cancel(state: &Arc<AppState>, faces: &[FaceKeyDto], dest: &str, opts: &ExportOptsDto, cancel: Arc<AtomicBool>) -> Result<ExportResultDto, CmdError> {
    let dest = check_dest(dest)?;
    let keys: Vec<(FaceKeyDto, FaceKey)> = faces
        .iter()
        .map(|f| Ok((f.clone(), FaceKey::try_from(f)?)))
        .collect::<Result<_, CmdError>>()?;
    // gom theo hash (giữ thứ tự xuất hiện): face cùng file chỉ chép một lần
    let mut order: Vec<[u8; 32]> = Vec::new();
    for (_, k) in &keys {
        if !order.contains(&k.hash) {
            order.push(k.hash);
        }
    }
    let total = order.len() as u64;
    let task = if order.len() >= TASK_MIN {
        let flag = Arc::clone(&cancel);
        let spec = TaskSpec::new(crate::dto::tasks::TaskKind::Export, "task.export")
            .total(Some(total))
            .cancellable(Arc::new(move || flag.store(true, Ordering::SeqCst)));
        Some(TaskGuard::new(&state.tasks, state.tasks.begin(None, spec, TaskState::Running), "task.error.export"))
    } else {
        None
    };
    let mut skipped_hash: Vec<([u8; 32], ExportSkipReasonDto)> = Vec::new();
    let mut copied = 0u32;
    let mut used: HashSet<String> = HashSet::new();
    let zip_path = if opts.zip {
        let n = unique_name(&format!("{}.zip", sanitize_zip_name(opts.zip_name.as_deref())), &|c| dest.join(c).exists());
        Some(dest.join(n))
    } else {
        None
    };
    let mut zip: Option<ZipOut<std::fs::File>> = match &zip_path {
        Some(p) => Some(ZipOut::new(OpenOptions::new().write(true).create_new(true).open(p).map_err(|e| CmdError::new("export_write", e.to_string()))?)),
        None => None,
    };
    let mut cancelled = false;
    for (i, h) in order.iter().enumerate() {
        if cancel.load(Ordering::SeqCst) {
            cancelled = true;
            break;
        }
        let key = keys.iter().find(|(_, k)| k.hash == *h).map(|(_, k)| *k).expect("có");
        match plan_of(state, &key) {
            Plan::Skip(r) => skipped_hash.push((*h, r)),
            Plan::Copy(src) => {
                let base = src.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "font".into());
                let name = unique_name(&base, &|c| used.contains(c) || (zip.is_none() && dest.join(c).exists()));
                let res: std::io::Result<()> = (|| {
                    match zip.as_mut() {
                        Some(z) => {
                            let mut buf = Vec::new();
                            std::fs::File::open(&src)?.read_to_end(&mut buf)?;
                            z.add(&name, &buf)
                        }
                        None => {
                            // create_new: không bao giờ ghi đè file có sẵn của người dùng
                            let mut out = OpenOptions::new().write(true).create_new(true).open(dest.join(&name))?;
                            let r = std::io::copy(&mut std::fs::File::open(&src)?, &mut out).map(|_| ());
                            if r.is_err() {
                                drop(out);
                                let _ = std::fs::remove_file(dest.join(&name));
                            }
                            r
                        }
                    }
                })();
                match res {
                    Ok(()) => {
                        used.insert(name);
                        copied += 1;
                    }
                    Err(_) => skipped_hash.push((*h, ExportSkipReasonDto::Failed)),
                }
            }
        }
        if let Some(t) = &task {
            t.progress(i as u64 + 1, Some(total));
        }
    }
    if let Some(z) = zip {
        if z.finish().is_err() {
            if let Some(p) = &zip_path {
                let _ = std::fs::remove_file(p);
            }
            if let Some(t) = &task {
                t.end(TaskOutcome::Failed);
            }
            return Err(CmdError::new("export_write", "không ghi được file zip"));
        }
        if copied == 0
            && let Some(p) = &zip_path
        {
            let _ = std::fs::remove_file(p);
        }
    }
    if let Some(t) = &task {
        t.end(if cancelled { TaskOutcome::Cancelled } else { TaskOutcome::Done });
    }
    let skipped = keys
        .iter()
        .filter_map(|(dto, k)| skipped_hash.iter().find(|(h, _)| *h == k.hash).map(|(_, r)| ExportSkipDto { face: dto.clone(), reason: *r }))
        .collect();
    let target = match (&zip_path, copied) {
        (Some(p), c) if c > 0 => p.to_string_lossy().into_owned(),
        _ => dest.to_string_lossy().into_owned(),
    };
    Ok(ExportResultDto { copied, skipped, target, cancelled })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crc32_matches_the_standard_check_value() {
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
    }

    #[test]
    fn unique_name_appends_a_counter_before_the_extension() {
        let taken = |c: &str| matches!(c, "A.ttf" | "A (2).ttf");
        assert_eq!(unique_name("A.ttf", &taken), "A (3).ttf");
        assert_eq!(unique_name("B.ttf", &taken), "B.ttf");
        assert_eq!(unique_name("noext", &|c| c == "noext"), "noext (2)");
    }
}
