// Tự cập nhật giả: không có `version` = đang ở bản mới nhất; `disabled`, `checkError` để thử các nhánh kia.
import type { UpdateStatusDto } from '../bindings';
import { CmdError } from './types';

export type MockUpdateOptions = { version?: string; notes?: string; date?: string; /** Đã tìm thấy từ đầu (như lần kiểm lúc mở app đã xong). */ found?: boolean; disabled?: boolean; checkError?: string };

export function createMockUpdate(o: MockUpdateOptions = {}) {
  const listeners = new Set<(s: UpdateStatusDto) => void>();
  let s: UpdateStatusDto = { phase: o.disabled ? 'disabled' : o.found && o.version ? 'available' : 'idle', currentVersion: '0.9.0', version: o.found ? o.version ?? null : null, notes: o.found ? o.notes ?? null : null, date: o.found ? o.date ?? null : null, downloadedBytes: 0, totalBytes: null, checkedAt: o.found ? 1 : null, automatic: false, error: null };
  const set = (patch: Partial<UpdateStatusDto>) => { s = { ...s, ...patch }; listeners.forEach(f => f(s)); return s; };
  return {
    async updateStatus() { return s; },
    async updateCheck() {
      if (o.disabled) throw new CmdError('update_disabled', 'disabled');
      if (o.checkError) { const error = { code: o.checkError, message: o.checkError, detail: null }; set({ error }); throw new CmdError(error.code, error.message); }
      return set(o.version ? { phase: 'available', version: o.version, notes: o.notes ?? null, date: o.date ?? null, checkedAt: 1 } : { phase: 'upToDate', checkedAt: 1 });
    },
    async updateDownload() {
      if (!s.version) throw new CmdError('update_none', 'none');
      return set({ phase: 'ready', downloadedBytes: 100, totalBytes: 100 });
    },
    async updateInstall() {
      if (s.phase !== 'ready') throw new CmdError('update_none', 'none');
      set({ phase: 'installing' });
    },
    async updateSubscribe(onEvent: (x: UpdateStatusDto) => void) { listeners.add(onEvent); return () => { listeners.delete(onEvent); }; },
  };
}
