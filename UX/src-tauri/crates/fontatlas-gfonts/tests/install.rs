//! Tải + kiểm sha256 + provenance với máy chủ giả trên 127.0.0.1.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use fontatlas_gfonts::install::{self, InstallError, Installer};
use fontatlas_gfonts::{FileEntry, Family, Style};
use sha2::{Digest, Sha256};

type Files = Arc<Mutex<HashMap<String, Vec<u8>>>>;

fn sha(b: &[u8]) -> String {
    Sha256::digest(b).iter().map(|x| format!("{x:02x}")).collect()
}

fn pct_decode(s: &str) -> String {
    let b = s.as_bytes();
    let (mut out, mut i) = (Vec::new(), 0);
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            out.push(u8::from_str_radix(&s[i + 1..i + 3], 16).unwrap());
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).unwrap()
}

/// Phục vụ `/raw/<commit>/<path>` từ bản đồ path → byte; ghi lại đường dẫn đã giải mã.
fn serve(files: Files) -> (String, Arc<Mutex<Vec<String>>>) {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let base = format!("http://127.0.0.1:{}/raw", server.server_addr().to_ip().unwrap().port());
    let seen: Arc<Mutex<Vec<String>>> = Arc::default();
    let log = seen.clone();
    std::thread::spawn(move || {
        for req in server.incoming_requests() {
            let url = req.url().to_string();
            let path = pct_decode(url.trim_start_matches("/raw/").split_once('/').map(|x| x.1).unwrap_or(""));
            log.lock().unwrap().push(path.clone());
            let body = files.lock().unwrap().get(&path).cloned();
            let _ = match body {
                Some(b) => req.respond(tiny_http::Response::from_data(b)),
                None => req.respond(tiny_http::Response::empty(404)),
            };
        }
    });
    (base, seen)
}

const COMMIT: &str = "47d54ca1ebb14fd864695f1d39dc734f39017c33";

fn family(files: &Files) -> Family {
    let reg = b"regular-bytes".to_vec();
    let ita = b"italic-bytes!".to_vec();
    let lic = b"OFL text".to_vec();
    let mut m = files.lock().unwrap();
    m.insert("ofl/inter/Inter[opsz,wght].ttf".into(), reg.clone());
    m.insert("ofl/inter/Inter-Italic[opsz,wght].ttf".into(), ita.clone());
    m.insert("ofl/inter/OFL.txt".into(), lic.clone());
    let fe = |p: &str, b: &[u8]| FileEntry { path: p.into(), sha256: sha(b), size: b.len() as u64, version: Some("Version 4.001".into()), blob_id: None };
    Family {
        family: "Inter".into(),
        dir: "ofl/inter".into(),
        category: "SANS_SERIF".into(),
        designers: vec![],
        license: "OFL".into(),
        date_added: None,
        axes: vec![],
        subsets: vec![],
        vietnamese: true,
        styles: vec![Style { style: "normal".into(), weight: 400, post_script_name: "Inter-Regular".into(), full_name: "Inter".into(), file: "ofl/inter/Inter[opsz,wght].ttf".into() }],
        files: vec![fe("ofl/inter/Inter[opsz,wght].ttf", &reg), fe("ofl/inter/Inter-Italic[opsz,wght].ttf", &ita)],
        license_file: Some(fe("ofl/inter/OFL.txt", &lic)),
    }
}

fn installer(base: &str) -> Installer {
    Installer::new(fontatlas_gfonts::http::client(true).unwrap(), base, true)
}

fn rt() -> tokio::runtime::Runtime {
    tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap()
}

fn entries(p: &std::path::Path) -> Vec<String> {
    let mut v: Vec<_> = std::fs::read_dir(p).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    v.sort();
    v
}

