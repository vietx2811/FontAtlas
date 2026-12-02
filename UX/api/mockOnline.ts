import { CmdError } from './types';
import type { TaskDto, TaskEvent } from './taskTypes';
import type { Unsubscribe } from './types';
import type { AdobeFamilyDto, GfCatalogStatusDto, GfCategoryDto, GfDetailDto, GfFamilyDto, GfFolderDto, GfSearchDto, GfSearchPageDto, GfStateDto, GfUpdateDto } from './onlineTypes';

/** Online Sources (mock): danh mục ~1.900 họ sinh tất định, tải xuống giả có tiến độ ở TaskHub. Không đụng mạng/đĩa. */
export type MockOnlineOptions = {
  /** Số họ trong danh mục (mặc định 1.900). */
  families?: number;
  enabled?: boolean;
  offline?: boolean;
  /** Ngoại tuyến và chưa có danh mục lưu: gfCatalogSearch ném `offline`. */
  noCache?: boolean;
  /** Họ đã tải sẵn / đang bật / có bản mới. */
  downloaded?: string[]; active?: string[]; update?: string[];
  /** Đang bật VÀ có bản mới (cờ `updateAvailable` riêng). */
  activeUpdate?: string[];
  /** Việc đổi thư mục kết thúc lỗi (errorKey on.err.moveDir). */
  moveFail?: boolean;
  /** gfManagedFolder ném lỗi io_failed. */
  folderError?: boolean;
  /** Mỗi bước tải mất bấy nhiêu ms (mặc định 120). */
  stepMs?: number;
  /** Ném lỗi ở lần tải kế tiếp của họ này. */
  failFamily?: string;
  adobe?: AdobeFamilyDto[];
  /** Mô phỏng thư mục tải chưa ghi được. */
  dirReadOnly?: boolean;
  /** Mô phỏng thiếu sha256 khớp: tải họ này hỏng với sha_mismatch. */
  shaMismatch?: string;
};

const REAL: Array<[string, GfCategoryDto, string[]]> = [
  ['Roboto', 'sans-serif', ['wght', 'wdth']], ['Open Sans', 'sans-serif', ['wght', 'wdth']], ['Lato', 'sans-serif', []], ['Montserrat', 'sans-serif', ['wght']],
  ['Playfair Display', 'serif', ['wght']], ['Merriweather', 'serif', ['wght']], ['Lora', 'serif', ['wght']], ['Be Vietnam Pro', 'sans-serif', []],
  ['Noto Serif', 'serif', ['wght', 'wdth']], ['Inter', 'sans-serif', ['wght', 'opsz']], ['Oswald', 'sans-serif', ['wght']], ['Pacifico', 'handwriting', []],
  ['Dancing Script', 'handwriting', ['wght']], ['Lobster', 'display', []], ['Fira Code', 'monospace', ['wght']], ['JetBrains Mono', 'monospace', ['wght']],
  ['Bebas Neue', 'display', []], ['Space Grotesk', 'sans-serif', ['wght']], ['Source Serif 4', 'serif', ['wght', 'opsz']], ['Mali', 'handwriting', []],
];
const A = ['Alba', 'Brio', 'Cala', 'Dora', 'Elko', 'Faro', 'Gala', 'Hoku', 'Iris', 'Juno', 'Kodo', 'Lume', 'Mira', 'Nuvo', 'Orla', 'Pavo', 'Quin', 'Rhea', 'Sora', 'Tano', 'Ulma', 'Vela', 'Wren', 'Xeno', 'Yara', 'Zeta'];
const B = ['Sans', 'Serif', 'Display', 'Script', 'Mono', 'Slab', 'Rounded', 'Condensed'];
const CAT: GfCategoryDto[] = ['sans-serif', 'serif', 'display', 'handwriting', 'monospace'];
const LIC: string[] = ['OFL', 'OFL', 'OFL', 'Apache', 'UFL'];

function build(n: number): GfFamilyDto[] {
  const out: GfFamilyDto[] = [];
  for (let i = 0; i < n; i++) {
    const real = REAL[i];
    const name = real ? real[0] : `${A[i % A.length]} ${B[Math.floor(i / A.length) % B.length]}${i >= A.length * B.length ? ` ${Math.floor(i / (A.length * B.length)) + 1}` : ''}`;
    out.push({
      family: name, category: real ? real[1] : CAT[i % CAT.length]!, license: LIC[i % LIC.length]!, designers: [`Designer ${(i % 40) + 1}`],
      axes: real ? real[2] : i % 9 === 0 ? ['wght'] : i % 23 === 0 ? ['wght', 'wdth'] : [], subsets: (real ? true : i % 3 !== 0) ? ['latin', 'vietnamese'] : ['latin'],
      styleCount: real && real[2].length ? 2 : 1 + (i % 9), state: 'notDownloaded', localCopy: false,
    });
  }
  return out;
}

