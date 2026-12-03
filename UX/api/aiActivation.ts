import type { AiLogEntryDto, AiShareEntryDto } from '../bindings';
import { CmdError } from './types';

/**
 * "AI bật/tắt font" (MCP v2 M2). Lệnh Tauri CHƯA có (02 sẽ chốt tên + bindings): kiểu viết tay ở đây, bản chạy thật ném
 * CmdError('unsupported') cho tới lúc đó và giao diện ẩn nhật ký. Mã bỏ qua/lỗi là code, không phải câu chữ.
 */
export type AiActivationAction = 'activate' | 'deactivate';
/** Lý do một font bị bỏ qua/lỗi: mỗi mã có chuỗi `ai.skip.<mã>` (mã lạ hiện nguyên mã). */
export type AiSkipCode = 'already_active' | 'already_inactive' | 'already_available' | 'busy' | 'needs_confirmation' | 'held_by_font_list' | 'file_missing' | 'cloud_not_downloaded' | 'rate_limited' | 'failed' | 'not_available' | 'managed_by_adobe' | 'adobe_managed';
export type AiActivationEvent = { logId: number; app: string; action: AiActivationAction; done: number; skipped: number; failed: number; /** epoch giây: hết hạn nút Hoàn tác trên toast */ undoUntil: number };
export type AiLogEntry = AiLogEntryDto;
export type AiLogPage = { total: number; entries: AiLogEntry[] };

/** Cài đặt `ai_mcp_activate` (SettingsDto.aiMcpActivate); mặc định BẬT: chưa có giá trị thì coi như bật. */
export const aiActivateOn = (s: { aiMcpActivate?: boolean }): boolean => s.aiMcpActivate !== false;

export type AiShareEntry = AiShareEntryDto;

export type AiActivationApi = {
  /** Nhật ký AI nhận đường dẫn/file font (30 ngày; mới nhất trước). Tên app do chính AI tự báo. */
  listAiShareLog(limit: number): Promise<AiShareEntry[]>;
  aiActivationSubscribe(onEvent: (e: AiActivationEvent) => void): Promise<() => void>;
  undoAiActivation(logId: number): Promise<AiLogEntry>;
  listAiLog(offset: number, limit: number): Promise<AiLogPage>;
  clearAiLog(): Promise<void>;
};

export const unsupportedAiActivation: AiActivationApi = {
  async listAiShareLog() { throw new CmdError('unsupported', 'ai share log unsupported'); },
  async aiActivationSubscribe() { return () => undefined; },
  async undoAiActivation(): Promise<AiLogEntry> { throw new CmdError('unsupported', 'ai activation unsupported'); },
  async listAiLog() { throw new CmdError('unsupported', 'ai log unsupported'); },
  async clearAiLog() { throw new CmdError('unsupported', 'ai log unsupported'); },
};

export type MockAiActivationOptions = { unsupported?: boolean; log?: AiLogEntry[]; shareLog?: AiShareEntry[] };
/** Mock: nhật ký trong bộ nhớ; `emit` giả lập AI vừa bật/tắt font (test + dev). */
export function createMockAiActivation(o: MockAiActivationOptions = {}): AiActivationApi & { emit(e: Omit<AiActivationEvent, 'logId'> & { logId?: number }): AiActivationEvent } {
  if (o.unsupported) return { ...unsupportedAiActivation, emit: () => { throw new CmdError('unsupported', 'ai activation unsupported'); } };
  const log: AiLogEntry[] = o.log ? [...o.log] : [];
  const ls = new Set<(e: AiActivationEvent) => void>();
  let next = Math.max(0, ...log.map(x => x.id)) + 1;
  const shareLog = o.shareLog ?? [];
  return {
    async listAiShareLog(limit) { return [...shareLog].sort((a, b) => b.at - a.at).slice(0, limit); },
    async aiActivationSubscribe(l) { ls.add(l); return () => { ls.delete(l); }; },
    async undoAiActivation(logId): Promise<AiLogEntry> {
      const e = log.find(x => x.id === logId);
      if (!e) throw new CmdError('not_found', 'not_found');
      if (e.undone) throw new CmdError('already_undone', 'already_undone');
      e.undone = true; e.canUndo = false;
      return { ...e };
    },
    async listAiLog(offset, limit) { const sorted = [...log].sort((a, b) => b.at - a.at); return { total: sorted.length, entries: sorted.slice(offset, offset + limit) }; },
    async clearAiLog() { log.length = 0; },
    emit(e) {
      const ev: AiActivationEvent = { ...e, logId: e.logId ?? next++ };
      log.push({ id: ev.logId, at: Math.floor(Date.now() / 1000), app: ev.app, action: ev.action, requested: ev.done + ev.skipped + ev.failed, done: ev.done, skipped: ev.skipped, failed: ev.failed, skipCodes: [], undone: false, canUndo: ev.done > 0 });
      ls.forEach(l => l(ev));
      return ev;
    },
  };
}