#[test]
fn downloads_verifies_writes_provenance_and_commits() {
    let files: Files = Arc::default();
    let fam = family(&files);
    let (base, seen) = serve(files);
    let managed = tempfile::tempdir().unwrap();
    let prog = Mutex::new(Vec::new());
    let staged = rt().block_on(installer(&base).download(&fam, COMMIT, managed.path(), 1234, &|d, t| prog.lock().unwrap().push((d, t)), &AtomicBool::new(false))).unwrap();
    // tên file có `[`, `]`, `,` đã đi qua URL mã hoá phần trăm và được server giải mã đúng
    assert!(seen.lock().unwrap().contains(&"ofl/inter/Inter[opsz,wght].ttf".to_string()));
    assert_eq!(prog.lock().unwrap().last().copied(), Some((13 + 13 + 8, 34)));
    let dir = install::commit(staged, managed.path()).unwrap();
    assert_eq!(dir, managed.path().join("Inter"));
    assert_eq!(entries(managed.path()), ["Inter"]);
    assert_eq!(entries(&dir), ["Inter-Italic[opsz,wght].ttf", "Inter[opsz,wght].ttf", "OFL.txt", "provenance.json"]);
    assert_eq!(std::fs::read(dir.join("Inter[opsz,wght].ttf")).unwrap(), b"regular-bytes");
    let p = install::read_provenance(&dir).unwrap();
    assert_eq!((p.family.as_str(), p.repo_commit.as_str(), p.downloaded_at, p.files.len()), ("Inter", COMMIT, 1234, 3));
    assert!(p.files[0].url.contains("%5Bopsz%2Cwght%5D") && p.files[0].version.as_deref() == Some("Version 4.001"));
    assert_eq!(p.files[0].sha256, sha(b"regular-bytes"));
}

#[test]
fn a_wrong_byte_aborts_the_whole_family_and_leaves_nothing() {
    let files: Files = Arc::default();
    let fam = family(&files);
    files.lock().unwrap().get_mut("ofl/inter/Inter-Italic[opsz,wght].ttf").unwrap()[0] ^= 1;
    let (base, _) = serve(files);
    let managed = tempfile::tempdir().unwrap();
    let e = rt().block_on(installer(&base).download(&fam, COMMIT, managed.path(), 1, &|_, _| {}, &AtomicBool::new(false))).unwrap_err();
    assert!(matches!(e, InstallError::ShaMismatch(_)) && e.code() == "sha_mismatch");
    assert!(entries(managed.path()).is_empty());
}

#[test]
fn wrong_length_missing_file_and_dead_server_map_to_codes() {
    let files: Files = Arc::default();
    let fam = family(&files);
    let managed = tempfile::tempdir().unwrap();
    let cancel = AtomicBool::new(false);
    // dài hơn khai báo
    files.lock().unwrap().insert("ofl/inter/Inter[opsz,wght].ttf".into(), b"regular-bytes-and-more".to_vec());
    let (base, _) = serve(files.clone());
    let e = rt().block_on(installer(&base).download(&fam, COMMIT, managed.path(), 1, &|_, _| {}, &cancel)).unwrap_err();
    assert_eq!(e.code(), "sha_mismatch");
    // thiếu file → 404
    files.lock().unwrap().remove("ofl/inter/OFL.txt");
    files.lock().unwrap().insert("ofl/inter/Inter[opsz,wght].ttf".into(), b"regular-bytes".to_vec());
    let e = rt().block_on(installer(&base).download(&fam, COMMIT, managed.path(), 1, &|_, _| {}, &cancel)).unwrap_err();
    assert_eq!(e.code(), "not_in_catalog");
    // server tắt
    let dead = { let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap(); format!("http://127.0.0.1:{}/raw", l.local_addr().unwrap().port()) };
    let e = rt().block_on(installer(&dead).download(&fam, COMMIT, managed.path(), 1, &|_, _| {}, &cancel)).unwrap_err();
    assert_eq!(e.code(), "offline");
    assert!(entries(managed.path()).is_empty());
}

#[test]
fn cancel_between_batches_cleans_up() {
    let files: Files = Arc::default();
    let mut fam = family(&files);
    // 4 file → hai đợt (3 + 1): huỷ sau đợt đầu thì đợt hai không chạy
    files.lock().unwrap().insert("ofl/inter/Extra.ttf".into(), b"extra".to_vec());
    fam.files.push(FileEntry { path: "ofl/inter/Extra.ttf".into(), sha256: sha(b"extra"), size: 5, version: None, blob_id: None });
    let (base, _) = serve(files);
    let managed = tempfile::tempdir().unwrap();
    let cancel = AtomicBool::new(false);
    let e = rt().block_on(installer(&base).download(&fam, COMMIT, managed.path(), 1, &|_, _| cancel.store(true, Ordering::SeqCst), &cancel)).unwrap_err();
    assert_eq!(e, InstallError::Cancelled);
    assert!(entries(managed.path()).is_empty());
}

