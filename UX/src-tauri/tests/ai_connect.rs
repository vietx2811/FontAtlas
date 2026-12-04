//! "Kết nối AI" trên HOME giả: 28 mẫu vàng (thiết kế §7) và các điểm rà an toàn (§9). Không đọc cấu hình thật, không gọi CLI thật.
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use app_lib::dto::ai::{AiActionDto as Action, AiAppIdDto as App, AiAppStatusDto, AiApplyDto, AiMethodDto, AiPreviewDto, AiStatusDto as Status};
use app_lib::dto::model::SettingsPatchDto;
use app_lib::error::CmdError;
use app_lib::services::ai_connect::{self as ai, AiConnect, Env, env as sys};
use app_lib::services::{boot, settings};
use app_lib::state::{AppDirs, AppState};
use app_lib::services::activation::NoActivation;
use jsonc_parser::ParseOptions;
use jsonc_parser::cst::CstRootNode;
use serde_json::{Value, json};
use toml_edit::{DocumentMut, Item};

const APP: &str = "/Applications/Font Atlas.app/Contents/MacOS/app";
const TOKEN: &str = "secret-giu-nguyen";

type Calls = Arc<Mutex<Vec<sys::CliCall>>>;

struct Fx {
    _dir: tempfile::TempDir,
    env: Env,
    store: AiConnect,
    calls: Calls,
}

/// HOME giả với runner chỉ ghi lại lời gọi (không chạy gì).
fn fx() -> Fx {
    let dir = tempfile::tempdir().unwrap();
    let calls: Calls = Default::default();
    let seen = calls.clone();
    let env = Env::under(dir.path(), APP.into(), Arc::new(move |c| {
        seen.lock().unwrap().push(c.clone());
        true
    }));
    Fx { _dir: dir, env, store: AiConnect::default(), calls }
}

fn config(env: &Env, app: App) -> PathBuf {
    match app {
        App::ClaudeDesktop => env.home.join("Library/Application Support/Claude/claude_desktop_config.json"),
        App::ClaudeCode => env.home.join(".claude.json"),
        App::Cursor => env.home.join(".cursor/mcp.json"),
        App::Codex => env.codex_home.join("config.toml"),
    }
}

/// Làm cho app "đã cài" và đặt nội dung cấu hình.
fn install(f: &Fx, app: App, before: Option<&[u8]>) -> PathBuf {
    let path = config(&f.env, app);
    if app == App::ClaudeCode {
        script(&f.env.cli_search_paths[0].join("claude"), "exit 0");
    } else {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
    }
    if let Some(b) = before {
        fs::write(&path, b).unwrap();
    }
    path
}

fn script(path: &Path, body: &str) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, format!("#!/bin/sh\n{body}\n")).unwrap();
    #[cfg(unix)]
    fs::set_permissions(path, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
}

fn status_of(env: &Env, app: App) -> AiAppStatusDto {
    ai::status(env).into_iter().find(|s| s.id == app).unwrap()
}

fn preview(f: &Fx, app: App, action: Action) -> Result<AiPreviewDto, CmdError> {
    ai::preview(&f.env, &f.store, app, action)
}

fn run(f: &Fx, app: App, action: Action) -> Result<AiApplyDto, CmdError> {
    let p = preview(f, app, action)?;
    ai::apply(&f.env, &f.store, &p.token)
}

fn backups(config: &Path) -> Vec<PathBuf> {
    let prefix = format!("{}.fontatlas-backup-", config.file_name().unwrap().to_str().unwrap());
    let Ok(dir) = fs::read_dir(config.parent().unwrap()) else { return Vec::new() };
    let mut v: Vec<PathBuf> = dir.flatten().map(|e| e.path()).filter(|p| p.file_name().unwrap().to_str().unwrap().starts_with(&prefix)).collect();
    v.sort();
    v
}

// ---------- mẫu vàng ----------

fn toml_json(item: &Item) -> Value {
    fn scalar(v: &toml_edit::Value) -> Value {
        match v {
            toml_edit::Value::String(s) => json!(s.value()),
            toml_edit::Value::Array(a) => Value::Array(a.iter().map(scalar).collect()),
            toml_edit::Value::InlineTable(t) => Value::Object(t.iter().map(|(k, v)| (k.into(), scalar(v))).collect()),
            other => json!(other.to_string().trim()),
        }
    }
    match item {
        Item::Value(v) => scalar(v),
        Item::Table(t) => Value::Object(t.iter().map(|(k, v)| (k.into(), toml_json(v))).collect()),
        _ => Value::Null,
    }
}

