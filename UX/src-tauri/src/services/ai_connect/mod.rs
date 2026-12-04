//! "Kết nối AI": phát hiện app AI trên máy, nối/gỡ server MCP `fontatlas` sau khi người dùng xem trước và xác nhận.
//! Thiết kế: docs/team/plans/2026-12-01-ai-connect-design.md. Không ghi nội dung cấu hình vào log, lỗi hay phản hồi.
pub mod doc;
pub mod env;
pub mod fsio;

use std::collections::{HashSet, VecDeque};
use std::hash::{BuildHasher, RandomState};
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock, PoisonError};

use serde_json::json;

use crate::dto::ai::{AiActionDto, AiAppIdDto, AiAppStatusDto, AiApplyDto, AiMethodDto, AiPreviewDto, AiStatusDto};
use crate::error::CmdError;
use crate::state::AppState;
use doc::{Entry, Format, MCP_ARG, SERVER};
pub use env::Env;

const APPS: [AiAppIdDto; 4] = [AiAppIdDto::ClaudeDesktop, AiAppIdDto::ClaudeCode, AiAppIdDto::Cursor, AiAppIdDto::Codex];
/// Số lượt xem trước còn chờ xác nhận được giữ lại.
const MAX_PLANS: usize = 16;

/// Kế hoạch đã xem trước, nằm ở phía Rust: giao diện chỉ cầm token.
struct Plan {
    app: AiAppIdDto,
    action: AiActionDto,
    hash: Option<blake3::Hash>,
    cli: Option<PathBuf>,
}

#[derive(Default)]
pub struct AiConnect {
    plans: Mutex<VecDeque<(String, Plan)>>,
    applying: Mutex<()>,
    /// Môi trường tiêm sẵn (test). Trống: lấy từ tiến trình ở mỗi lần gọi.
    env: OnceLock<Env>,
}

impl AiConnect {
    pub fn use_env(&self, env: Env) {
        let _ = self.env.set(env);
    }

    fn env(&self) -> Result<Env, CmdError> {
        match self.env.get() {
            Some(e) => Ok(e.clone()),
            None => Env::from_process(),
        }
    }
}

pub fn ai_apps_status(state: &AppState) -> Result<Vec<AiAppStatusDto>, CmdError> {
    Ok(status(&state.ai.env()?))
}

pub fn ai_connect_preview(state: &AppState, app: AiAppIdDto, action: AiActionDto) -> Result<AiPreviewDto, CmdError> {
    preview(&state.ai.env()?, &state.ai, app, action)
}

pub fn ai_connect_apply(state: &AppState, token: &str) -> Result<AiApplyDto, CmdError> {
    apply(&state.ai.env()?, &state.ai, token)
}

/// Cấu hình MCP để người dùng tự chép (app chưa được phát hiện). Không đọc hay ghi file cấu hình nào.
pub fn ai_config_snippet(state: &AppState) -> Result<String, CmdError> {
    config_snippet(&state.ai.env()?)
}

pub fn config_snippet(env: &Env) -> Result<String, CmdError> {
    let command = env.app_command.to_str().filter(|_| env::is_stable_location(&env.app_command)).ok_or_else(|| fail("unstable_location"))?;
    Ok(doc::full_snippet(command))
}

fn fail(code: &str) -> CmdError {
    CmdError::new(code, code)
}

fn name_of(app: AiAppIdDto) -> &'static str {
    match app {
        AiAppIdDto::ClaudeDesktop => "Claude Desktop",
        AiAppIdDto::ClaudeCode => "Claude Code",
        AiAppIdDto::Cursor => "Cursor",
        AiAppIdDto::Codex => "Codex / ChatGPT",
    }
}

fn format_of(app: AiAppIdDto) -> Format {
    match app {
        AiAppIdDto::ClaudeDesktop | AiAppIdDto::ClaudeCode => Format::Json { typed: false },
        AiAppIdDto::Cursor => Format::Json { typed: true },
        AiAppIdDto::Codex => Format::Toml,
    }
}

struct Seen {
    cli: Option<PathBuf>,
    config: PathBuf,
    bytes: Option<Vec<u8>>,
    status: AiStatusDto,
    /// Lệnh trong mục của ta (nếu có).
    command: Option<String>,
}

