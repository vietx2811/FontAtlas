import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createMockLibraryApi, makeRow } from '../api';
import type { FontFaceLoader } from '../fontFaceLoader';
import { LibraryGrid } from '../LibraryGrid';
import { PreviewBlobs, type BlobDeps } from '../previewBlobs';

const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const blobs = () => new PreviewBlobs({ fetch: async () => ({ ok: true, status: 200, blob: async () => new Blob(['p']), text: async () => '' }), createObjectURL: () => 'blob:x', revokeObjectURL: () => {} } as BlobDeps);
const loader = { acquire: vi.fn(async () => null), release: vi.fn(), onScroll: vi.fn() } as unknown as FontFaceLoader;

describe('LibraryGrid: hàng cuối thiếu thẻ', () => {
  it.each(['grid', 'list'] as const)('%s: mọi hàng chia cột bằng nhau, không phụ thuộc số thẻ trong hàng', async layout => {
    render(<LibraryGrid api={createMockLibraryApi(Array.from({ length: 8 }, (_, i) => makeRow(i)))} query={{}} loader={loader} blobs={blobs()}
      fontSize={34} layout={layout} width={1500} height={800} onSelect={() => {}} />);
    await settle();
    const cols = Number(screen.getByRole('grid').getAttribute('aria-colcount'));
    const rows = screen.getAllByRole('row');
    if (layout === 'grid') expect(8 % cols).not.toBe(0);
    // Hộp của thẻ thật và ô trống khác nhau (padding) nên không được chia chỗ bằng flex: cột phải cố định theo số cột.
    for (const r of rows) expect(r.style.gridTemplateColumns).toBe(`repeat(${cols}, minmax(0, 1fr))`);
    expect(rows.flatMap(r => Array.from(r.children))).toHaveLength(8);
  });
});