/// Giá trị của file, để so "bằng về nghĩa".
fn meaning(app: App, text: &str) -> Value {
    if app == App::Codex {
        let mut v = toml_json(text.parse::<DocumentMut>().unwrap().as_item());
        let m = v.as_object_mut().unwrap();
        if m.get("mcp_servers").is_some_and(|s| s.as_object().is_some_and(|o| o.is_empty())) {
            m.remove("mcp_servers");
        }
        v
    } else {
        CstRootNode::parse(text, &ParseOptions::default()).unwrap_or_else(|e| panic!("{e}: {text}")).to_serde_value().unwrap()
    }
}

/// Mọi dòng của `before` còn nguyên, đúng thứ tự (trừ dấu phẩy thêm, `{}` mở ra, và dòng của mục cũ khi nối lại).
fn assert_lines_kept(label: &str, before: &str, after: &str) {
    let mut rest = after.lines();
    for line in before.lines() {
        let want = line.trim_end_matches([',', '\r']);
        if line.contains("{}") || line.contains("/Applications/Old/") {
            continue;
        }
        assert!(rest.any(|l| l.trim_end_matches([',', '\r']) == want), "{label}: mất hoặc đổi dòng {line:?}\n{after}");
    }
    if before.contains("\r\n") {
        assert_eq!(after.matches('\n').count(), after.matches("\r\n").count(), "{label}: lẫn kiểu xuống dòng\n{after}");
    }
    if !before.is_empty() && before.lines().count() > 1 {
        assert_eq!(before.ends_with('\n'), after.ends_with('\n'), "{label}: newline cuối");
    }
    if before.lines().any(|l| l.starts_with('\t')) {
        assert!(after.lines().all(|l| !l.starts_with(' ')), "{label}: thụt lề đổi kiểu\n{after}");
    }
}

#[test]
fn golden_cases_follow_their_expectation() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/ai_connect");
    let manifest: Value = serde_json::from_slice(&fs::read(root.join("manifest.json")).unwrap()).unwrap();
    assert_eq!(manifest["appCommand"], APP);
    let cases = manifest["cases"].as_array().unwrap();
    assert_eq!(cases.len(), 28);
    let mut wrote_optional = Vec::new();
    for c in cases {
        let (kind, case, expect) = (c["kind"].as_str().unwrap(), c["case"].as_str().unwrap(), c["expect"].as_str().unwrap());
        let label = format!("{kind}/{case}");
        let (app, ext) = match kind {
            "claude_desktop" => (App::ClaudeDesktop, "json"),
            "cursor" => (App::Cursor, "json"),
            "codex" => (App::Codex, "toml"),
            other => panic!("{other}"),
        };
        let file = |name: &str| fs::read_to_string(root.join(kind).join(case).join(format!("{name}.{ext}")));
        let before = file("before").ok();
        let f = fx();
        let path = install(&f, app, before.as_deref().map(str::as_bytes));
        let untouched = |f: &Fx| {
            assert_eq!(fs::read_to_string(&path).ok(), before, "{label}: file bị đổi");
            assert!(backups(&path).is_empty(), "{label}: không được tạo bản sao lưu");
            assert!(f.calls.lock().unwrap().is_empty());
        };
        match expect {
            "connect" | "relink" => {
                let start = if expect == "relink" { Status::NeedsRelink } else { Status::NotConnected };
                assert_eq!(status_of(&f.env, app).status, start, "{label}");
                let done = run(&f, app, Action::Connect).unwrap_or_else(|e| panic!("{label}: {e}"));
                assert_eq!(done.status, Status::Connected, "{label}");
                let after = fs::read_to_string(&path).unwrap();
                assert_eq!(meaning(app, &after), meaning(app, &file("connected").unwrap()), "{label}:\n{after}");
                if let Some(b) = &before {
                    assert_lines_kept(&label, b, &after);
                    assert_eq!(fs::read_to_string(&backups(&path)[0]).unwrap(), *b, "{label}: bản sao lưu");
                }
                assert_eq!(status_of(&f.env, app).status, Status::Connected, "{label}");

                let gone = run(&f, app, Action::Disconnect).unwrap_or_else(|e| panic!("{label}: {e}"));
                assert_eq!(gone.status, Status::NotConnected, "{label}");
                let off = fs::read_to_string(&path).unwrap();
                let want = file("disconnected").unwrap();
                assert_eq!(meaning(app, &off), meaning(app, &want), "{label}:\n{off}");
                assert_lines_kept(&label, &want, &off);
            }
            "connect_or_refuse" => match run(&f, app, Action::Connect) {
                Ok(_) => {
                    let (b, after) = (before.clone().unwrap(), fs::read_to_string(&path).unwrap());
                    let mut got = meaning(app, &after);
                    let key = if app == App::Codex { "mcp_servers" } else { "mcpServers" };
                    assert!(got[key].as_object_mut().unwrap().remove("fontatlas").is_some(), "{label}");
                    assert_eq!(got, meaning(app, &b), "{label}: đổi nghĩa\n{after}");
                    for line in b.lines().filter(|l| l.contains("//") || l.contains("/*") || l.contains('#')) {
                        assert!(after.contains(line.trim()), "{label}: mất chú thích {line}");
                    }
                    wrote_optional.push(label.clone());
                }
                Err(e) => {
                    assert_eq!(e.code, "unreadable", "{label}");
                    untouched(&f);
                }
            },
            "refuse_foreign" | "refuse_unreadable" => {
                let (status, code) =
                    if expect == "refuse_foreign" { (Status::ForeignEntry, "foreign_entry") } else { (Status::Unreadable, "unreadable") };
                assert_eq!(status_of(&f.env, app).status, status, "{label}");
                for action in [Action::Connect, Action::Disconnect] {
                    assert_eq!(preview(&f, app, action).unwrap_err().code, code, "{label}");
                }
                untouched(&f);
            }
            other => panic!("{other}"),
        }
    }
    // JSONC của Claude Desktop và Cursor được giữ nguyên chú thích khi ghi
    assert_eq!(wrote_optional, ["claude_desktop/05_comments_trailing_comma", "cursor/05_comments_trailing_comma"]);
}