impl Seen {
    fn method(&self, app: AiAppIdDto) -> AiMethodDto {
        match app {
            _ if self.status == AiStatusDto::NotInstalled => AiMethodDto::None,
            AiAppIdDto::ClaudeCode => AiMethodDto::Cli,
            AiAppIdDto::Codex if self.cli.is_some() => AiMethodDto::Cli,
            _ => AiMethodDto::File,
        }
    }

    fn text(&self) -> Option<&str> {
        self.bytes.as_deref().and_then(|b| std::str::from_utf8(b).ok())
    }

    /// Điều phải còn nguyên giữa xem trước và áp dụng. Đường file: cả nội dung. Đường CLI: chỉ trạng thái và lệnh của mục
    /// `fontatlas` (vd Claude Code ghi `~/.claude.json` liên tục vì lý do khác).
    fn fingerprint(&self, app: AiAppIdDto) -> Option<blake3::Hash> {
        match self.method(app) {
            AiMethodDto::Cli => Some(blake3::hash(format!("{:?}\0{:?}", self.status, self.command).as_bytes())),
            _ => self.bytes.as_deref().map(blake3::hash),
        }
    }
}

/// Đọc trạng thái. KHÔNG bao giờ ghi và không chạy CLI nào.
fn look(env: &Env, app: AiAppIdDto, bundles: &HashSet<String>) -> Seen {
    let support = env.home.join("Library/Application Support/Claude");
    let (installed, cli, config) = match app {
        AiAppIdDto::ClaudeDesktop => {
            (bundles.contains("com.anthropic.claudefordesktop") || support.is_dir(), None, support.join("claude_desktop_config.json"))
        }
        AiAppIdDto::ClaudeCode => {
            let cli = env.find_cli("claude", &[]);
            (cli.is_some(), cli, env.home.join(".claude.json"))
        }
        AiAppIdDto::Cursor => {
            let dir = env.home.join(".cursor");
            (bundles.contains("com.todesktop.230313mzl4w4u92") || dir.is_dir(), None, dir.join("mcp.json"))
        }
        AiAppIdDto::Codex => {
            let bundled: Vec<PathBuf> = env.app_roots.iter().map(|r| r.join("ChatGPT.app/Contents/Resources")).collect();
            let cli = env.find_cli("codex", &bundled);
            let installed = cli.is_some() || bundles.contains("com.openai.codex") || env.codex_home.is_dir();
            (installed, cli, env.codex_home.join("config.toml"))
        }
    };
    let mut seen = Seen { cli, config, bytes: None, status: AiStatusDto::NotInstalled, command: None };
    if !installed {
        return seen;
    }
    seen.status = match fsio::read(&seen.config) {
        Err(_) => AiStatusDto::Unreadable,
        Ok(None) => AiStatusDto::NotConnected,
        Ok(Some(bytes)) => {
            // Claude Code: ta chỉ đọc file này (CLI ghi), nên bỏ qua được surrogate lẻ
            let entry = std::str::from_utf8(&bytes).ok().map(|t| match app {
                AiAppIdDto::ClaudeCode => doc::inspect(format_of(app), &doc::replace_lone_surrogates(t)),
                _ => doc::inspect(format_of(app), t),
            });
            seen.bytes = Some(bytes);
            match entry {
                Some(Ok(Entry::Absent)) => AiStatusDto::NotConnected,
                Some(Ok(Entry::Foreign)) => AiStatusDto::ForeignEntry,
                Some(Ok(Entry::Ours { command })) => {
                    let current = env.app_command.to_str() == Some(command.as_str());
                    seen.command = Some(command);
                    if current { AiStatusDto::Connected } else { AiStatusDto::NeedsRelink }
                }
                _ => AiStatusDto::Unreadable,
            }
        }
    };
    seen
}

pub fn status(env: &Env) -> Vec<AiAppStatusDto> {
    let bundles = env.installed_bundles();
    APPS.iter()
        .map(|&app| {
            let seen = look(env, app, &bundles);
            AiAppStatusDto {
                id: app,
                name: name_of(app).into(),
                status: seen.status,
                method: seen.method(app),
                config_path: (seen.status != AiStatusDto::NotInstalled).then(|| env.display(&seen.config)),
            }
        })
        .collect()
}

