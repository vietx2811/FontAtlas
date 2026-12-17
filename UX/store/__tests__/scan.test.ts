import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../api/mock';
import { useNoticeStore } from '../notices';
import { BUMP_THROTTLE_MS, createScanStore, startScanSync, IDLE_COALESCE_MS } from '../scan';

beforeEach(() => { vi.useFakeTimers(); useNoticeStore.setState({ notices: [] }); });
afterEach(() => vi.useRealTimers());
const run = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('scan store', () => {
  it('follows a scan: scanning on, faces written, then off with an immediate refresh at the end', async () => {
    const api = createMockApi({ tickMs: 100 });
    const s = createScanStore();
    const stop = await startScanSync(api, s);
    expect(s.getState().scanning).toBe(false);
    const v0 = s.getState().version;
    await api.addSource('/Users/me/NewFonts');
    await run(150);
    expect(s.getState().scanning).toBe(true);
    expect(s.getState().written).toBeGreaterThan(0);
    await run(500);
    expect(s.getState().scanning).toBe(false);
    expect(s.getState().version).toBeGreaterThan(v0);
    stop();
  });

  it('refreshes the library while faces arrive, but at most once per throttle window', async () => {
    const api = createMockApi({ tickMs: 100 });
    const s = createScanStore();
    await startScanSync(api, s);
    await api.addSource('/Users/me/NewFonts');
    const seen: number[] = [];
    s.subscribe(st => seen.push(st.version));
    await run(450); // 4 facesAdded trong 400 ms
    const distinct = new Set(seen).size;
    expect(distinct).toBeGreaterThanOrEqual(1);
    expect(distinct).toBeLessThanOrEqual(1 + Math.ceil(450 / BUMP_THROTTLE_MS) + 2); // +1 cho bump cuối lúc idle (luôn chạy, xác nhận total=0)
  });

  it('a scan already running when the app opens is picked up from scan_status', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'scanStatus').mockResolvedValue({ running: true, paused: false, currentSourceId: 1, queued: [] });
    const s = createScanStore();
    await startScanSync(api, s);
    expect(s.getState().scanning).toBe(true);
  });

  it('a failed source scan shows an error with its code', async () => {
    const api = createMockApi();
    let push: (e: import('../../api').ScanEvent) => void = () => {};
    vi.spyOn(api, 'scanSubscribe').mockImplementation(async l => { push = l; return () => {}; });
    const s = createScanStore();
    await startScanSync(api, s);
    push({ type: 'failed', sourceId: 2, error: { code: 'io', message: 'không đọc được thư mục', detail: null } });
    const n = useNoticeStore.getState().notices;
    expect(n[0].kind).toBe('error');
    expect(n[0].text).toMatch(/io.*không đọc được thư mục/);
    expect(s.getState().scanning).toBe(false);
  });

  it('stop() unsubscribes', async () => {
    const api = createMockApi({ tickMs: 100 });
    const s = createScanStore();
    const stop = await startScanSync(api, s);
    stop();
    await api.addSource('/Users/me/NewFonts');
    await run(600);
    expect(s.getState().scanning).toBe(false);
  });

  it('counts files skipped as not downloaded from progress events, per source, and clears them when the source finishes (the count then lives in its last scan)', async () => {
    const api = createMockApi();
    let push: (e: import('../../api').ScanEvent) => void = () => {};
    vi.spyOn(api, 'scanSubscribe').mockImplementation(async l => { push = l; return () => {}; });
    const s = createScanStore();
    await startScanSync(api, s);
    const prog = (id: number, nd: number) => ({ type: 'progress' as const, sourceId: id, progress: { phase: 'walking' as const, done: 1, total: 9, facesWritten: 0, notDownloaded: nd }, trigger: 'user' as const });
    push(prog(1, 3)); push(prog(2, 4));
    expect(s.getState().cloud).toEqual({ 1: 3, 2: 4 });
    expect(s.getState().cloudTotal()).toBe(7);
    push(prog(1, 5));
    expect(s.getState().cloudTotal()).toBe(9);
    push({ type: 'finished', sourceId: 1, stats: { status: 'ok', seen: 9, unchanged: 0, notDownloaded: 5, relinked: 0, analyzed: 0, failed: 0, missing: 0, purged: 0, unreadable: [] }, changed: true, trigger: 'user' as const });
    expect(s.getState().cloud).toEqual({ 2: 4 });
    push({ type: 'queued', sourceId: 2, trigger: 'user' as const });
    expect(s.getState().cloud).toEqual({}); // quét lại: đếm lại từ đầu
  });
});

