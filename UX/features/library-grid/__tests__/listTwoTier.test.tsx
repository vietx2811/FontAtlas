import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMockLibraryApi, makeRow } from '../api';
import { LibraryGrid } from '../LibraryGrid';
import { PreviewBlobs, type BlobDeps } from '../previewBlobs';
import { SAMPLE_BASELINE, SAMPLE_CAP_TOP, bucketFor, listRowMetrics, previewBox } from '../types';

const blobs = () => {
  const d: BlobDeps = { fetch: async () => ({ ok: true, status: 200, blob: async () => new Blob(['p']), text: async () => '' }), createObjectURL: () => 'blob:x', revokeObjectURL: () => {} };
  return new PreviewBlobs(d);
};
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const row = () => ({ ...makeRow(0), family: 'Bebas Neue', subfamily: 'Regular' });

describe('Danh sách hai tầng', () => {
  it.each([30, 42, 72])('cỡ %i: tên (không có kiểu) ở tầng 1, kiểu ở tầng 2; chiều cao dòng và dịch ảnh theo listRowMetrics', async fs => {
    render(<LibraryGrid api={createMockLibraryApi([row()])} query={{}} width={1400} height={600} blobs={blobs()} fontSize={fs} layout="list" />);
    await settle();
    const cell = screen.getAllByRole('gridcell')[0];
    expect(cell.querySelector('.fa-meta-r1 [data-testid="face-name"]')?.textContent).toBe('Bebas Neue');
    expect(cell.querySelector('.fa-meta-r2 [data-testid="face-style"]')?.textContent).toBe('Regular');
    const m = listRowMetrics(bucketFor(fs), fs, 10);
    expect(cell.style.height).toBe(`${m.rowHeight}px`);
    expect(cell.querySelector('.fa-spec')?.getAttribute('data-aligned')).toBe('middle');
    const mask = cell.querySelector('[data-mask]') as HTMLElement;
    expect(mask.style.transform).toBe(`translateY(${m.shift.toFixed(1)}px)`);
    const box = previewBox(bucketFor(fs), fs).height;
    expect((SAMPLE_CAP_TOP + SAMPLE_BASELINE) / 2 * box + m.shift).toBeCloseTo(box / 2, 6);
  });
  it('Lưới không đổi: không có cụm hai tầng', async () => {
    render(<LibraryGrid api={createMockLibraryApi([row()])} query={{}} width={1400} height={600} blobs={blobs()} fontSize={42} layout="grid" />);
    await settle();
    expect(document.querySelector('.fa-meta-r2')).toBeNull();
  });
});
