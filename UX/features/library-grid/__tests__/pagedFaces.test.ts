import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockLibraryApi, makeRow } from '../api';
import { MAX_PAGES, PAGE_SIZE, PagedFaces } from '../pagedFaces';
import type { FacePage, FaceQuery } from '../types';

const rows = Array.from({ length: 1000 }, (_, i) => makeRow(i));
/** Chạy hết microtask (mock trả Promise đã resolve; không dùng setTimeout vì đồng hồ giả). */
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
function deferredApi() {
  const calls: FaceQuery[] = []; const resolvers: Array<(p: FacePage) => void> = [];
  return { calls, resolvers, queryFaces: (q: FaceQuery) => { calls.push(q); return new Promise<FacePage>(r => resolvers.push(r)); } };
}

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => vi.useRealTimers());

describe('PagedFaces', () => {
  it('fetches page 0 immediately and learns total', async () => {
    const api = createMockLibraryApi(rows);
    const p = new PagedFaces(api, {});
    await flush();
    expect(api.calls).toEqual([{ offset: 0, limit: PAGE_SIZE }]);
    expect(p.getSnapshot().total).toBe(1000);
    expect(p.rowAt(0)?.faceId).toBe(1);
    expect(p.rowAt(PAGE_SIZE)).toBeUndefined();
  });

  it('only fetches missing pages around the visible range', async () => {
    const api = createMockLibraryApi(rows);
    const p = new PagedFaces(api, {});
    await flush();
    p.ensureRange(0, 40); p.ensureRange(0, 40);
    p.ensureRange(150, 190);
    await flush();
    expect(api.calls.map(c => c.offset)).toEqual([0, 200]);
    expect(p.rowAt(250)?.faceId).toBe(251);
  });

  it('cuộn xuyên thư viện lớn: chỉ giữ một số trang, trang đang xem còn nguyên, cuộn về thì đọc lại', async () => {
    const api = createMockLibraryApi(Array.from({ length: PAGE_SIZE * 40 }, (_, i) => makeRow(i)));
    const p = new PagedFaces(api, {});
    await flush();
    for (let n = 1; n < 40; n++) { p.ensureRange(n * PAGE_SIZE, n * PAGE_SIZE + 30); await flush(); }
    const held = Array.from({ length: 40 }, (_, n) => n).filter(n => p.rowAt(n * PAGE_SIZE));
    expect(held.length).toBeLessThanOrEqual(MAX_PAGES);
    expect(p.rowAt(39 * PAGE_SIZE)).toBeTruthy();
    expect(p.rowAt(0)).toBeUndefined();
    p.ensureRange(0, 30);
    await flush();
    expect(p.rowAt(0)).toBeTruthy();
  });

  it('drops responses from an older query', async () => {
    const api = deferredApi();
    const p = new PagedFaces(api, { text: 'a' });
    p.setQuery({ text: 'b' });
    api.resolvers[1]({ total: 1, offset: 0, items: [makeRow(42)] });
    api.resolvers[0]({ total: 9, offset: 0, items: [makeRow(1)] });
    await flush();
    expect(p.getSnapshot().total).toBe(1);
    expect(p.rowAt(0)?.faceId).toBe(43);
  });

  it('đổi chữ tìm khi đang 0 kết quả: giữ trạng thái rỗng, không quay lại khung chờ', async () => {
    const api = deferredApi();
    const p = new PagedFaces(api, { text: 'zz' });
    api.resolvers[0]({ total: 0, offset: 0, items: [] });
    await flush();
    p.setQuery({ text: 'z' });
    expect(p.getSnapshot()).toMatchObject({ total: 0, pending: true });
    api.resolvers[1]({ total: 1, offset: 0, items: [makeRow(42)] });
    await flush();
    expect(p.getSnapshot()).toMatchObject({ total: 1, pending: false });
  });

  it('đổi chữ tìm: hỏi ngay (ô tìm đã debounce), giữ lưới cũ và báo pending tới khi có kết quả', async () => {
    const api = deferredApi();
    const p = new PagedFaces(api, {});
    api.resolvers[0]({ total: 9, offset: 0, items: [makeRow(1)] });
    await flush();
    p.setQuery({ text: 'fa' });
    expect(api.resolvers).toHaveLength(2);
    expect(p.getSnapshot()).toMatchObject({ total: 9, pending: true });
    expect(p.rowAt(0)?.faceId).toBe(2);
    api.resolvers[1]({ total: 1, offset: 0, items: [makeRow(42)] });
    await flush();
    expect(p.getSnapshot()).toMatchObject({ total: 1, pending: false, query: { text: 'fa' } });
    expect(p.rowAt(0)?.faceId).toBe(43);
  });

  it('surfaces errors, does not refetch a failed page on its own, and retries on retry()', async () => {
    let fail = true;
    const api = { queryFaces: vi.fn(async (q: FaceQuery) => { if (fail) throw new Error('db'); return { total: 1, offset: q.offset ?? 0, items: [makeRow(0)] }; }) };
    const p = new PagedFaces(api, {});
    await flush();
    expect(p.getSnapshot().error).toBe('db');
    p.ensureRange(0, 10); p.ensureRange(0, 10);
    await flush();
    expect(api.queryFaces).toHaveBeenCalledTimes(1); // không vòng lặp lỗi → render → fetch
    fail = false;
    p.retry();
    await flush();
    expect(p.getSnapshot()).toMatchObject({ error: null, total: 1 });
    expect(api.queryFaces).toHaveBeenCalledTimes(2);
  });

  it('disposed_instance_ignores_responses', async () => {
    const api = deferredApi();
    const p = new PagedFaces(api, {});
    const cb = vi.fn(); p.subscribe(cb);
    p.dispose();
    api.resolvers[0]({ total: 5, offset: 0, items: [makeRow(0)] });
    await flush();
    expect(cb).not.toHaveBeenCalled();
    expect(p.getSnapshot().total).toBeNull();
    p.setQuery({ text: 'x' }); p.ensureRange(0, 10);
    await flush();
    expect(api.calls).toHaveLength(1);
  });

  describe('refresh()', () => {
    const page = (total: number, ids: number[]): FacePage => ({ total, offset: 0, items: ids.map(i => makeRow(i)) });

    it('fetch bắt đầu trước refresh nhưng về sau bị bỏ, không ghi đè dữ liệu mới', async () => {
      const api = deferredApi();
      const p = new PagedFaces(api, {});
      api.resolvers[0](page(10, [1, 2]));
      await flush();
      p.ensureRange(0, 5);
      p.refresh(false); // gọi trang 0 mới (calls[1])
      p.ensureRange(400, 410); // trang 2 bắt đầu SAU refresh; chỉ để chắc có fetch khác
      api.resolvers[1](page(50, [7, 8]));
      await flush();
      expect(p.getSnapshot().total).toBe(50);
      // một fetch cũ (trước refresh) về muộn: mô phỏng bằng cách khởi tạo mới rồi refresh trong lúc trang 0 ban đầu còn treo
      const api2 = deferredApi();
      const q = new PagedFaces(api2, {});
      q.refresh(false); // trang 0 ban đầu (calls[0]) còn treo; refresh gọi calls[1]
      api2.resolvers[1](page(50, [7]));
      await flush();
      api2.resolvers[0](page(3, [1])); // dữ liệu CŨ về muộn
      await flush();
      expect(q.getSnapshot().total).toBe(50);
      expect(q.rowAt(0)?.faceId).toBe(8);
    });

    it('apply() đặt lại zeroPending: số 0 đầu của truy vấn mới vẫn phải xác nhận khi đang quét', async () => {
      let mode: 'data' | 'zero' = 'data';
      const api = { queryFaces: async () => (mode === 'zero' ? page(0, []) : page(5, [1, 2])) };
      const p = new PagedFaces(api, { text: 'a' });
      await flush();
      mode = 'zero';
      p.refresh(true); await flush(); // lần 1: zeroPending = true, dữ liệu giữ
      expect(p.getSnapshot().total).toBe(5);
      mode = 'data';
      p.setQuery({ text: 'a', viOnly: true } as never); await flush(); // đổi query → apply: reset
      expect(p.getSnapshot().total).toBe(5);
      mode = 'zero';
      p.refresh(true); await flush();
      expect(p.getSnapshot().total).toBe(5); // vẫn là lần "đầu" của truy vấn này, chưa tin
      p.refresh(true); await flush();
      expect(p.getSnapshot().total).toBe(0);
    });

    it('thứ tự thật: finished(đang quét) giữ, idle(không quét) xác nhận số 0', async () => {
      let zero = false;
      const api = { queryFaces: async () => (zero ? page(0, []) : page(5, [1])) };
      const p = new PagedFaces(api, {});
      await flush();
      zero = true;
      p.refresh(true); await flush();
      expect(p.getSnapshot().total).toBe(5);
      p.refresh(false); await flush();
      expect(p.getSnapshot().total).toBe(0);
    });

    it('chỉ tải lại các trang đang nhìn (± 1) + trang 0; trang xa bị bỏ và tải lại khi cuộn tới', async () => {
      const api = createMockLibraryApi(Array.from({ length: 3000 }, (_, i) => makeRow(i)));
      const p = new PagedFaces(api, {});
      await flush();
      for (const r of [[0, 40], [1000, 1040], [2600, 2640]] as const) { p.ensureRange(r[0], r[1]); await flush(); }
      expect(api.calls.map(c => c.offset).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([0, 800, 1000, 1200, 2400, 2600, 2800].filter(o => api.calls.some(c => c.offset === o)));
      const before = api.calls.length;
      p.refresh(false); await flush();
      const fetched = api.calls.slice(before).map(c => c.offset);
      expect(fetched).not.toContain(1000); // trang 5 (xa vùng đang nhìn quanh 2600) không tải lại
      expect(fetched.length).toBeLessThanOrEqual(4);
      expect(p.rowAt(2600)).toBeDefined();
      expect(p.rowAt(1000)).toBeUndefined(); // đánh dấu stale
      p.ensureRange(1000, 1040); await flush();
      expect(p.rowAt(1000)).toBeDefined(); // cuộn tới thì tải lại
    });
  });
});

describe('PagedFaces while a slider is dragged (only ranges change)', () => {
  const w = (lo: number): { weightClass: [number, number] } => ({ weightClass: [lo, 900] });
  it('keeps the current rows and total until the new page 0 arrives (no blank grid)', async () => {
    const api = deferredApi();
    const p = new PagedFaces(api, {});
    api.resolvers[0]({ total: 5, offset: 0, items: [makeRow(1)] }); await flush();
    p.setQuery(w(200));
    expect(p.getSnapshot().total).toBe(5);
    expect(p.rowAt(0)?.faceId).toBe(2);
    p.ensureRange(0, 50);
    expect(api.calls).toHaveLength(2); // không trộn trang của truy vấn mới vào trang cũ
    api.resolvers[1]({ total: 2, offset: 0, items: [makeRow(7)] }); await flush();
    expect(p.getSnapshot()).toMatchObject({ total: 2, query: w(200) });
    expect(p.rowAt(0)?.faceId).toBe(8);
  });
  it('shows an intermediate drag step if it arrives first, never an older one over a newer one', async () => {
    const api = deferredApi();
    const p = new PagedFaces(api, {});
    api.resolvers[0]({ total: 5, offset: 0, items: [makeRow(1)] }); await flush();
    p.setQuery(w(200)); p.setQuery(w(300)); p.setQuery(w(400));
    api.resolvers[2]({ total: 3, offset: 0, items: [makeRow(3)] }); await flush();
    expect(p.getSnapshot().total).toBe(3);
    api.resolvers[1]({ total: 4, offset: 0, items: [makeRow(4)] }); await flush();
    expect(p.getSnapshot().total).toBe(3);
    api.resolvers[3]({ total: 1, offset: 0, items: [makeRow(9)] }); await flush();
    expect(p.getSnapshot().total).toBe(1);
  });
  it('a non-range change still resets, and a late drag answer cannot overwrite it', async () => {
    const api = deferredApi();
    const p = new PagedFaces(api, {});
    api.resolvers[0]({ total: 5, offset: 0, items: [makeRow(1)] }); await flush();
    p.setQuery(w(200)); p.setQuery({ ...w(200), italic: true });
    expect(p.getSnapshot().total).toBeNull();
    api.resolvers[2]({ total: 2, offset: 0, items: [makeRow(2)] }); await flush();
    api.resolvers[1]({ total: 4, offset: 0, items: [makeRow(4)] }); await flush();
    expect(p.getSnapshot().total).toBe(2);
  });
});
