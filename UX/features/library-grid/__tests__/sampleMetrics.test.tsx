import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMockLibraryApi, makeRow } from '../api';
import { LibraryGrid } from '../LibraryGrid';
import { PreviewBlobs, parseSampleMetrics, type BlobDeps } from '../previewBlobs';
import { bucketFor, listRowMetrics } from '../types';

const h = (o: Record<string, string>) => (n: string) => o[n] ?? null;

describe('parseSampleMetrics', () => {
  it('đọc hai header; thiếu/vô lý → undefined (dùng xấp xỉ)', () => {
    expect(parseSampleMetrics(h({ 'X-FA-Baseline': '0.62', 'X-FA-CapTop': '0.21' }))).toEqual({ baseline: 0.62, capTop: 0.21 });
    expect(parseSampleMetrics(undefined)).toBeUndefined();
    expect(parseSampleMetrics(h({ 'X-FA-Baseline': '0.62' }))).toBeUndefined();
    expect(parseSampleMetrics(h({ 'X-FA-Baseline': 'x', 'X-FA-CapTop': '0.2' }))).toBeUndefined();
    expect(parseSampleMetrics(h({ 'X-FA-Baseline': '1.4', 'X-FA-CapTop': '0.2' }))).toBeUndefined();
    expect(parseSampleMetrics(h({ 'X-FA-Baseline': '0.3', 'X-FA-CapTop': '0.5' }))).toBeUndefined(); // đỉnh chữ hoa dưới baseline
  });
});

const mkBlobs = (headers?: Record<string, string>) => {
  const d: BlobDeps = { fetch: async () => ({ ok: true, status: 200, blob: async () => new Blob(['p']), text: async () => '', headers: headers ? { get: h(headers) } : undefined }), createObjectURL: () => 'blob:x', revokeObjectURL: () => {} };
  return new PreviewBlobs(d);
};
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

describe('Danh sách dùng số đo thật để dịch ảnh', () => {
  it('có header → dịch theo số thật; không header → xấp xỉ', async () => {
    const fs = 42; const px = bucketFor(fs);
    for (const [hdr, m] of [[{ 'X-FA-Baseline': '0.5', 'X-FA-CapTop': '0.1' }, { baseline: 0.5, capTop: 0.1 }], [undefined, undefined]] as const) {
      const { unmount } = render(<LibraryGrid api={createMockLibraryApi([makeRow(0)])} query={{}} width={1400} height={600} blobs={mkBlobs(hdr)} fontSize={fs} layout="list" />);
      await settle();
      const mask = screen.getAllByRole('gridcell')[0].querySelector('[data-mask]') as HTMLElement;
      expect(mask.style.transform).toBe(`translateY(${listRowMetrics(px, fs, 10, m).shift.toFixed(1)}px)`);
      unmount();
    }
  });
});