describe('scan store: finished + idle liền nhau chỉ một bump', () => {
  it('idle ngay sau finished (< IDLE_COALESCE_MS) không bump thêm', async () => {
    const api = createMockApi();
    let push: (e: import('../../api').ScanEvent) => void = () => {};
    vi.spyOn(api, 'scanSubscribe').mockImplementation(async cb => { push = cb; return () => {}; });
    const s = createScanStore();
    await startScanSync(api, s);
    const v0 = s.getState().version;
    push({ type: 'finished', sourceId: 1, stats: { status: 'ok', seen: 1, unchanged: 1, notDownloaded: 0, relinked: 0, analyzed: 0, failed: 0, missing: 0, unreadable: [] } } as never);
    push({ type: 'idle' } as never);
    expect(s.getState().version).toBe(v0 + 1);
  });
});

describe('scan store: trigger + changed (02)', () => {
  const setup = async () => {
    const api = createMockApi();
    let push: (e: import('../../api').ScanEvent) => void = () => {};
    vi.spyOn(api, 'scanSubscribe').mockImplementation(async cb => { push = cb; return () => {}; });
    const s = createScanStore();
    await startScanSync(api, s);
    return { s, push: (e: object) => push(e as never) };
  };
  it('watcher quét không đổi: không "đang quét", không bump', async () => {
    const { s, push } = await setup();
    const v0 = s.getState().version;
    push({ type: 'queued', sourceId: 1, trigger: 'watcher' });
    expect(s.getState().scanning).toBe(false);
    push({ type: 'finished', sourceId: 1, changed: false, trigger: 'watcher', stats: {} });
    push({ type: 'idle' });
    expect(s.getState().version).toBe(v0);
  });
  it('finished changed=true bump; quét người dùng bấm hiện "đang quét"', async () => {
    const { s, push } = await setup();
    push({ type: 'queued', sourceId: 1, trigger: 'user' });
    expect(s.getState().scanning).toBe(true);
    const v0 = s.getState().version;
    push({ type: 'finished', sourceId: 1, changed: true, trigger: 'user', stats: {} });
    push({ type: 'idle' });
    expect(s.getState().version).toBe(v0 + 1);
  });
});

describe('scan store: changed=false / purged', () => {
  it('finished changed=false không bump; purged>0 coi như có đổi', async () => {
    const api = createMockApi();
    let push: (e: object) => void = () => {};
    vi.spyOn(api, 'scanSubscribe').mockImplementation(async cb => { push = cb as never; return () => {}; });
    const s = createScanStore();
    await startScanSync(api, s);
    const v0 = s.getState().version;
    push({ type: 'finished', sourceId: 1, changed: false, trigger: 'user', stats: { purged: 0 } });
    expect(s.getState().version).toBe(v0);
    push({ type: 'finished', sourceId: 1, changed: false, trigger: 'user', stats: { purged: 2 } });
    push({ type: 'idle' });
    expect(s.getState().version).toBe(v0 + 1);
  });
});

describe('scan store: một lượt một bump', () => {
  const setup = async () => {
    const api = createMockApi();
    let push: (e: object) => void = () => {};
    vi.spyOn(api, 'scanSubscribe').mockImplementation(async cb => { push = cb as never; return () => {}; });
    const s = createScanStore();
    await startScanSync(api, s);
    return { s, push: (e: object) => push(e) };
  };
  const stats = (o: object = {}) => ({ missing: 0, purged: 0, relinked: 0, failed: 0, ...o });
  // Trong lúc quét, backend được phép trả thẻ cũ; chỉ lượt đọc SAU khi hết hàng mới chắc chắn mới.
  it('facesAdded → finished → idle: đọc lại lúc hết quét dù lượt này đã đọc giữa chừng', async () => {
    const { s, push } = await setup();
    const v0 = s.getState().version;
    push({ type: 'queued', sourceId: 1, trigger: 'user' });
    push({ type: 'facesAdded', sourceId: 1, count: 2, trigger: 'user' });
    expect(s.getState().version).toBe(v0 + 1);
    push({ type: 'finished', sourceId: 1, changed: true, trigger: 'user', stats: stats() });
    push({ type: 'idle' });
    expect(s.getState().version).toBe(v0 + 2); // finished + idle liền nhau: một lượt đọc
  });
  it('bump đang chờ (throttle) được gộp vào lượt đọc lúc idle', async () => {
    const { s, push } = await setup();
    push({ type: 'queued', sourceId: 1, trigger: 'user' });
    push({ type: 'facesAdded', sourceId: 1, count: 1, trigger: 'user' }); // bump ngay
    const v1 = s.getState().version;
    push({ type: 'facesAdded', sourceId: 1, count: 1, trigger: 'user' }); // chờ throttle
    push({ type: 'finished', sourceId: 1, changed: true, trigger: 'user', stats: stats() });
    push({ type: 'idle' });
    expect(s.getState().version).toBe(v1 + 1);
  });
  it('còn nguồn khác đang chờ: sau finished vẫn đọc lại (hơi trễ), rồi đọc nữa lúc idle', async () => {
    const { s, push } = await setup();
    vi.useFakeTimers();
    try {
      const v0 = s.getState().version;
      push({ type: 'finished', sourceId: 1, changed: true, trigger: 'user', stats: stats({ missing: 2 }) });
      vi.advanceTimersByTime(IDLE_COALESCE_MS);
      expect(s.getState().version).toBe(v0 + 1);
      push({ type: 'finished', sourceId: 2, changed: false, trigger: 'user', stats: stats() });
      push({ type: 'idle' });
      expect(s.getState().version).toBe(v0 + 2);
    } finally { vi.useRealTimers(); }
  });
});

