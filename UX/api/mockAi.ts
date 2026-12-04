import { CmdError } from './types';
import type { AiActionDto, AiAppIdDto, AiAppStatusDto, AiApplyDto, AiMethodDto, AiPreviewDto, AiStatusDto } from './types';

/** "Kết nối AI" (mock, gương services/ai_connect): HOME giả trong bộ nhớ, không đụng file nào. */
export type MockAiOptions = {
  /** Bản chạy riêng không có HOME giả: mọi lệnh ném `isolated_build`. */
  isolated?: boolean;
  status?: Partial<Record<AiAppIdDto, AiStatusDto>>;
  previewError?: string;
  /** Ném đúng MỘT lần ở lần apply kế tiếp. */
  applyError?: string;
};

const APPS: Array<{ id: AiAppIdDto; name: string; method: AiMethodDto; config: string }> = [
  { id: 'claude_desktop', name: 'Claude Desktop', method: 'file', config: '~/Library/Application Support/Claude/claude_desktop_config.json' },
  { id: 'claude_code', name: 'Claude Code', method: 'cli', config: '~/.claude.json' },
  { id: 'cursor', name: 'Cursor', method: 'file', config: '~/.cursor/mcp.json' },
  { id: 'codex', name: 'Codex / ChatGPT', method: 'file', config: '~/.codex/config.toml' },
];
const COMMAND = '/Applications/Font Atlas.app/Contents/MacOS/app';

export function createMockAi(o: MockAiOptions = {}) {
  const state: Record<AiAppIdDto, AiStatusDto> = { claude_desktop: 'not_connected', claude_code: 'connected', cursor: 'needs_relink', codex: 'not_installed', ...o.status };
  const plans = new Map<string, { app: AiAppIdDto; action: AiActionDto }>();
  let applyError = o.applyError;
  let next = 0;
  const refuse = () => { if (o.isolated) throw new CmdError('isolated_build', 'isolated_build'); };
  const find = (id: AiAppIdDto) => APPS.find(a => a.id === id)!;
  return {
    async aiAppsStatus(): Promise<AiAppStatusDto[]> {
      refuse();
      return APPS.map(a => ({ id: a.id, name: a.name, status: state[a.id], method: state[a.id] === 'not_installed' ? 'none' : a.method, configPath: state[a.id] === 'not_installed' ? null : a.config }));
    },
    async aiConfigSnippet(): Promise<string> {
      refuse();
      return `{\n  "mcpServers": {\n    "fontatlas": {\n      "command": "${COMMAND}",\n      "args": ["--mcp"]\n    }\n  }\n}`;
    },
    async aiConnectPreview(appId: AiAppIdDto, action: AiActionDto): Promise<AiPreviewDto> {
      refuse();
      if (o.previewError) throw new CmdError(o.previewError, o.previewError);
      const app = find(appId);
      const token = `mock-${++next}`;
      plans.set(token, { app: appId, action });
      const cli = (verb: AiActionDto) => (verb === 'connect' ? `claude mcp add --transport stdio --scope user fontatlas -- '${COMMAND}' --mcp` : 'claude mcp remove --scope user fontatlas');
      const target = app.method !== 'cli' ? app.config : state[appId] === 'needs_relink' && action === 'connect' ? `${cli('disconnect')}\n${cli('connect')}` : cli(action);
      const addition = appId === 'codex'
        ? `[mcp_servers.fontatlas]\ncommand = "${COMMAND}"\nargs = ["--mcp"]`
        : `"fontatlas": {\n  "command": "${COMMAND}",\n  "args": ["--mcp"]\n}`;
      return { token, action, method: app.method, target, addition, willBackup: true };
    },
    async aiConnectApply(token: string): Promise<AiApplyDto> {
      refuse();
      const plan = plans.get(token);
      if (!plan) throw new CmdError('bad_token', 'bad_token');
      plans.delete(token);
      if (applyError) { const code = applyError; applyError = undefined; throw new CmdError(code, code, { backupPath: `${find(plan.app).config}.fontatlas-backup-20261201-101500` }); }
      state[plan.app] = plan.action === 'connect' ? 'connected' : 'not_connected';
      return { status: state[plan.app], backupPath: `${find(plan.app).config}.fontatlas-backup-20261201-101500` };
    },
  };
}
