import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockLibraryApi, makePreviewUrl, makeRow } from '../api';
import { LibraryGrid } from '../LibraryGrid';
import { PreviewBlobs, type BlobDeps } from '../previewBlobs';
import { PX_BUCKETS, W_BUCKETS, previewBox, wBucketFor } from '../types';

const pngRatio = (px: number, w: number) => ((13 * px * w) / 10) / Math.floor((7 * px) / 3);

describe('bậc bề rộng ảnh preview (w)', () => {
  it('previewBox(px, size, w): rộng = 13·size·w/10, cao không đổi, tỉ lệ đúng PNG ở mọi bậc (±1%)', () => {
    for (const px of PX_BUCKETS) for (const w of W_BUCKETS) for (let s = 18; s <= 72; s += 6) {
      const b = previewBox(px, s, w);
      expect(b.width).toBeCloseTo((13 * s * w) / 10, 6);
      expect(b.height).toBeCloseTo(previewBox(px, s).height, 6);
      expect(Math.abs(b.width / b.height / pngRatio(px, w) - 1), `px=${px} s=${s} w=${w}`).toBeLessThanOrEqual(0.01);
    }
  });
  it('wBucketFor chọn bậc nhỏ nhất phủ được bề rộng khung, tối đa 30', () => {
    expect(wBucketFor(30, 300)).toBe(10); // 13·30 = 390 ≥ 300
    expect(wBucketFor(30, 391)).toBe(15); // 585
    expect(wBucketFor(30, 700)).toBe(20); // 780
    expect(wBucketFor(30, 1000)).toBe(30); // 1170
    expect(wBucketFor(30, 5000)).toBe(30); // trần
    expect(wBucketFor(30, 0)).toBe(10);
  });
  it('URL: bậc 10 giữ nguyên URL cũ; bậc khác thêm &w=', () => {
    const u = makePreviewUrl(n => `/p/${n}`);
    const base = { text: 'A', px: 48 as const, generation: 1, rendererVersion: 'r' };
    const row = { hashHex: 'ab', faceIndex: 0 };
    expect(u(row, base)).not.toContain('w=');
    expect(u(row, { ...base, w: 10 })).not.toContain('w=');
    expect(u(row, { ...base, w: 20 })).toMatch(/&w=20$/);
  });
});

const blobs = () => {
  const d: BlobDeps = { fetch: async () => ({ ok: true, status: 200, blob: async () => new Blob(['p']), text: async () => '' }), createObjectURL: () => 'blob:x', revokeObjectURL: () => {} };
  return new PreviewBlobs(d);
};
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

describe('LibraryGrid chọn bậc w theo bề rộng dòng (chỉ Danh sách), debounce, chỉ đổi khi sang bậc mới', () => {
  beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); });
  afterEach(() => { vi.useRealTimers(); });
  const mk = (ws: Array<number | undefined>) => {
    const api = createMockLibraryApi([makeRow(0)]);
    const orig = api.previewUrl;
    api.previewUrl = (row, o) => { ws.push(o.w); return orig(row, o); };
    return api;
  };
  it('Lưới luôn w=10', async () => {
    const ws: Array<number | undefined> = [];
    render(<LibraryGrid api={mk(ws)} query={{}} width={2000} height={600} blobs={blobs()} fontSize={30} layout="grid" />);
    await settle();
    expect(ws.length).toBeGreaterThan(0);
    expect(ws.every(w => w === undefined || w === 10)).toBe(true);
  });
  it('Danh sách rộng 2000 → bậc 30; ảnh hiển thị rộng 13·size·3', async () => {
    const ws: Array<number | undefined> = [];
    render(<LibraryGrid api={mk(ws)} query={{}} width={2000} height={600} blobs={blobs()} fontSize={30} layout="list" />);
    await settle();
    expect(ws.at(-1)).toBe(30);
    const mask = screen.getAllByRole('gridcell')[0].querySelector('[data-mask]') as HTMLElement;
    expect(parseFloat(mask.style.width)).toBeCloseTo(13 * 30 * 3, 4);
  });
  it('Danh sách hẹp (500) → bậc 10', async () => {
    const ws: Array<number | undefined> = [];
    render(<LibraryGrid api={mk(ws)} query={{}} width={500} height={600} blobs={blobs()} fontSize={30} layout="list" />);
    await settle();
    expect(ws.at(-1) ?? 10).toBe(10);
  });
});

describe('bề rộng khung chữ mẫu đo thật', () => {
  beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); });
  afterEach(() => { vi.useRealTimers(); });
  it('dùng clientWidth của .fa-spec khi có (khung 700 ở lưới 2000 → bậc 20 với cỡ 30: 13·30·2=780 ≥ 700)', async () => {
    const desc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return (this as HTMLElement).classList.contains('fa-spec') ? 700 : 0; } });
    try {
      const ws: Array<number | undefined> = [];
      const api = createMockLibraryApi([makeRow(0)]); const orig = api.previewUrl;
      api.previewUrl = (row, o) => { ws.push(o.w); return orig(row, o); };
      render(<LibraryGrid api={api} query={{}} width={2000} height={600} blobs={blobs()} fontSize={30} layout="list" />);
      await settle();
      await act(async () => { await vi.advanceTimersByTimeAsync(400); }); // debounce 200ms
      await settle();
      expect(ws.at(-1)).toBe(20);
    } finally { if (desc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', desc); else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth; }
  });
});
