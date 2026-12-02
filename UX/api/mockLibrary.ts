import { CmdError } from './types';
import type { SourceDto } from './types';
import type { FaceRow } from '../features/library-grid/types';
import type { LibraryEnqueueDto, LibraryLocationCheckDto, LibraryQueueDto, LibraryStateDto, LibraryStatusDto, LibrarySyncPreviewDto } from './libraryTypes';
import type { MockTasks } from './mockTasks';

/** Library (mock): trạng thái bản Library của từng face, đồng bộ thư mục theo dõi bằng việc nền, chuyển vị trí. Không đụng đĩa. */
export type MockLibraryOptions = {
  /** Bản chạy chưa có lệnh Library: mọi lệnh ném `unsupported` (Sidebar giữ bố cục cũ). */
  unsupported?: boolean;
  /** Đồng bộ dừng lỗi `lib.err.diskLow` sau chừng này file. */
  diskLowAfter?: number;
  /** Ngưỡng byte đòi xác nhận ở libraryQueueAdd (BE: 2 GB). */
  confirmAboveBytes?: number;
  stepMs?: number;
  /** Có Organized Library cũ để nhận: số font / số lần chuyển. */
  adopt?: { files: number; moves: number; problem?: string };
  /** Id nguồn Library (mặc định 9). */
  sourceId?: number;
  path?: string;
};

export const LIBRARY_SOURCE_ID = 9;

