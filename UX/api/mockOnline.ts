import { CmdError } from './types';
import type { TaskDto, TaskEvent } from './taskTypes';
import type { Unsubscribe } from './types';
import type { AdobeFamilyDto, GfCategoryDto, GfFamilyDto, GfLicenseDto, GfPageDto, GfQueryDto, GfStateDto, OnlineStatusDto } from './onlineTypes';

/** Online Sources (mock): danh mục ~1.900 họ sinh tất định, tải xuống giả có tiến độ ở TaskHub. Không đụng mạng/đĩa. */
export type MockOnlineOptions = {
  /** Số họ trong danh mục (mặc định 1.900). */
  families?: number;
  enabled?: boolean;
  offline?: boolean;
  /** Họ đã tải sẵn / đang bật / có bản mới. */
  downloaded?: string[]; active?: string[]; update?: string[];
  /** Mỗi bước tải mất bấy nhiêu ms (mặc định 120). */
  stepMs?: number;
  /** Ném lỗi ở lần tải kế tiếp của họ này. */
  failFamily?: string;
  adobe?: AdobeFamilyDto[];
  /** Mô phỏng thư mục tải chưa ghi được. */
  dirReadOnly?: boolean;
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
const LIC: GfLicenseDto[] = ['OFL', 'OFL', 'OFL', 'Apache', 'UFL'];

function build(n: number): GfFamilyDto[] {
  const out: GfFamilyDto[] = [];
  for (let i = 0; i < n; i++) {
    const real = REAL[i];
    const name = real ? real[0] : `${A[i % A.length]} ${B[Math.floor(i / A.length) % B.length]}${i >= A.length * B.length ? ` ${Math.floor(i / (A.length * B.length)) + 1}` : ''}`;
    out.push({
      family: name, category: real ? real[1] : CAT[i % CAT.length]!, license: LIC[i % LIC.length]!, designers: [`Designer ${(i % 40) + 1}`],
      axes: real ? real[2] : i % 9 === 0 ? ['wght'] : i % 23 === 0 ? ['wght', 'wdth'] : [], vietnamese: real ? true : i % 3 !== 0,
      styles: real && real[2].length ? 2 : 1 + (i % 9), state: 'remote', local: false,
    });
  }
  return out;
}

export function createMockOnline(o: MockOnlineOptions = {}) {
  let enabled = o.enabled ?? true;
  let managedDir = '~/Library/Application Support/Font Atlas/Google Fonts';
  const catalog = build(o.families ?? 1900);
  const byName = new Map(catalog.map(f => [f.family, f]));
  const set = (names: string[] | undefined, st: GfStateDto) => names?.forEach(n => { const f = byName.get(n); if (f) f.state = st; });
  set(o.downloaded, 'downloaded'); set(o.active, 'active'); set(o.update, 'update');
  const trash = new Map<string, GfStateDto>();
  let failOnce = o.failFamily;

  // TaskHub giả: mock.ts có taskList/taskSubscribe rỗng; ở đây thay bằng bộ phát riêng để khay Tác vụ chạy được trong dev và test.
  const subs = new Set<(e: TaskEvent) => void>();
  let rev = 0; let jobSeq = 0;
  const live = new Map<string, TaskDto>();
  const fire = (e: TaskEvent) => subs.forEach(f => f(e));
  const upsert = (t: TaskDto) => { live.set(t.id, t); fire({ type: 'upsert', task: t }); };
  const finish = (id: string, outcome: 'done' | 'failed', errorKey?: string) => { live.delete(id); fire({ type: 'removed', id, rev: ++rev, outcome, ...(errorKey ? { errorKey } : {}) }); };
  const status = (): OnlineStatusDto => ({
    enabled, managedDir, catalogFamilies: catalog.length, catalogAt: o.offline ? null : 1764662400000, offline: !!o.offline,
    updates: catalog.filter(f => f.state === 'update').length, downloaded: catalog.filter(f => f.state !== 'remote').length,
  });
  const need = () => { if (!enabled) throw new CmdError('online_disabled', 'online sources are off'); };

  function job(family: string, kind: 'download' | 'update', activate: boolean, auto = false) {
    need();
    const f = byName.get(family);
    if (!f) throw new CmdError('not_found', family);
    const id = `gf-${++jobSeq}`;
    const total = f.styles;
    const base = { id, kind: 'other' as const, trigger: 'user' as const, titleKey: kind === 'update' ? 'on.job.update' : 'on.job.download', titleArgs: auto ? { family, auto: 1 } : { family }, total, unit: 'items' as const, cancellable: true, groupKey: `gf:${family}`, startedAt: Date.now() };
    upsert({ ...base, rev: ++rev, done: 0, state: 'queued' });
    const fail = failOnce === family; if (fail) failOnce = undefined;
    let done = 0;
    const step = o.stepMs ?? 120;
    const tick = () => {
      done++;
      if (fail && done >= Math.max(1, total - 1)) { finish(id, 'failed', 'on.err.download'); return; }
      if (done >= total) { f.state = activate ? 'active' : 'downloaded'; finish(id, 'done'); return; }
      upsert({ ...base, rev: ++rev, done, state: 'running' });
      setTimeout(tick, step);
    };
    setTimeout(tick, step);
    return { jobId: id, family, kind };
  }

  return {
    async onlineStatus() { return status(); },
    async onlineSetEnabled(on: boolean) { enabled = on; return status(); },
    async gfList(q: GfQueryDto): Promise<GfPageDto> {
      need();
      const s = (q.search ?? '').trim().toLowerCase();
      let rows = catalog.filter(f =>
        (!s || f.family.toLowerCase().includes(s)) && (!q.categories?.length || q.categories.includes(f.category))
        && (!q.axes?.length || q.axes.every(a => f.axes.includes(a))) && (!q.vietnamese || f.vietnamese) && (!q.states?.length || q.states.includes(f.state)));
      if (q.sort === 'name' || !q.sort) rows = [...rows].sort((a, b) => a.family.localeCompare(b.family));
      return { total: rows.length, offset: q.offset, rows: rows.slice(q.offset, q.offset + q.limit).map(f => ({ ...f })) };
    },
    async gfPreview(family: string) { need(); if (!byName.has(family)) throw new CmdError('not_found', family); return { url: `mock-preview://${encodeURIComponent(family)}` }; },
    async gfDownload(family: string, opts?: { activate?: boolean; auto?: boolean }) { return job(family, 'download', opts?.activate ?? true, opts?.auto); },
    async gfUpdate(family: string) { return job(family, 'update', byName.get(family)?.state === 'active'); },
    async gfDeactivate(family: string) { const f = byName.get(family); if (f && f.state === 'active') f.state = 'downloaded'; },
    async gfRemove(family: string) {
      const f = byName.get(family); if (!f || f.state === 'remote') throw new CmdError('not_found', family);
      const token = `undo-${family}`; trash.set(token, f.state); f.state = 'remote';
      return { family, trashed: f.styles, undoToken: token };
    },
    async gfUndoRemove(token: string) {
      const st = trash.get(token); if (!st) throw new CmdError('not_found', token);
      const f = byName.get(token.slice(5)); if (f) f.state = st === 'active' ? 'downloaded' : st; trash.delete(token);
    },
    async onlineSetDir(path: string, move: boolean) {
      if (o.dirReadOnly) throw new CmdError('io', 'not writable');
      const n = move ? catalog.filter(f => f.state !== 'remote').length : 0; managedDir = path; return { dir: path, moved: n };
    },
    async adobeFamilies() { return o.adobe ?? [{ family: 'Acumin Pro', styles: 6 }, { family: 'Proxima Nova', styles: 4 }]; },
    async openAdobeSearch() {},
    async taskList() { return { rev, tasks: [...live.values()] }; },
    async taskSubscribe(onEvent: (e: TaskEvent) => void): Promise<Unsubscribe> { subs.add(onEvent); return () => { subs.delete(onEvent); }; },
    async taskCancel(id: string) { if (live.has(id)) finish(id, 'failed'); },
  };
}
