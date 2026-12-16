import { describe, expect, it } from 'vitest';
import { makeRow } from '../api';
import { PAGE_SIZE, PagedFaces } from '../pagedFaces';
import type { FacePage, FaceQuery, GridQuery } from '../types';

/**
 * Thăm dò: chuỗi đổi bộ lọc / kéo thanh trượt / reset với phản hồi về LỘN thứ tự (và có lỗi). Sau khi mọi phản hồi đã về,
 * lưới phải ở trạng thái của truy vấn CUỐI: không pending, đúng queryKey, đúng total, hàng của trang thuộc đúng truy vấn đó.
 */
function mulberry(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const key = (q: FaceQuery) => { const { offset: _o, limit: _l, ...rest } = q; return JSON.stringify(rest); };
const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };
/** total phụ thuộc truy vấn; truy vấn có `tagIds` cho 0 hoặc rất ít kết quả như một bộ lọc thật. */
const totalOf = (q: FaceQuery) => (q.tagIds?.length ? hash(key(q)) % 3 : 450 + (hash(key(q)) % 300));
const faceBase = (q: FaceQuery) => (hash(key(q)) % 1000) * 100000;

const FILTERS: GridQuery[] = [
  {}, { rawAxisRanges: [{ axis: 'wght', range: [300, 500] }] } as GridQuery, { rawAxisRanges: [{ axis: 'wght', range: [300, 700] }] } as GridQuery,
  { tagIds: [1] }, { tagIds: [2] }, { italic: true }, { variable: true }, { gfTags: ['a'] } as GridQuery, { weightClass: [300, 400] } as GridQuery, { vi: 'full' } as GridQuery,
];

async function run(seed: number, steps: number) {
  const rnd = mulberry(seed);
  const pending: Array<{ q: FaceQuery; res(p: FacePage): void; rej(e: Error): void }> = [];
  const api = { queryFaces: (q: FaceQuery) => new Promise<FacePage>((res, rej) => pending.push({ q, res, rej })) };
  let q: GridQuery = FILTERS[0];
  const p = new PagedFaces(api, q);
  const settle = async (n = rnd() < 0.5 ? 1 : 3) => {
    for (let i = 0; i < n && pending.length; i++) {
      const at = Math.floor(rnd() * pending.length); const [it] = pending.splice(at, 1);
      if (rnd() < 0.03) it.rej(new Error('boom'));
      else { const total = totalOf(it.q); const off = it.q.offset ?? 0; const cnt = Math.max(0, Math.min(it.q.limit ?? PAGE_SIZE, total - off)); it.res({ total, offset: off, items: Array.from({ length: cnt }, (_, k) => makeRow(faceBase(it.q) + off + k)) }); }
      for (let k = 0; k < 5; k++) await Promise.resolve();
    }
  };
  for (let s = 0; s < steps; s++) {
    const r = rnd();
    if (r < 0.55) { q = FILTERS[Math.floor(rnd() * FILTERS.length)]; p.setQuery(q); }
    else if (r < 0.65) { q = {}; p.setQuery(q); } // reset
    else if (r < 0.75) p.ensureRange(Math.floor(rnd() * 600), Math.floor(rnd() * 600) + 40);
    else if (r < 0.8) p.refresh(false);
    else if (r < 0.85) p.retry();
    await settle();
  }
  // Rút hết phản hồi còn lại (thứ tự ngẫu nhiên), kèm các lần tải thêm do ensureRange / retry sinh ra.
  for (let guard = 0; guard < 200 && pending.length; guard++) { await settle(1); p.ensureRange(0, 40); }
  for (let guard = 0; guard < 200 && pending.length; guard++) await settle(1);
  return { p, q };
}

describe('PagedFaces: chuỗi thao tác lộn xộn', () => {
  it('luôn kết thúc ở trạng thái của truy vấn cuối (không kẹt pending, không dữ liệu của truy vấn cũ)', async () => {
    const bad: string[] = [];
    for (let seed = 1; seed <= 400; seed++) {
      const { p, q } = await run(seed, 14);
      const s = p.getSnapshot();
      const want = totalOf(q);
      const row0 = p.rowAt(0);
      const issues: string[] = [];
      if (s.pending) issues.push('pending kẹt');
      if (s.queryKey !== JSON.stringify(q)) issues.push(`queryKey lệch (${s.queryKey} ≠ ${JSON.stringify(q)})`);
      if (!s.error && s.total !== want) issues.push(`total ${s.total} ≠ ${want}`);
      if (!s.error && want > 0 && row0 && row0.faceId !== faceBase(q) + 1) issues.push('hàng 0 thuộc truy vấn khác');
      if (!s.error && want > 0 && !row0) issues.push('hàng 0 trống');
      if (issues.length) bad.push(`seed ${seed}: ${issues.join('; ')}`);
    }
    expect(bad.slice(0, 12)).toEqual([]);
  });
});