export function createMockLibrary(o: MockLibraryOptions, d: { rows: FaceRow[]; sourceOf(r: FaceRow): number; sources(): SourceDto[]; tasks: MockTasks }) {
  const id = o.sourceId ?? LIBRARY_SOURCE_ID;
  let path = o.path ?? '~/Library/Application Support/Font Atlas/Library';
  const byId = new Map(d.rows.map(r => [r.faceId, r]));
  // Trạng thái nằm ngay trên FaceRow (queryFaces trả đúng đối tượng này), giống FaceRow.libraryState của BE.
  const state = { get: (id: number): LibraryStateDto => byId.get(id)?.libraryState ?? 'none', set: (id: number, v: LibraryStateDto) => { const r = byId.get(id); if (r) r.libraryState = v; } };
  const autoSync = new Set<number>();
  // Bố cục giả: nguồn 1 phần lớn đã vào Library, nguồn 2 hơn nửa, nguồn 3 (ổ ngoài, đang ngắt) chỉ vài font.
  for (const r of d.rows) {
    const s = d.sourceOf(r);
    state.set(r.faceId, s === 1 ? (r.faceId % 4 === 0 ? 'none' : 'in') : s === 2 ? (r.faceId % 3 === 0 ? 'none' : 'in') : (r.faceId % 2 ? 'in' : 'none'));
  }
  const get = (r: FaceRow): LibraryStateDto => state.get(r.faceId) ?? 'none';
  const unsupported = () => { if (o.unsupported) throw new CmdError('unsupported', 'library unsupported'); };
  const src = () => d.sources().find(s => s.id === id);
  const rowsOf = (sourceId: number) => d.rows.filter(r => d.sourceOf(r) === sourceId);
  const bytes = (rs: FaceRow[]) => rs.reduce((a, r) => a + r.fileSize, 0);

  let diskLow = false;
  let adopted = false;
  const queue = (): LibraryQueueDto => {
    const c = d.rows.filter(r => get(r) === 'copying');
    return { pending: 0, copying: c.length, failed: 0, bytesPending: bytes(c), paused: false, diskLow };
  };
  const cloudOf = (p: string): string | null =>
    /Mobile Documents|iCloud/.test(p) ? 'icloud' : /Google ?Drive/.test(p) ? 'google_drive' : /Dropbox/.test(p) ? 'dropbox' : /OneDrive/.test(p) ? 'onedrive' : null;

  return {
    /** Nguồn Library cho danh sách nguồn (đứng đầu). */
    source(): SourceDto {
      const inLib = d.rows.filter(r => get(r) !== 'none').length;
      return { id, kind: 'library', name: 'Library', path, enabled: true, available: true, cloudProvider: null, cloudOnlyCount: 0, faceCount: inLib, lastScan: null, scanning: false };
    },
    notInLibrary: (sourceId: number) => rowsOf(sourceId).filter(r => get(r) === 'none').length,
    autoSyncOf: (sourceId: number) => autoSync.has(sourceId),
    stateOf: get,
    /** Lọc theo nguồn trong queryFaces: Library = mọi face đã/đang chép vào Library. */
    matches(sourceIds: number[] | undefined, r: FaceRow): boolean {
      if (!sourceIds?.length) return true;
      return sourceIds.some(s => (s === id ? get(r) !== 'none' : d.sourceOf(r) === s));
    },
    api: {
      async libraryStatus(): Promise<LibraryStatusDto> {
        unsupported();
        const mine = d.rows.filter(r => get(r) !== 'none');
        return { sourceId: id, fontCount: mine.length, freeBytes: 500e9, path, writable: true, sizeBytes: bytes(mine), cloudWarning: cloudOf(path), queue: queue() };
      },
      async libraryQueueAdd(faces: Array<{ hashHex: string; faceIndex: number }>, confirmed: boolean): Promise<LibraryEnqueueDto> {
        unsupported();
        const rs = faces.map(f => d.rows.find(r => r.hashHex === f.hashHex)).filter((r): r is FaceRow => !!r);
        const todo = rs.filter(r => get(r) === 'none');
        const total = bytes(todo);
        if (total > (o.confirmAboveBytes ?? 2e9) && !confirmed) return { queued: 0, already: rs.length - todo.length, unavailable: 0, bytes: total, needsConfirmBytes: total };
        todo.forEach(r => state.set(r.faceId, 'copying'));
        return { queued: todo.length, already: rs.length - todo.length, unavailable: faces.length - rs.length, bytes: total, needsConfirmBytes: null };
      },
      async libraryQueueResume(): Promise<LibraryQueueDto> { unsupported(); diskLow = false; return queue(); },
      async libraryAdoptPreview() {
        unsupported();
        const a = adopted ? undefined : o.adopt;
        return a ? { available: !a.problem, problem: a.problem ?? null, libraryDir: '~/Fonts/Organized', files: a.files, moves: a.moves } : { available: false, problem: 'not_configured', libraryDir: null, files: 0, moves: 0 };
      },
      async libraryAdoptOrganized() {
        unsupported();
        if (!o.adopt || o.adopt.problem) throw new CmdError('invalid_arg', 'adopt');
        const moved = o.adopt.moves; adopted = true;
        return { batchId: 7, moved, failed: 0 };
      },
      async libraryCheckLocation(p: string): Promise<LibraryLocationCheckDto> {
        unsupported();
        return { writable: !p.startsWith('/readonly'), freeBytes: 200e9, cloudWarning: cloudOf(p) };
      },
      async libraryMove(newPath: string): Promise<string> {
        unsupported();
        if (newPath === path) return '';
        if (newPath.startsWith('/readonly')) throw new CmdError('not_writable', newPath);
        return d.tasks.run({ key: 'libmove', kind: 'libraryMove', titleKey: 'task.libMove', total: 3, unit: 'items', groupKey: 'lib:move', pausable: true, stepMs: o.stepMs, end: () => { path = newPath; } });
      },
      async librarySyncPreview(sourceId: number): Promise<LibrarySyncPreviewDto> {
        unsupported();
        if (!d.sources().some(s => s.id === sourceId)) throw new CmdError('not_found', String(sourceId));
        const rs = rowsOf(sourceId);
        const todo = rs.filter(r => get(r) === 'none');
        return { toCopy: todo.length, alreadyThere: rs.length - todo.length, bytes: bytes(todo), freeBytes: 500e9 };
      },
      async librarySync(sourceId: number): Promise<string> {
        unsupported();
        const s = d.sources().find(x => x.id === sourceId);
        if (!s) throw new CmdError('not_found', String(sourceId));
        const todo = rowsOf(sourceId).filter(r => get(r) === 'none');
        if (!todo.length) return '';
        // Hiện ngay trong lưới với dấu "đang chép"; xong từng font thì thành 'in'.
        todo.forEach(r => state.set(r.faceId, 'copying'));
        const sizes = todo.map(r => r.fileSize);
        const settle = (from: number) => todo.slice(from).forEach(r => { if (state.get(r.faceId) === 'copying') state.set(r.faceId, 'none'); });
        return d.tasks.run({
          key: 'libsync', kind: 'libraryCopy', titleKey: 'task.libCopy', titleArgs: { name: 'Library', n: 1 }, total: sizes.reduce((a, b) => a + b, 0), unit: 'bytes',
          steps: todo.length, groupKey: `lib:sync:${sourceId}`, pausable: true, stepMs: o.stepMs,
          progress: step => sizes.slice(0, step).reduce((a, b) => a + b, 0),
          onStep: step => {
            if (o.diskLowAfter != null && step > o.diskLowAfter) { settle(step - 1); diskLow = true; return 'lib.err.diskLow'; }
            state.set(todo[step - 1]!.faceId, 'in');
          },
        });
      },
      async sourceSetAutoSync(sourceId: number, on: boolean) { unsupported(); if (on) autoSync.add(sourceId); else autoSync.delete(sourceId); },
      async libraryCopyFolder(p: string): Promise<string> {
        unsupported();
        return d.tasks.run({ key: 'libcopy', kind: 'libraryCopy', titleKey: 'task.libCopy', titleArgs: { name: 'Library', n: 1 }, total: 5, groupKey: 'lib:copy', pausable: true, stepMs: o.stepMs });
      },
      async libraryImportFiles(paths: string[]) {
        unsupported();
        // Giả: tên chứa "dup" coi như trùng hash đã có trong Library.
        const dup = paths.filter(p => /dup/i.test(p)).length;
        const queued = paths.length - dup;
        const taskId = queued > 0 ? d.tasks.run({ key: 'libimp', kind: 'libraryCopy', titleKey: 'task.libCopy', titleArgs: { name: 'Library', n: 1 }, total: queued, groupKey: 'lib:import', pausable: true, stepMs: o.stepMs }) : '';
        return { taskId, queued, alreadyInLibrary: dup };
      },
    },
    /** Dùng khi test cần biết Library có source hay không. */
    has: () => !!src(),
  };
}
export type MockLibrary = ReturnType<typeof createMockLibrary>;