/// Hành động có hợp với trạng thái hiện tại không.
fn allowed(status: AiStatusDto, action: AiActionDto) -> Result<(), CmdError> {
    use AiStatusDto as S;
    match (status, action) {
        (S::NotInstalled, _) => Err(fail("not_installed")),
        (S::ForeignEntry, _) => Err(fail("foreign_entry")),
        (S::Unreadable, _) => Err(fail("unreadable")),
        (S::NotConnected | S::NeedsRelink, AiActionDto::Connect) | (S::Connected | S::NeedsRelink, AiActionDto::Disconnect) => Ok(()),
        _ => Err(fail("changed")),
    }
}

/// Nội dung sẽ có sau thao tác. Với đường CLI chỉ dùng để từ chối trước những file không chắc sửa đúng.
fn edited(app: AiAppIdDto, action: AiActionDto, seen: &Seen, command: &str) -> Result<String, CmdError> {
    let format = format_of(app);
    match action {
        AiActionDto::Connect => doc::connect(format, seen.text(), command),
        AiActionDto::Disconnect => doc::disconnect(format, seen.text().unwrap_or("")),
    }
    .map_err(|_| fail("unreadable"))
}

fn cli_args(app: AiAppIdDto, action: AiActionDto, command: &str) -> Vec<String> {
    let v: Vec<&str> = match (app, action) {
        (AiAppIdDto::ClaudeCode, AiActionDto::Connect) => vec!["mcp", "add", "--transport", "stdio", "--scope", "user", SERVER, "--", command, MCP_ARG],
        (AiAppIdDto::ClaudeCode, AiActionDto::Disconnect) => vec!["mcp", "remove", "--scope", "user", SERVER],
        (_, AiActionDto::Connect) => vec!["mcp", "add", SERVER, "--", command, MCP_ARG],
        (_, AiActionDto::Disconnect) => vec!["mcp", "remove", SERVER],
    };
    v.into_iter().map(str::to_string).collect()
}

fn command_line(program: &str, args: &[String]) -> String {
    let quote = |a: &String| if a.contains([' ', '\'']) { format!("'{}'", a.replace('\'', "'\\''")) } else { a.clone() };
    std::iter::once(program.to_string()).chain(args.iter().map(quote)).collect::<Vec<_>>().join(" ")
}

fn new_token() -> String {
    // `RandomState` được gieo từ nguồn ngẫu nhiên của hệ điều hành
    format!("{:016x}{:016x}", RandomState::new().hash_one(1u8), RandomState::new().hash_one(2u8))
}

pub fn preview(env: &Env, store: &AiConnect, app: AiAppIdDto, action: AiActionDto) -> Result<AiPreviewDto, CmdError> {
    let seen = look(env, app, &env.installed_bundles());
    allowed(seen.status, action)?;
    let command = env.app_command.to_str().ok_or_else(|| fail("unstable_location"))?;
    if action == AiActionDto::Connect && !env::is_stable_location(&env.app_command) {
        return Err(fail("unstable_location"));
    }
    let method = seen.method(app);
    // Claude Code: file do chính CLI quản, không dựng lại ở đây
    if app != AiAppIdDto::ClaudeCode {
        edited(app, action, &seen, command)?;
    }
    let shown = match action {
        AiActionDto::Connect => command,
        AiActionDto::Disconnect => seen.command.as_deref().unwrap_or(command),
    };
    let target = match (method, &seen.cli) {
        (AiMethodDto::Cli, Some(cli)) => {
            let program = cli.file_name().unwrap_or_default().to_string_lossy();
            let line = |action| command_line(&program, &cli_args(app, action, command));
            if removes_first(app, action, seen.status) { format!("{}\n{}", line(AiActionDto::Disconnect), line(action)) } else { line(action) }
        }
        _ => env.display(&seen.config),
    };
    let dto = AiPreviewDto {
        token: new_token(),
        action,
        method,
        target,
        addition: doc::snippet(format_of(app), shown),
        will_backup: seen.bytes.is_some(),
    };
    let mut plans = store.plans.lock().unwrap_or_else(PoisonError::into_inner);
    plans.push_back((dto.token.clone(), Plan { app, action, hash: seen.fingerprint(app), cli: seen.cli }));
    while plans.len() > MAX_PLANS {
        plans.pop_front();
    }
    Ok(dto)
}