#[test]
fn commit_never_overwrites_merges_beside_user_files_and_names_are_sanitised() {
    let files: Files = Arc::default();
    let fam = family(&files);
    let (base, _) = serve(files);
    let dl = |managed: &std::path::Path| rt().block_on(installer(&base).download(&fam, COMMIT, managed, 1, &|_, _| {}, &AtomicBool::new(false))).unwrap();

    // (1) thư mục họ đã có file của người dùng, không trùng tên → GỘP file Google vào cạnh; file người dùng nguyên vẹn
    let managed = tempfile::tempdir().unwrap();
    std::fs::create_dir(managed.path().join("Inter")).unwrap();
    std::fs::write(managed.path().join("Inter/mine.ttf"), b"cua toi").unwrap();
    let staged = dl(managed.path());
    let names: Vec<String> = entries(&staged.dir);
    assert!(names.iter().any(|n| n == "provenance.json"));
    let target = install::commit(staged, managed.path()).unwrap();
    assert_eq!(target, managed.path().join("Inter"));
    assert_eq!(std::fs::read(target.join("mine.ttf")).unwrap(), b"cua toi", "không đè, không đổi tên file người dùng");
    for n in &names {
        assert!(target.join(n).is_file(), "thiếu {n}");
    }
    assert_eq!(entries(managed.path()), ["Inter"], "không còn thư mục tạm");

    // (2) file người dùng TRÙNG TÊN với file Google → dùng thư mục riêng "<Họ> (Google Fonts)", file người dùng nguyên vẹn
    let managed = tempfile::tempdir().unwrap();
    std::fs::create_dir(managed.path().join("Inter")).unwrap();
    let staged = dl(managed.path());
    let clash = entries(&staged.dir).into_iter().find(|n| n != "provenance.json").unwrap();
    std::fs::write(managed.path().join("Inter").join(&clash), b"khac").unwrap();
    let target = install::commit(staged, managed.path()).unwrap();
    assert_eq!(target, managed.path().join("Inter (Google Fonts)"));
    assert_eq!(std::fs::read(managed.path().join("Inter").join(&clash)).unwrap(), b"khac");
    assert!(target.join("provenance.json").is_file());

    // (3) họ đã được Google tải (có provenance): không đè, báo Exists và dọn thư mục tạm
    let managed = tempfile::tempdir().unwrap();
    std::fs::create_dir(managed.path().join("Inter")).unwrap();
    std::fs::write(managed.path().join("Inter/provenance.json"), b"{}").unwrap();
    let staged = dl(managed.path());
    assert_eq!(install::commit(staged, managed.path()).unwrap_err(), InstallError::Exists);
    assert_eq!(entries(managed.path()), ["Inter"]);
    assert_eq!(std::fs::read(managed.path().join("Inter/provenance.json")).unwrap(), b"{}");

    assert_eq!(install::dir_name("Playfair Display SC").unwrap(), "Playfair Display SC");
    let evil = install::dir_name("../../evil").unwrap();
    assert!(!evil.contains('/') && !evil.starts_with('.'), "{evil}");
}

#[test]
fn unsafe_family_and_file_names_are_refused_and_staging_is_swept() {
    let files: Files = Arc::default();
    let mut fam = family(&files);
    let managed = tempfile::tempdir().unwrap();
    fam.files[0].path = "ofl/inter/.hidden.ttf".into();
    let (base, _) = serve(files);
    let e = rt().block_on(installer(&base).download(&fam, COMMIT, managed.path(), 1, &|_, _| {}, &AtomicBool::new(false))).unwrap_err();
    assert!(matches!(e, InstallError::BadName(_)));
    fam.family = "  ".into();
    assert!(matches!(install::dir_name(&fam.family), Err(InstallError::BadName(_))));
    std::fs::create_dir(managed.path().join(".staging-1-1")).unwrap();
    std::fs::create_dir(managed.path().join("Keep")).unwrap();
    install::sweep_staging(managed.path());
    assert_eq!(entries(managed.path()), ["Keep"]);
}

