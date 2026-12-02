//! `gf-catalog --repo <google/fonts checkout> --out gf-catalog.json.gz [--commit <sha>] [--strict]`
//! Đọc bản checkout (đầy đủ hoặc sparse) của google/fonts, ghi danh mục. Không gọi mạng.

use std::path::PathBuf;
use std::process::Command;

use fontatlas_gfonts::build::{BuildOptions, build};

fn main() {
    if let Err(e) = run() {
        eprintln!("gf-catalog: {e}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    let (mut repo, mut out, mut commit, mut strict) = (None, None, None, false);
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        match a.as_str() {
            "--repo" => repo = args.next().map(PathBuf::from),
            "--out" => out = args.next().map(PathBuf::from),
            "--commit" => commit = args.next(),
            "--strict" => strict = true,
            _ => return Err(format!("unknown argument {a}\nusage: gf-catalog --repo DIR --out FILE.json.gz [--commit SHA] [--strict]")),
        }
    }
    let repo = repo.ok_or("--repo is required")?;
    let out = out.ok_or("--out is required")?;
    let commit = match commit {
        Some(c) => c,
        None => {
            let o = Command::new("git").arg("-C").arg(&repo).args(["rev-parse", "HEAD"]).output().map_err(|e| e.to_string())?;
            if !o.status.success() {
                return Err("cannot read the commit with git; pass --commit".into());
            }
            String::from_utf8_lossy(&o.stdout).trim().to_string()
        }
    };
    let report = build(&BuildOptions { repo, commit, strict }).map_err(|e| e.to_string())?;
    let bytes = report.catalog.to_gz();
    let tmp = out.with_extension("tmp");
    std::fs::write(&tmp, &bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &out).map_err(|e| e.to_string())?;
    for (dir, why) in &report.skipped {
        eprintln!("skipped {dir}: {why}");
    }
    eprintln!(
        "{} families at {} -> {} ({} bytes); {} skipped",
        report.catalog.families.len(),
        report.catalog.repo_commit,
        out.display(),
        bytes.len(),
        report.skipped.len()
    );
    Ok(())
}
