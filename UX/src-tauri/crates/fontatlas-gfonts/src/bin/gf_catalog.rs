//! `gf-catalog --repo <google/fonts checkout> --out gf-catalog.json.gz [--commit <sha>] [--strict | --max-skipped N] [--previous old.json.gz [--max-shrink-pct 2]]`
//! Đọc bản checkout (đầy đủ, sparse hoặc blobless) của google/fonts, ghi danh mục. Không gọi mạng.
//! Có `--previous`: file có cùng git blob id (từ `git ls-tree`) được chép lại từ danh mục cũ, không đọc/băm lại; rồi kiểm an toàn
//! (số họ không giảm quá `--max-shrink-pct` %, mọi file có sha256 + kích thước). Không đạt → thoát mã 2 và KHÔNG ghi `--out`.

use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Command;

use fontatlas_gfonts::Catalog;
use fontatlas_gfonts::build::{BuildOptions, build, check_publishable};

const USAGE: &str = "usage: gf-catalog --repo DIR --out FILE.json.gz [--commit SHA] [--strict | --max-skipped N] [--previous OLD.json.gz [--max-shrink-pct N]]\n  --previous: incremental build; files whose git blob id is unchanged are copied from OLD (no re-read/re-hash); refuses to write when the safety check fails (exit 2); exit 3 = repoCommit unchanged, nothing written";

fn main() {
    if std::env::args().any(|a| a == "--help" || a == "-h") {
        println!("{USAGE}");
        return;
    }
    match run() {
        Ok(()) => {}
        Err((code, e)) => {
            if code != 3 {
                eprintln!("gf-catalog: {e}");
            }
            std::process::exit(code);
        }
    }
}

fn git(repo: &PathBuf, args: &[&str]) -> Result<Vec<u8>, String> {
    let o = Command::new("git").arg("-C").arg(repo).args(args).output().map_err(|e| e.to_string())?;
    if !o.status.success() {
        return Err(format!("git {} lỗi", args.join(" ")));
    }
    Ok(o.stdout)
}

/// `git ls-tree -r -z HEAD` → đường dẫn → blob id.
fn blob_ids(repo: &PathBuf, commit: &str) -> Result<HashMap<String, String>, String> {
    let out = git(repo, &["ls-tree", "-r", "-z", commit])?;
    let mut m = HashMap::new();
    for rec in out.split(|b| *b == 0).filter(|r| !r.is_empty()) {
        let s = String::from_utf8_lossy(rec);
        if let Some((meta, path)) = s.split_once('\t') {
            let mut it = meta.split(' ');
            if let (Some(_mode), Some("blob"), Some(id)) = (it.next(), it.next(), it.next()) {
                m.insert(path.to_string(), id.to_string());
            }
        }
    }
    Ok(m)
}

fn run() -> Result<(), (i32, String)> {
    let e1 = |s: String| (1, s);
    let (mut repo, mut out, mut commit, mut strict, mut previous, mut shrink) = (None, None, None, false, None, 2u32);
    let mut max_skipped: Option<usize> = None;
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        match a.as_str() {
            "--repo" => repo = args.next().map(PathBuf::from),
            "--out" => out = args.next().map(PathBuf::from),
            "--commit" => commit = args.next(),
            "--strict" => strict = true,
            // Chịu tối đa N họ lỗi (vd METADATA.pb của upstream trỏ tới file không có trong kho): bỏ qua họ đó, ghi `skipped`, quá N thì lỗi. Thay cho --strict.
            "--max-skipped" => max_skipped = Some(args.next().and_then(|v| v.parse().ok()).ok_or_else(|| e1("--max-skipped cần số".into()))?),
            "--previous" => previous = args.next().map(PathBuf::from),
            "--max-shrink-pct" => shrink = args.next().and_then(|v| v.parse().ok()).ok_or_else(|| e1("--max-shrink-pct cần số".into()))?,
            _ => return Err(e1(format!("unknown argument {a}\n{USAGE}"))),
        }
    }
    let repo = repo.ok_or_else(|| e1("--repo is required".into()))?;
    let out = out.ok_or_else(|| e1("--out is required".into()))?;
    let commit = match commit {
        Some(c) => c,
        None => String::from_utf8_lossy(&git(&repo, &["rev-parse", "HEAD"]).map_err(|_| e1("cannot read the commit with git; pass --commit".into()))?).trim().to_string(),
    };
    let prev = match &previous {
        Some(p) => Some(Catalog::from_gz(&std::fs::read(p).map_err(|e| e1(format!("--previous: {e}")))?).map_err(|e| e1(format!("--previous: {e}")))?),
        None => None,
    };
    if prev.as_ref().is_some_and(|p| p.repo_commit.eq_ignore_ascii_case(&commit)) {
        eprintln!("gf-catalog: repoCommit không đổi ({commit}); không dựng, không ghi {}", out.display());
        return Err((3, "unchanged".into()));
    }
    // blob id luôn được tính khi có git (kể cả dựng đủ) để lần tăng dần sau tái dùng được; tăng dần thì bắt buộc
    let blobs = match blob_ids(&repo, &commit) {
        Ok(b) => Some(b),
        Err(e) if prev.is_some() => return Err(e1(e)),
        Err(_) => None,
    };
    if max_skipped.is_some() {
        strict = false;
    }
    let report = build(&BuildOptions { repo, commit, strict, previous: prev.clone(), blob_ids: blobs }).map_err(|e| e1(e.to_string()))?;
    if let Some(max) = max_skipped
        && report.skipped.len() > max
    {
        for (dir, why) in &report.skipped {
            eprintln!("skipped {dir}: {why}");
        }
        return Err(e1(format!("{} họ bị bỏ qua, quá --max-skipped {max}", report.skipped.len())));
    }
    if let Err(why) = check_publishable(&report.catalog, prev.as_ref(), shrink) {
        return Err((2, format!("không đạt kiểm an toàn, không ghi đè: {why}")));
    }
    let bytes = report.catalog.to_gz();
    let tmp = out.with_extension("tmp");
    std::fs::write(&tmp, &bytes).map_err(|e| e1(e.to_string()))?;
    std::fs::rename(&tmp, &out).map_err(|e| e1(e.to_string()))?;
    for (dir, why) in &report.skipped {
        eprintln!("skipped {dir}: {why}");
    }
    eprintln!(
        "{} families at {} -> {} ({} bytes); {} skipped; files reused {} / hashed {}",
        report.catalog.families.len(),
        report.catalog.repo_commit,
        out.display(),
        bytes.len(),
        report.skipped.len(),
        report.reused,
        report.hashed
    );
    Ok(())
}
