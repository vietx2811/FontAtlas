// Tự cập nhật giả: không có `version` = đang ở bản mới nhất; `disabled`, `checkError` để thử các nhánh kia.
import type { UpdateStatusDto } from '../bindings';
import { CmdError } from './types';

export type MockUpdateOptions = { version?: string; disabled?: boolean; checkError?: string };

export function createMockUpdate(o: MockUpdateOptions = {}) {
  const listeners = new Set<(s: UpdateStatusDto) => void>();
  let s: UpdateStatusDto = { phase: o.disabled ? 'disabled' : 'idle', currentVersion: '0.9.0', version: null, notes: null, date: null, downloadedBytes: 0, totalBytes: null, checkedAt: null, automatic: false, error: null };
  const set = (patch: Partial<UpdateStatusDto>) => { s = { ...s, ...patch }; listeners.forEach(f => f(s)); return s; };
  return {
    async updateStatus() { return s; },
    async updateCheck() {
      if (o.disabled) throw new CmdError('update_disabled', 'disabled');
      if (o.checkError) { const error = { code: o.checkError, message: o.checkError, detail: null }; set({ error }); throw new CmdError(error.code, error.message); }
      return set(o.version ? { phase: 'available', version: o.version, checkedAt: 1 } : { phase: 'upToDate', checkedAt: 1 });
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