describe('scan store: payload thật của 02 (ghi đè cùng byte)', () => {
  it('changed=false dù stats.relinked=1: không bump, không scanning (watcher)', async () => {
    const api = createMockApi();
    let push: (e: object) => void = () => {};
    vi.spyOn(api, 'scanSubscribe').mockImplementation(async cb => { push = cb as never; return () => {}; });
    const s = createScanStore();
    await startScanSync(api, s);
    const v0 = s.getState().version;
    push({ type: 'queued', sourceId: 1, trigger: 'watcher' });
    push({ type: 'finished', sourceId: 1, stats: { status: 'ok', seen: 6, unchanged: 5, notDownloaded: 0, relinked: 1, analyzed: 0, failed: 0, missing: 0, purged: 0, unreadable: [] }, changed: false, trigger: 'watcher' });
    push({ type: 'idle' });
    expect(s.getState().version).toBe(v0);
    expect(s.getState().scanning).toBe(false);
  });
});

describe('scan store: sourcesRev (chỉ nạp lại danh sách nguồn)', () => {
  const setup = async () => {
    const api = createMockApi();
    let push: (e: object) => void = () => {};
    vi.spyOn(api, 'scanSubscribe').mockImplementation(async cb => { push = cb as never; return () => {}; });
    const s = createScanStore();
    await startScanSync(api, s);
    return { s, push };
  };
  const fin = (changed: boolean, notDownloaded: number, extra: object = {}) =>
    ({ type: 'finished', sourceId: 1, changed, trigger: 'user', stats: { status: 'ok', seen: 3, unchanged: 3, notDownloaded, relinked: 0, analyzed: 0, failed: 0, missing: 0, purged: 0, unreadable: [], ...extra } });
  it('changed=false + notDownloaded 3 → sourcesRev bump, lưới không bump', async () => {
    const { s, push } = await setup();
    const { version: v0, sourcesRev: r0 } = s.getState();
    push(fin(false, 3));
    expect(s.getState().sourcesRev).toBe(r0 + 1);
    expect(s.getState().version).toBe(v0);
  });
  it('changed=false + notDownloaded 0 → không bump gì', async () => {
    const { s, push } = await setup();
    const { version: v0, sourcesRev: r0 } = s.getState();
    push(fin(false, 0));
    expect(s.getState().sourcesRev).toBe(r0);
    expect(s.getState().version).toBe(v0);
  });
  it('changed=true → không bump sourcesRev thêm (version đã nạp lại nguồn)', async () => {
    const { s, push } = await setup();
    const { version: v0, sourcesRev: r0 } = s.getState();
    push(fin(true, 3, { analyzed: 2 }));
    push({ type: 'idle' });
    expect(s.getState().sourcesRev).toBe(r0);
    expect(s.getState().version).toBe(v0 + 1);
  });
});

describe('scan store: cardsReady', () => {
  it('thẻ mới dựng xong sau quét: đọc lại lưới một lần', async () => {
    const api = createMockApi();
    let push: (e: import('../../api').ScanEvent) => void = () => {};
    vi.spyOn(api, 'scanSubscribe').mockImplementation(async cb => { push = cb; return () => {}; });
    const s = createScanStore();
    await startScanSync(api, s);
    const stats = { status: 'ok', seen: 1, unchanged: 0, notDownloaded: 0, relinked: 0, analyzed: 1, failed: 0, missing: 0, purged: 0, unreadable: [] };
    push({ type: 'finished', sourceId: 1, changed: true, trigger: 'user', stats } as never);
    push({ type: 'idle' });
    const v0 = s.getState().version;
    push({ type: 'cardsReady' });
    expect(s.getState().version).toBe(v0 + 1);
  });
});