export function createMockOnline(o: MockOnlineOptions = {}) {
  let enabled = o.enabled ?? true;
  let folder: GfFolderDto = { path: '~/Library/Application Support/Font Atlas/Google Fonts', writable: true, sizeBytes: 0 };
  const catalog = build(o.families ?? 1900);
  const byName = new Map(catalog.map(f => [f.family, f]));
  const added = new Map(catalog.map((f, i) => [f.family, i]));
  const set = (names: string[] | undefined, st: GfStateDto) => names?.forEach(n => { const f = byName.get(n); if (f) f.state = st; });
  set(o.downloaded, 'downloaded'); set(o.active, 'active'); set(o.update, 'updateAvailable'); set(o.activeUpdate, 'active');
  o.activeUpdate?.forEach(n => { const f = byName.get(n); if (f) f.updateAvailable = true; });
  const trash = new Map<string, GfStateDto>();
  const autoRecent = new Map<string, number>();
  let failOnce = o.failFamily;

  // TaskHub giả: mock.ts có taskList/taskSubscribe rỗng; ở đây thay bằng bộ phát riêng để khay Tác vụ chạy được trong dev và test.
  const subs = new Set<(e: TaskEvent) => void>();
  let rev = 0; let jobSeq = 0;
  const live = new Map<string, TaskDto>();
  const fire = (e: TaskEvent) => subs.forEach(f => f(e));
  const upsert = (t: TaskDto) => { live.set(t.id, t); fire({ type: 'upsert', task: t }); };
  const finish = (id: string, outcome: 'done' | 'failed', errorKey?: string) => { live.delete(id); fire({ type: 'removed', id, rev: ++rev, outcome, ...(errorKey ? { errorKey } : {}) }); };
  const status = (): GfCatalogStatusDto => ({ available: !(o.offline && o.noCache), repoCommit: 'a1b2c3d', fetchedAt: o.offline ? null : 1764662400000, familyCount: catalog.length, offline: !!o.offline, enabled });
  const need = () => { if (!enabled) throw new CmdError('disabled', 'online sources are off'); };
  const downloaded = () => catalog.filter(f => f.state !== 'notDownloaded');

  /** Việc nền giả có `total` bước; `titleArgs.auto` đánh dấu tải tự động (file thiết kế cần). */
  function task(key: string, titleKey: string, titleArgs: Record<string, string | number>, total: number, groupKey: string | undefined, end: () => void, failKey?: string): string {
    const id = `${key}-${++jobSeq}`;
    const base = { id, kind: 'onlineDownload' as TaskDto['kind'], trigger: 'user' as const, titleKey, titleArgs, total, unit: 'items' as const, cancellable: true, ...(groupKey ? { groupKey } : {}), startedAt: Date.now() };
    upsert({ ...base, rev: ++rev, done: 0, state: 'queued' });
    let done = 0;
    const step = o.stepMs ?? 120;
    const tick = () => {
      done++;
      if (failKey && done >= Math.max(1, total - 1)) { finish(id, 'failed', failKey); return; }
      if (done >= total) { end(); finish(id, 'done'); return; }
      upsert({ ...base, rev: ++rev, done, state: 'running' });
      setTimeout(tick, step);
    };
    setTimeout(tick, step);
    return id;
  }
  function famJob(family: string, kind: 'download' | 'update', activate: boolean, auto = false): string {
    const autoSet = () => { const f = byName.get(family); if (auto && activate && f) autoRecent.set(family, f.styleCount); };
    need();
    const f = byName.get(family);
    if (!f) throw new CmdError('not_in_catalog', family);
    const fail = failOnce === family || o.shaMismatch === family; if (failOnce === family) failOnce = undefined;
    return task('gf', kind === 'update' ? 'on.job.update' : 'task.gfDownload', auto ? { family, auto: 1 } : { family }, f.styleCount, `gf:${family}`,
      () => { autoSet(); f.updateAvailable = false; f.state = activate ? 'active' : 'downloaded'; folder = { ...folder, sizeBytes: folder.sizeBytes + f.styleCount * 180_000 }; }, fail ? 'on.err.download' : undefined);
  }

  return {
    async gfCatalogStatus() { return status(); },
    /** Mock của việc đổi `online_sources_enabled` qua setSettings (mock.ts gọi). */
    setEnabled(on: boolean) { enabled = on; },
    async gfCatalogRefresh() { need(); if (o.offline) throw new CmdError('offline', 'offline'); return status(); },
    async gfCatalogSearch(q: GfSearchDto): Promise<GfSearchPageDto> {
      need();
      if (o.offline && o.noCache) throw new CmdError('offline', 'offline');
      const s = (q.query ?? '').trim().toLowerCase();
      const rows = catalog.filter(f =>
        (!s || f.family.toLowerCase().includes(s)) && (!q.category?.length || q.category.includes(f.category)) && (!q.license || q.license === f.license)
        && (!q.axes?.length || q.axes.every(a => f.axes.includes(a))) && (!q.vietnamese || f.subsets.includes('vietnamese'))
        && (!q.subsets?.length || q.subsets.every(x => f.subsets.includes(x))) && (!q.state?.length || q.state.includes(f.state)))
        .sort((a, b) => (q.sort === 'dateAdded' ? ((added.get(b.family) ?? 0) - (added.get(a.family) ?? 0)) || a.family.localeCompare(b.family) : a.family.localeCompare(b.family)));
      return { total: rows.length, items: rows.slice(q.offset, q.offset + q.limit).map(f => ({ ...f })) };
    },
    async gfFamilyDetail(family: string): Promise<GfDetailDto> {
      need(); const f = byName.get(family); if (!f) throw new CmdError('not_in_catalog', family);
      return { family, styles: Array.from({ length: f.styleCount }, (_, i) => ({ name: i === 0 ? 'Regular' : `Style ${i + 1}`, weight: 400 + 100 * (i % 4), italic: i % 2 === 1 })),
        provenance: f.state === 'notDownloaded' ? null : { repoCommit: 'a1b2c3d', url: `https://raw.githubusercontent.com/google/fonts/a1b2c3d/ofl/${family.toLowerCase().replace(/ /g, '')}`, sha256: '0'.repeat(64), date: 1764662400000 } };
    },
    async gfPreviewFetch(families: string[]) { need(); for (const n of families) if (!byName.has(n)) throw new CmdError('not_in_catalog', n); return families.map(family => ({ family, url: `mock-preview://${encodeURIComponent(family)}` })); },
    async gfDownload(family: string, activate: boolean, auto = false) { return famJob(family, 'download', activate, auto); },
    async gfUpdate(family: string) { return famJob(family, 'update', byName.get(family)?.state === 'active'); },
    async gfDeactivate(family: string) { const f = byName.get(family); if (f && f.state === 'active') f.state = 'downloaded'; },
    async gfRemoveDownload(family: string) {
      const f = byName.get(family); if (!f || f.state === 'notDownloaded') throw new CmdError('not_in_catalog', family);
      if (f.state === 'active') throw new CmdError('active', family);
      const token = `undo-${family}`; trash.set(token, f.state); f.state = 'notDownloaded';
      return { trashed: f.styleCount, undoToken: token };
    },
    async gfUndoRemove(token: string) {
      const st = trash.get(token); if (!st) throw new CmdError('bad_token', token);
      const f = byName.get(token.slice(5)); if (f) f.state = st === 'active' ? 'downloaded' : st; trash.delete(token);
    },
    async gfUpdatesList(): Promise<GfUpdateDto[]> { return catalog.filter(f => f.state === 'updateAvailable' || f.updateAvailable).map(f => ({ family: f.family, fromCommit: '9f8e7d6', toCommit: 'a1b2c3d' })); },
    async gfManagedFolder() { if (o.folderError) throw new CmdError('io_failed', 'folder'); return { ...folder, sizeBytes: Math.max(folder.sizeBytes, downloaded().length * 180_000) }; },
    async gfManagedFolderChange(newPath: string, move: boolean) {
      need();
      if (o.dirReadOnly) throw new CmdError('not_writable', 'not writable');
      if (newPath === folder.path) return '';
      return task('gfdir', 'task.gfMove', {}, Math.max(1, move ? downloaded().length : 1), 'gf:folder', () => { folder = { ...folder, path: newPath }; }, o.moveFail ? 'on.err.moveDir' : undefined);
    },
    async gfAutoRecent() { return [...autoRecent].map(([family, faceCount]) => ({ family, faceCount })); },
    async gfAutoUndo(family: string) {
      const n = autoRecent.get(family) ?? 0; autoRecent.delete(family);
      const f = byName.get(family); if (n > 0 && f?.state === 'active') f.state = 'downloaded';
      return { undone: n };
    },
    async adobeFamilies() { return o.adobe ?? [{ family: 'Acumin Pro', styles: [{ postScriptName: 'AcuminPro-Regular', style: 'Regular' }, { postScriptName: 'AcuminPro-Bold', style: 'Bold' }] }, { family: 'Proxima Nova', styles: [{ postScriptName: 'ProximaNova-Regular', style: 'Regular' }] }]; },
    async taskList() { return { rev, tasks: [...live.values()] }; },
    async taskSubscribe(onEvent: (e: TaskEvent) => void): Promise<Unsubscribe> { subs.add(onEvent); return () => { subs.delete(onEvent); }; },
    async taskCancel(id: string) { if (live.has(id)) finish(id, 'failed'); },
  };
}