pub fn apply(env: &Env, store: &AiConnect, token: &str) -> Result<AiApplyDto, CmdError> {
    let _one_at_a_time = store.applying.lock().unwrap_or_else(PoisonError::into_inner);
    let plan = {
        let mut plans = store.plans.lock().unwrap_or_else(PoisonError::into_inner);
        let at = plans.iter().position(|(t, _)| t == token).ok_or_else(|| fail("bad_token"))?;
        plans.remove(at).ok_or_else(|| fail("bad_token"))?.1
    };
    let bundles = env.installed_bundles();
    let seen = look(env, plan.app, &bundles);
    if seen.fingerprint(plan.app) != plan.hash || seen.cli != plan.cli {
        return Err(fail("changed"));
    }
    allowed(seen.status, plan.action)?;
    let command = env.app_command.to_str().ok_or_else(|| fail("unstable_location"))?;
    if plan.action == AiActionDto::Connect && !env::is_stable_location(&env.app_command) {
        return Err(fail("unstable_location"));
    }
    let method = seen.method(plan.app);
    let new_text = match method {
        AiMethodDto::File => Some(edited(plan.app, plan.action, &seen, command)?),
        _ => None,
    };
    let backup = match &seen.bytes {
        Some(bytes) => Some(fsio::backup(&seen.config, bytes).map_err(|_| fail("io_failed"))?),
        None => None,
    };
    let backup_path = backup.map(|p| env.display(&p));
    let with_backup = |e: CmdError| e.with_detail(json!({ "backupPath": backup_path }));
    let want = match plan.action {
        AiActionDto::Connect => AiStatusDto::Connected,
        AiActionDto::Disconnect => AiStatusDto::NotConnected,
    };
    match new_text {
        Some(text) => {
            // kiểm lần cuối ngay trước khi ghi
            if fsio::read(&seen.config).map_err(|_| fail("io_failed"))?.as_deref().map(blake3::hash) != plan.hash {
                return Err(with_backup(fail("changed")));
            }
            fsio::write_atomic(&seen.config, text.as_bytes()).map_err(|_| with_backup(fail("io_failed")))?;
            if look(env, plan.app, &bundles).status != want {
                return Err(with_backup(fail("io_failed")));
            }
        }
        None => run_cli(env, &plan, &seen, command, want, &bundles).map_err(with_backup)?,
    }
    Ok(AiApplyDto { status: want, backup_path })
}

/// `claude mcp add` không đè: nối lại phải gỡ trước. `codex mcp add` đè luôn (mục lạ đã bị chặn từ trước).
fn removes_first(app: AiAppIdDto, action: AiActionDto, status: AiStatusDto) -> bool {
    app == AiAppIdDto::ClaudeCode && action == AiActionDto::Connect && status == AiStatusDto::NeedsRelink
}

/// Sau mỗi lệnh đọc lại file để xác nhận, không tin mã thoát.
fn run_cli(env: &Env, plan: &Plan, seen: &Seen, command: &str, want: AiStatusDto, bundles: &HashSet<String>) -> Result<(), CmdError> {
    let cli = seen.cli.as_deref().ok_or_else(|| fail("cli_failed"))?;
    if plan.app == AiAppIdDto::Codex {
        // `codex` từ chối CODEX_HOME chưa tồn tại
        std::fs::create_dir_all(&env.codex_home).map_err(|_| fail("io_failed"))?;
    }
    let run = |action| {
        let args = cli_args(plan.app, action, command);
        env.call(cli, &args.iter().map(String::as_str).collect::<Vec<_>>());
        look(env, plan.app, bundles).status
    };
    if removes_first(plan.app, plan.action, seen.status) && run(AiActionDto::Disconnect) != AiStatusDto::NotConnected {
        return Err(fail("cli_failed"));
    }
    let after = run(plan.action);
    if after == want {
        return Ok(());
    }
    let lost = seen.status == AiStatusDto::NeedsRelink && plan.action == AiActionDto::Connect && after == AiStatusDto::NotConnected;
    Err(fail(if lost { "cli_removed_not_added" } else { "cli_failed" }))
}