#[test]
fn preview_fetches_regular_into_a_sha_named_cache_with_lru_prune() {
    use fontatlas_gfonts::preview;
    let files: Files = Arc::default();
    let mut fam = family(&files);
    // thêm style đậm: Regular phải được chọn
    fam.styles.push(Style { style: "normal".into(), weight: 700, post_script_name: "Inter-Bold".into(), full_name: "Inter Bold".into(), file: "ofl/inter/Inter-Italic[opsz,wght].ttf".into() });
    let e = preview::pick_regular(&fam).unwrap().clone();
    assert_eq!(e.path, "ofl/inter/Inter[opsz,wght].ttf");
    let (base, seen) = serve(files);
    let dir = tempfile::tempdir().unwrap();
    let ins = installer(&base);
    let r = rt().block_on(preview::fetch_many(&ins.fetcher, COMMIT, vec![e.clone(), fam.files[1].clone()], dir.path()));
    let p = r[0].as_ref().unwrap();
    assert_eq!(p.file_name().unwrap().to_string_lossy(), preview::cache_name(&e));
    assert_eq!(std::fs::read(p).unwrap(), b"regular-bytes");
    assert!(r[1].is_ok());
    // lần hai dùng cache, không gọi lại server
    let n = seen.lock().unwrap().len();
    rt().block_on(preview::fetch_one(&ins.fetcher, COMMIT, &e, dir.path())).unwrap();
    assert_eq!(seen.lock().unwrap().len(), n);
    // sai sha: không ghi file
    let mut bad = e.clone();
    bad.sha256 = "0".repeat(64);
    assert!(rt().block_on(preview::fetch_one(&ins.fetcher, COMMIT, &bad, dir.path())).is_err());
    assert!(!preview::cached_path(dir.path(), &bad).exists());
    // prune: giữ ≤ 13 byte → chỉ còn file mới dùng nhất
    std::thread::sleep(std::time::Duration::from_millis(20));
    rt().block_on(preview::fetch_one(&ins.fetcher, COMMIT, &e, dir.path())).unwrap();
    preview::prune(dir.path(), 13);
    assert_eq!(entries(dir.path()), [preview::cache_name(&e)]);
    preview::clear(dir.path());
    assert!(entries(dir.path()).is_empty());
}

#[test]
fn copy_verified_checks_provenance_and_cleans_up_on_mismatch() {
    let files: Files = Arc::default();
    let fam = family(&files);
    let (base, _) = serve(files);
    let managed = tempfile::tempdir().unwrap();
    let staged = rt().block_on(installer(&base).download(&fam, COMMIT, managed.path(), 1, &|_, _| {}, &AtomicBool::new(false))).unwrap();
    let dir = install::commit(staged, managed.path()).unwrap();
    let prov = install::read_provenance(&dir).unwrap();
    assert!(install::verify_dir(&dir, &prov));
    let other = tempfile::tempdir().unwrap();
    install::copy_verified(&dir, &other.path().join("Inter"), &prov).unwrap();
    assert!(install::verify_dir(&other.path().join("Inter"), &prov));
    // bản gốc hỏng 1 byte → chép xong kiểm lại sai → không để bản chép dở
    std::fs::write(dir.join("Inter[opsz,wght].ttf"), b"tampered-byte").unwrap();
    let e = install::copy_verified(&dir, &other.path().join("Inter2"), &prov).unwrap_err();
    assert_eq!(e.code(), "sha_mismatch");
    assert!(!other.path().join("Inter2").exists());
}

#[test]
fn provenance_json_is_reserved_case_insensitively_and_preview_refuses_a_non_hex_sha() {
    let files: Files = Arc::default();
    let mut fam = family(&files);
    fam.files[0].path = "ofl/inter/PROVENANCE.JSON".into();
    let (base, _) = serve(files);
    let managed = tempfile::tempdir().unwrap();
    let e = rt().block_on(installer(&base).download(&fam, COMMIT, managed.path(), 1, &|_, _| {}, &AtomicBool::new(false))).unwrap_err();
    assert!(matches!(e, InstallError::BadName(_)));
    let ins = installer(&base);
    let bad = FileEntry { path: "ofl/inter/x.ttf".into(), sha256: "../../evil".into(), size: 1, version: None, blob_id: None };
    assert!(rt().block_on(fontatlas_gfonts::preview::fetch_one(&ins.fetcher, COMMIT, &bad, managed.path())).is_err());
    assert!(entries(managed.path()).is_empty());
}
