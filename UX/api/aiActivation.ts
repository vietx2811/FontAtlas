import { CmdError } from './types';

/**
 * "AI bật/tắt font" (MCP v2 M2). Lệnh Tauri CHƯA có (02 sẽ chốt tên + bindings): kiểu viết tay ở đây, bản chạy thật ném
 * CmdError('unsupported') cho tới lúc đó và giao diện ẩn nhật ký. Mã bỏ qua/lỗi là code, không phải câu chữ.
 */
export type AiActivationAction = 'activate' | 'deactivate';
/** Lý do một font bị bỏ qua: mỗi mã có chuỗi `ai.skip.<mã>`. */
export type AiSkipCode = 'adobe_managed' | 'file_missing' | 'cloud_not_downloaded' | 'rate_limited';
export type AiActivationEvent = { logId: number; app: string; action: AiActivationAction; done: number; skipped: number; failed: number; /** epoch giây: hết hạn nút Hoàn tác trên toast */ undoUntil: number };
export type AiLogEntry = {
  id: number; /** epoch giây */ at: number; app: string; action: AiActivationAction; done: number; skipped: number; failed: number;
  skipCodes: AiSkipCode[]; undone: boolean;
};
export type AiLogPage = { total: number; entries: AiLogEntry[] };

/** Cài đặt `ai_mcp_activate` (CHỜ 02 thêm `aiMcpActivate` vào SettingsDto); mặc định BẬT: chưa có giá trị thì coi như bật. */
export const aiActivateOn = (s: object): boolean => (s as { aiMcpActivate?: boolean }).aiMcpActivate !== false;

export type AiActivationApi = {
  aiActivationSubscribe(onEvent: (e: AiActivationEvent) => void): Promise<() => void>;
  undoAiActivation(logId: number): Promise<void>;
  listAiLog(offset: number, limit: number): Promise<AiLogPage>;
  clearAiLog(): Promise<void>;
};

export const unsupportedAiActivation: AiActivationApi = {
  async aiActivationSubscribe() { return () => undefined; },
  async undoAiActivation() { throw new CmdError('unsupported', 'ai activation unsupported'); },
  async listAiLog() { throw new CmdError('unsupported', 'ai log unsupported'); },
  async clearAiLog() { throw new CmdError('unsupported', 'ai log unsupported'); },
};

export type MockAiActivationOptions = { unsupported?: boolean; log?: AiLogEntry[] };
/** Mock: nhật ký trong bộ nhớ; `emit` giả lập AI vừa bật/tắt font (test + dev). */
export function createMockAiActivation(o: MockAiActivationOptions = {}): AiActivationApi & { emit(e: Omit<AiActivationEvent, 'logId'> & { logId?: number }): AiActivationEvent } {
  if (o.unsupported) return { ...unsupportedAiActivation, emit: () => { throw new CmdError('unsupported', 'ai activation unsupported'); } };
  const log: AiLogEntry[] = o.log ? [...o.log] : [];
  const ls = new Set<(e: AiActivationEvent) => void>();
  let next = Math.max(0, ...log.map(x => x.id)) + 1;
  return {
    async aiActivationSubscribe(l) { ls.add(l); return () => { ls.delete(l); }; },
    async undoAiActivation(logId) {
      const e = log.find(x => x.id === logId);
      if (!e) throw new CmdError('not_found', 'not_found');
      if (e.undone) throw new CmdError('already_undone', 'already_undone');
      e.undone = true;
    },
    async listAiLog(offset, limit) { const sorted = [...log].sort((a, b) => b.at - a.at); return { total: sorted.length, entries: sorted.slice(offset, offset + limit) }; },
    async clearAiLog() { log.length = 0; },
    emit(e) {
      const ev: AiActivationEvent = { ...e, logId: e.logId ?? next++ };
      log.push({ id: ev.logId, at: Math.floor(Date.now() / 1000), app: ev.app, action: ev.action, done: ev.done, skipped: ev.skipped, failed: ev.failed, skipCodes: [], undone: false });
      ls.forEach(l => l(ev));
      return ev;
    },
  };
}
