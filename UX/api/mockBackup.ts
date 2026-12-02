import { CmdError } from './types';
import type { BackupEntryDto, BackupRestoreDto, BackupStatusDto } from './backupTypes';

export type MockBackupOptions = { unsupported?: boolean; empty?: boolean; failNow?: boolean; failRestore?: 'busy' | 'not_found' | 'io'; stepMs?: number };

/** Sao lưu dữ liệu giả: danh sách trong bộ nhớ, mới nhất trước. Không đụng đĩa. */
export function createMockBackup(o: MockBackupOptions = {}) {
  const DAY = 86_400_000;
  const base = 1_764_662_400_000;
  let seq = 3;
  const list: BackupEntryDto[] = o.empty ? [] : [
    { id: 'bk-3', createdAt: base, sizeBytes: 5_400_000, kind: 'manual' },
    { id: 'bk-2', createdAt: base - 2 * DAY, sizeBytes: 5_100_000, kind: 'auto' },
    { id: 'bk-1', createdAt: base - 9 * DAY, sizeBytes: 4_700_000, kind: 'manual' },
  ];
  const no = () => { if (o.unsupported) throw new CmdError('unsupported', 'backup unsupported'); };
  const wait = () => new Promise(r => setTimeout(r, o.stepMs ?? 0));
  return {
    async backupStatus(): Promise<BackupStatusDto> { no(); return { backups: [...list], busy: false }; },
    async backupNow(): Promise<BackupEntryDto> {
      no(); await wait();
      if (o.failNow) throw new CmdError('io', 'disk');
      const e: BackupEntryDto = { id: `bk-${++seq}`, createdAt: Date.now(), sizeBytes: 5_500_000, kind: 'manual' };
      list.unshift(e);
      return e;
    },
    async backupRestore(id: string): Promise<BackupRestoreDto> {
      no(); await wait();
      if (o.failRestore) throw new CmdError(o.failRestore, id);
      if (!list.some(b => b.id === id)) throw new CmdError('not_found', id);
      const safety: BackupEntryDto = { id: `bk-${++seq}`, createdAt: Date.now(), sizeBytes: 5_500_000, kind: 'auto' };
      list.unshift(safety);
      return { restartRequired: true, safetyId: safety.id };
    },
  };
}