#[test]
fn one_line_files_with_urls_are_editable_and_comments_are_never_dropped() {
    let f = fx();
    let path = install(&f, App::Cursor, Some(br#"{"mcpServers":{"web":{"url":"https://example.invalid/mcp"}}}"#));
    run(&f, App::Cursor, Action::Connect).unwrap();
    run(&f, App::Cursor, Action::Disconnect).unwrap();
    assert!(fs::read_to_string(&path).unwrap().contains("https://example.invalid/mcp"));

    // chú thích nằm trong mục của ta: gỡ sẽ làm mất nó nên từ chối, không đổi byte nào
    for (app, text) in [
        (App::Cursor, format!("{{\"mcpServers\":{{\"fontatlas\":{{\n// giữ lại\n\"command\":\"{APP}\",\"args\":[\"--mcp\"]}}}}}}")),
        (App::Codex, format!("[mcp_servers.fontatlas]\n# giữ lại\ncommand = \"{APP}\"\nargs = [\"--mcp\"]\n")),
    ] {
        let f = fx();
        let path = install(&f, app, Some(text.as_bytes()));
        assert_eq!(preview(&f, app, Action::Disconnect).unwrap_err().code, "unreadable", "{app:?}");
        assert_eq!(fs::read_to_string(&path).unwrap(), text);
    }
}

#[test]
fn duplicate_keys_bom_and_oversized_files_are_unreadable() {
    let dup_root = r#"{"mcpServers":{},"mcpServers":{}}"#;
    let dup_servers = r#"{"mcpServers":{"a":{},"a":{}}}"#;
    let bom = "\u{feff}{}";
    let big = format!("{{\"x\":\"{}\"}}", "a".repeat(50 * 1024 * 1024));
    for (label, text) in [("dup root", dup_root), ("dup servers", dup_servers), ("bom", bom), ("big", big.as_str()), ("array", "[]"), ("empty", "")] {
        let f = fx();
        let path = install(&f, App::Cursor, Some(text.as_bytes()));
        assert_eq!(status_of(&f.env, App::Cursor).status, Status::Unreadable, "{label}");
        assert_eq!(preview(&f, App::Cursor, Action::Connect).unwrap_err().code, "unreadable", "{label}");
        assert_eq!(fs::read(&path).unwrap(), text.as_bytes(), "{label}");
    }
}

#[test]
fn status_never_writes_or_runs_anything_and_reports_not_installed() {
    let f = fx();
    let all = ai::status(&f.env);
    assert_eq!(all.len(), 4);
    assert!(all.iter().all(|s| s.status == Status::NotInstalled && s.method == AiMethodDto::None && s.config_path.is_none()));
    assert_eq!(preview(&f, App::Cursor, Action::Connect).unwrap_err().code, "not_installed");
    assert_eq!(fs::read_dir(&f.env.home).unwrap().count(), 0, "đọc trạng thái không tạo gì");

    // phát hiện bằng bundle id trong app_roots
    let plist = f.env.app_roots[0].join("Claude.app/Contents/Info.plist");
    fs::create_dir_all(plist.parent().unwrap()).unwrap();
    fs::write(&plist, r#"<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.anthropic.claudefordesktop</string></dict></plist>"#).unwrap();
    let d = status_of(&f.env, App::ClaudeDesktop);
    assert_eq!((d.status, d.method), (Status::NotConnected, AiMethodDto::File));
    assert_eq!(d.config_path.as_deref(), Some("~/Library/Application Support/Claude/claude_desktop_config.json"));
    // chưa có cả thư mục: nối thì tạo
    run(&f, App::ClaudeDesktop, Action::Connect).unwrap();
    assert!(f.calls.lock().unwrap().is_empty());
}

#[test]
fn token_is_single_use_and_changes_between_preview_and_apply_are_refused() {
    let f = fx();
    let path = install(&f, App::Cursor, Some(b"{}"));
    assert_eq!(ai::apply(&f.env, &f.store, "bia-ra").unwrap_err().code, "bad_token");

    let p = preview(&f, App::Cursor, Action::Connect).unwrap();
    assert!(p.will_backup);
    assert_eq!(p.target, "~/.cursor/mcp.json");
    assert!(p.addition.contains("\"type\": \"stdio\"") && p.addition.contains(APP), "{}", p.addition);
    fs::write(&path, b"{\"moi\": 1}").unwrap();
    assert_eq!(ai::apply(&f.env, &f.store, &p.token).unwrap_err().code, "changed");
    assert_eq!(fs::read(&path).unwrap(), b"{\"moi\": 1}");
    assert_eq!(ai::apply(&f.env, &f.store, &p.token).unwrap_err().code, "bad_token", "token đã tiêu");

    let p = preview(&f, App::Cursor, Action::Connect).unwrap();
    ai::apply(&f.env, &f.store, &p.token).unwrap();
    assert_eq!(ai::apply(&f.env, &f.store, &p.token).unwrap_err().code, "bad_token");
    // đã nối rồi: không nối nữa
    assert_eq!(preview(&f, App::Cursor, Action::Connect).unwrap_err().code, "changed");
}

#[cfg(unix)]
#[test]
fn symlink_permissions_and_odd_home_paths_are_preserved() {
    use std::os::unix::fs::PermissionsExt;
    let mode = |p: &Path| fs::metadata(p).unwrap().permissions().mode() & 0o777;
    let outer = tempfile::tempdir().unwrap();
    let home = outer.path().join("nhà thử có dấu – 2");
    fs::create_dir_all(&home).unwrap();
    let mut f = fx();
    f.env = Env::under(&home, APP.into(), f.env.run_cli.clone());

    // file mới: 0600
    let desktop = install(&f, App::ClaudeDesktop, None);
    let p = preview(&f, App::ClaudeDesktop, Action::Connect).unwrap();
    assert!(!p.will_backup);
    let done = ai::apply(&f.env, &f.store, &p.token).unwrap();
    assert_eq!((done.backup_path, mode(&desktop)), (None, 0o600));

    // symlink: link còn là link, đích được ghi, quyền giữ nguyên, bản sao lưu nằm cạnh link
    let cursor = config(&f.env, App::Cursor);
    fs::create_dir_all(cursor.parent().unwrap()).unwrap();
    let real = home.join("dotfiles/mcp.json");
    fs::create_dir_all(real.parent().unwrap()).unwrap();
    fs::write(&real, "{}\n").unwrap();
    fs::set_permissions(&real, fs::Permissions::from_mode(0o640)).unwrap();
    std::os::unix::fs::symlink("../dotfiles/mcp.json", &cursor).unwrap();
    let done = run(&f, App::Cursor, Action::Connect).unwrap();
    assert!(fs::symlink_metadata(&cursor).unwrap().file_type().is_symlink());
    assert!(fs::read_to_string(&real).unwrap().contains("fontatlas"));
    assert_eq!(mode(&real), 0o640);
    let saved = backups(&cursor);
    assert_eq!(saved.len(), 1);
    assert_eq!(mode(&saved[0]), 0o640);
    assert!(done.backup_path.unwrap().starts_with("~/.cursor/mcp.json.fontatlas-backup-"));
    assert_eq!(backups(&real).len(), 0);
    let left: Vec<_> = fs::read_dir(real.parent().unwrap()).unwrap().flatten().collect();
    assert_eq!(left.len(), 1, "không còn file tạm");
}

#[test]
fn only_three_backups_of_that_file_are_kept() {
    let f = fx();
    let path = install(&f, App::Cursor, Some(b"{}"));
    let mine = path.with_file_name("mcp.json.fontatlas-backup-ghi-chu");
    fs::write(&mine, "của người dùng").unwrap();
    for i in 0..6 {
        run(&f, App::Cursor, if i % 2 == 0 { Action::Connect } else { Action::Disconnect }).unwrap();
    }
    let all = backups(&path);
    assert_eq!(all.len(), 4, "{all:?}");
    assert!(all.contains(&mine));
    // bản mới nhất là nội dung ngay trước lần ghi cuối (đang nối)
    let newest = all.iter().filter(|p| **p != mine).max().unwrap();
    assert!(fs::read_to_string(newest).unwrap().contains("fontatlas"));
}

#[test]
fn unstable_app_locations_are_refused_for_connect_only() {
    let temp = std::env::temp_dir().join("Font Atlas.app/Contents/MacOS/app");
    for command in [
        PathBuf::from("/Users/x/code/target/debug/app"),
        PathBuf::from("/private/var/folders/ab/T/AppTranslocation/1/d/Font Atlas.app/Contents/MacOS/app"),
        PathBuf::from("/tmp/Font Atlas.app/Contents/MacOS/app"),
        temp,
    ] {
        assert!(!sys::is_stable_location(&command), "{command:?}");
        let mut f = fx();
        f.env.app_command = command;
        install(&f, App::Cursor, Some(b"{}"));
        assert_eq!(preview(&f, App::Cursor, Action::Connect).unwrap_err().code, "unstable_location");
    }
    // HOME ở ổ ngoài là bình thường
    assert!(sys::is_stable_location(Path::new("/Volumes/Data/Users/x/Applications/Font Atlas.app/Contents/MacOS/app")));
    assert!(sys::is_stable_location(Path::new(APP)));
}

#[test]
fn private_runs_refuse_a_missing_or_real_home() {
    let (real, other) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let reals = [real.path().to_path_buf()];
    let code = |fake: Option<&Path>| sys::isolated_home(fake.map(Path::as_os_str), &reals).map_err(|e| e.code);
    assert_eq!(code(None), Err("isolated_build".into()));
    assert_eq!(code(Some(Path::new(""))), Err("isolated_build".into()));
    assert_eq!(code(Some(real.path())), Err("isolated_build".into()));
    assert_eq!(code(Some(&other.path().join("khong-co"))), Err("isolated_build".into()));
    #[cfg(unix)]
    {
        let link = other.path().join("link");
        std::os::unix::fs::symlink(real.path(), &link).unwrap();
        assert_eq!(code(Some(&link)), Err("isolated_build".into()));
    }
    // firmlink: cùng thư mục dưới tên khác mà `canonicalize` giữ nguyên
    #[cfg(target_os = "macos")]
    {
        let via_data = Path::new("/System/Volumes/Data").join(fs::canonicalize(real.path()).unwrap().strip_prefix("/").unwrap());
        assert!(via_data.is_dir(), "{via_data:?}");
        assert_eq!(code(Some(&via_data)), Err("isolated_build".into()));
    }
    assert_eq!(code(Some(other.path())), Ok(fs::canonicalize(other.path()).unwrap()));
}

#[test]
fn cli_environment_is_overridden() {
    let f = fx();
    f.env.call(Path::new("/x/claude"), &["mcp"]);
    let call = f.calls.lock().unwrap()[0].clone();
    let cmd = call.command();
    let envs: std::collections::HashMap<_, _> = cmd.get_envs().map(|(k, v)| (k.to_str().unwrap().to_string(), v.map(|v| v.to_owned()))).collect();
    assert_eq!(envs["HOME"].as_deref(), Some(f.env.home.as_os_str()));
    assert_eq!(envs["CODEX_HOME"].as_deref(), Some(f.env.codex_home.as_os_str()));
    assert_eq!(envs["CLAUDE_CONFIG_DIR"], None, "phải bị bỏ");
    assert_eq!(cmd.get_current_dir(), Some(f.env.home.as_path()));
}

#[cfg(unix)]
#[test]
fn cli_runner_passes_arguments_unsplit_and_times_out() {
    let dir = tempfile::tempdir().unwrap();
    let env = Env::under(dir.path(), APP.into(), Arc::new(|c| sys::run_with_timeout(c, Duration::from_secs(10))));
    let fake = dir.path().join("fake-cli");
    script(&fake, "printf '%s|' \"$HOME\" \"$@\" > out");
    assert!(env.call(&fake, &["a b", "--mcp"]));
    assert_eq!(fs::read_to_string(dir.path().join("out")).unwrap(), format!("{}|a b|--mcp|", dir.path().display()));
    script(&fake, "exec sleep 30");
    let slow = Env::under(dir.path(), APP.into(), Arc::new(|c| sys::run_with_timeout(c, Duration::from_millis(200))));
    assert!(!slow.call(&fake, &[]));
}

// ---------- đường CLI (CLI giả trong tiến trình) ----------

/// CLI giả: sửa file như `claude`/`codex` thật. `fail_add`: mọi lệnh add thất bại.
fn with_fake_cli(f: &mut Fx, app: App, fail_add: bool) {
    let calls = f.calls.clone();
    let path = config(&f.env, app);
    f.env.run_cli = Arc::new(move |c| {
        calls.lock().unwrap().push(c.clone());
        let format = if app == App::Codex { ai::doc::Format::Toml } else { ai::doc::Format::Json { typed: false } };
        let text = fs::read_to_string(&path).ok();
        let new = if c.args[1] == "add" {
            if fail_add {
                return false;
            }
            ai::doc::connect(format, text.as_deref(), &c.args[c.args.len() - 2]).ok()
        } else {
            text.and_then(|t| ai::doc::disconnect(format, &t).ok())
        };
        new.is_some_and(|n| fs::write(&path, n).is_ok())
    });
}

fn verbs(f: &Fx) -> Vec<String> {
    f.calls.lock().unwrap().iter().map(|c| c.args[1].clone()).collect()
}

const STALE: &str = r#"{"mcpServers":{"fontatlas":{"command":"/Applications/Old/Font Atlas.app/Contents/MacOS/app","args":["--mcp"]},"other":{"env":{"TOKEN":"secret-giu-nguyen"}}},"projects":{}}"#;

#[test]
fn claude_code_goes_through_its_cli() {
    let mut f = fx();
    let path = install(&f, App::ClaudeCode, Some(b"{}"));
    with_fake_cli(&mut f, App::ClaudeCode, false);
    let p = preview(&f, App::ClaudeCode, Action::Connect).unwrap();
    assert_eq!(p.method, AiMethodDto::Cli);
    assert_eq!(p.target, format!("claude mcp add --transport stdio --scope user fontatlas -- '{APP}' --mcp"));
    let done = ai::apply(&f.env, &f.store, &p.token).unwrap();
    assert_eq!(done.status, Status::Connected);
    assert_eq!(fs::read(&backups(&path)[0]).unwrap(), b"{}", "sao lưu file CLI sẽ sửa");
    let call = f.calls.lock().unwrap()[0].clone();
    assert_eq!(call.program, f.env.cli_search_paths[0].join("claude"));
    assert_eq!(call.args, ["mcp", "add", "--transport", "stdio", "--scope", "user", "fontatlas", "--", APP, "--mcp"]);
    run(&f, App::ClaudeCode, Action::Disconnect).unwrap();
    assert_eq!(f.calls.lock().unwrap()[1].args, ["mcp", "remove", "--scope", "user", "fontatlas"]);

    // nối lại: gỡ rồi thêm
    fs::write(&path, STALE).unwrap();
    f.calls.lock().unwrap().clear();
    run(&f, App::ClaudeCode, Action::Connect).unwrap();
    assert_eq!(verbs(&f), ["remove", "add"]);
}

#[test]
fn cli_failures_are_reported_from_what_the_file_says() {
    // add thất bại sau khi đã gỡ mục cũ
    let mut f = fx();
    install(&f, App::ClaudeCode, Some(STALE.as_bytes()));
    with_fake_cli(&mut f, App::ClaudeCode, true);
    let e = run(&f, App::ClaudeCode, Action::Connect).unwrap_err();
    assert_eq!(e.code, "cli_removed_not_added");
    assert!(e.detail.as_ref().unwrap()["backupPath"].as_str().unwrap().contains("fontatlas-backup"));
    assert!(!format!("{e:?}").contains(TOKEN));

    // thoát 0 nhưng không ghi gì
    let f = fx();
    install(&f, App::ClaudeCode, Some(b"{}"));
    assert_eq!(run(&f, App::ClaudeCode, Action::Connect).unwrap_err().code, "cli_failed");
}

#[test]
fn codex_uses_its_cli_when_present_and_never_over_a_foreign_entry() {
    let mut f = fx();
    script(&f.env.cli_search_paths[0].join("codex"), "exit 0");
    let foreign = format!("[mcp_servers.fontatlas]\ncommand = \"/x\"\nenv = {{ TOKEN = \"{TOKEN}\" }}\n");
    let path = install(&f, App::Codex, Some(foreign.as_bytes()));
    with_fake_cli(&mut f, App::Codex, false);
    assert_eq!(status_of(&f.env, App::Codex).method, AiMethodDto::Cli);
    let e = preview(&f, App::Codex, Action::Connect).unwrap_err();
    assert_eq!(e.code, "foreign_entry");
    assert!(!format!("{e:?}").contains(TOKEN));
    // mục lạ xuất hiện SAU khi xem trước: không gọi CLI
    fs::write(&path, "").unwrap();
    let p = preview(&f, App::Codex, Action::Connect).unwrap();
    fs::write(&path, &foreign).unwrap();
    assert_eq!(ai::apply(&f.env, &f.store, &p.token).unwrap_err().code, "changed");
    assert!(f.calls.lock().unwrap().is_empty());

    fs::write(&path, "").unwrap();
    run(&f, App::Codex, Action::Connect).unwrap();
    assert_eq!(f.calls.lock().unwrap()[0].args, ["mcp", "add", "fontatlas", "--", APP, "--mcp"]);
}

#[test]
fn claude_code_status_survives_lone_surrogates_that_file_editors_still_refuse() {
    let text = format!(r#"{{"history":["cut emoji \ud83d"],"mcpServers":{{"fontatlas":{{"command":"{APP}","args":["--mcp"]}}}}}}"#);
    let f = fx();
    install(&f, App::ClaudeCode, Some(text.as_bytes()));
    assert_eq!(status_of(&f.env, App::ClaudeCode).status, Status::Connected);
    assert_eq!(preview(&f, App::ClaudeCode, Action::Disconnect).unwrap().method, AiMethodDto::Cli);
    // đường ta tự sửa file: giữ nguyên là không đọc được
    let path = install(&f, App::Cursor, Some(text.as_bytes()));
    assert_eq!(status_of(&f.env, App::Cursor).status, Status::Unreadable);
    assert_eq!(fs::read_to_string(&path).unwrap(), text);
}

#[test]
fn cli_plans_only_care_about_our_entry_while_file_plans_care_about_the_whole_file() {
    // CLI: phần khác của file đổi giữa xem trước và áp dụng → vẫn áp dụng
    let mut f = fx();
    let path = install(&f, App::ClaudeCode, Some(b"{}"));
    with_fake_cli(&mut f, App::ClaudeCode, false);
    let p = preview(&f, App::ClaudeCode, Action::Connect).unwrap();
    fs::write(&path, r#"{"numStartups": 2}"#).unwrap();
    assert_eq!(ai::apply(&f.env, &f.store, &p.token).unwrap().status, Status::Connected);

    // CLI: mục của ta đổi, hoặc thành mục lạ → `changed`, không gọi CLI
    for now in [STALE.to_string(), r#"{"mcpServers":{"fontatlas":{"command":"/x"}}}"#.to_string(), "{}".to_string()] {
        let p = preview(&f, App::ClaudeCode, Action::Disconnect).unwrap();
        let connected = fs::read(&path).unwrap();
        fs::write(&path, &now).unwrap();
        f.calls.lock().unwrap().clear();
        assert_eq!(ai::apply(&f.env, &f.store, &p.token).unwrap_err().code, "changed", "{now}");
        assert!(f.calls.lock().unwrap().is_empty());
        fs::write(&path, connected).unwrap();
    }

    // file: đổi chỗ khác cũng là `changed`
    let path = install(&f, App::Cursor, Some(b"{}"));
    let p = preview(&f, App::Cursor, Action::Connect).unwrap();
    fs::write(&path, r#"{"khac": 1}"#).unwrap();
    assert_eq!(ai::apply(&f.env, &f.store, &p.token).unwrap_err().code, "changed");
}

#[test]
fn repeated_cli_failures_do_not_push_out_the_original_backup_and_relink_shows_both_commands() {
    let mut f = fx();
    let path = install(&f, App::ClaudeCode, Some(b"{}"));
    for _ in 0..4 {
        assert_eq!(run(&f, App::ClaudeCode, Action::Connect).unwrap_err().code, "cli_failed");
    }
    assert_eq!(backups(&path).len(), 1);

    fs::write(&path, STALE).unwrap();
    with_fake_cli(&mut f, App::ClaudeCode, false);
    let p = preview(&f, App::ClaudeCode, Action::Connect).unwrap();
    assert_eq!(
        p.target,
        format!("claude mcp remove --scope user fontatlas\nclaude mcp add --transport stdio --scope user fontatlas -- '{APP}' --mcp")
    );
}

#[test]
fn nothing_returned_to_the_ui_contains_other_content_from_the_file() {
    let f = fx();
    let text = format!(r#"{{"mcpServers":{{"other":{{"env":{{"TOKEN":"{TOKEN}"}}}},"fontatlas":{{"command":"{APP}","args":["--mcp","{TOKEN}"],"env":{{"K":"{TOKEN}"}}}}}}}}"#);
    install(&f, App::Cursor, Some(text.as_bytes()));
    let p = preview(&f, App::Cursor, Action::Disconnect).unwrap();
    let done = ai::apply(&f.env, &f.store, &p.token).unwrap();
    let said = format!("{}{}{}", serde_json::to_string(&ai::status(&f.env)).unwrap(), serde_json::to_string(&p).unwrap(), serde_json::to_string(&done).unwrap());
    assert!(!said.contains(TOKEN), "{said}");
}

#[test]
fn mcp_switches_round_trip_with_the_values_the_server_reads() {
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    boot::run_boot(&st);
    let now = settings::get_settings(&st).unwrap();
    assert_eq!((now.ai_mcp_read, now.ai_mcp_cases, now.ai_mcp_open_only), (true, false, false));
    let raw = |k: &str| st.with_user(|u| Ok(u.setting(k)?)).unwrap();
    let patch = SettingsPatchDto { ai_mcp_read: Some(false), ai_mcp_cases: Some(true), ai_mcp_open_only: Some(true), ..Default::default() };
    let now = settings::set_settings(&st, patch).unwrap();
    assert_eq!((now.ai_mcp_read, now.ai_mcp_cases, now.ai_mcp_open_only), (false, true, true));
    assert_eq!(
        [raw("ai_mcp_read"), raw("ai_mcp_cases"), raw("ai_mcp_open_only")],
        [Some("0".into()), Some("1".into()), Some("1".into())]
    );
}

#[test]
fn commands_use_the_injected_environment() {
    let d = tempfile::tempdir().unwrap();
    let st = AppState::new(AppDirs::under(&d.path().join("data")), Box::new(NoActivation));
    let f = fx();
    install(&f, App::Cursor, None);
    st.ai.use_env(f.env.clone());
    assert_eq!(ai::ai_apps_status(&st).unwrap().len(), 4);
    let p = ai::ai_connect_preview(&st, App::Cursor, Action::Connect).unwrap();
    assert_eq!(ai::ai_connect_apply(&st, &p.token).unwrap().status, Status::Connected);
}

#[test]
fn copyable_config_is_valid_json_and_writes_nothing() {
    let mut f = fx();
    let v: Value = serde_json::from_str(&ai::config_snippet(&f.env).unwrap()).unwrap();
    assert_eq!(v["mcpServers"]["fontatlas"], json!({ "command": APP, "args": ["--mcp"] }));
    for app in [App::ClaudeDesktop, App::ClaudeCode, App::Cursor, App::Codex] {
        assert!(!config(&f.env, app).exists());
    }
    f.env.app_command = PathBuf::from("/Users/x/code/target/debug/app");
    assert_eq!(ai::config_snippet(&f.env).unwrap_err().code, "unstable_location");
}
