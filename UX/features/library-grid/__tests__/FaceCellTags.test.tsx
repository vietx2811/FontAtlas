import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createMockLibraryApi, makeRow } from '../api';
import { createFaceTagSource } from '../faceTags';
import { LibraryGrid } from '../LibraryGrid';
import { PreviewBlobs, type BlobDeps } from '../previewBlobs';

const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 30)); }); };
const blobs = () => new PreviewBlobs({ fetch: async () => ({ ok: true, status: 200, blob: async () => new Blob(['p']), text: async () => '' }), createObjectURL: () => 'blob:x', revokeObjectURL: () => {} } as BlobDeps);

describe('tags on the single font card footer', () => {
  it('shows up to 2 chips on one row, the filtered tag first, +n for the rest; one request per face', async () => {
    const tagsOf = vi.fn(async (f: { hashHex: string }) => (f.hashHex === makeRow(0).hashHex
      ? [{ id: 1, name: 'Brand' }, { id: 2, name: 'Một tag có tên rất dài không được xuống dòng' }, { id: 3, name: 'Menu' }]
      : []));
    const src = createFaceTagSource({ tagsOf }, new Set([3]));
    render(<LibraryGrid api={createMockLibraryApi([makeRow(0), makeRow(1)])} query={{}} width={1300} height={800} loader={null} blobs={blobs()} fontSize={42} faceTags={src} />);
    await settle();
    const [a, b] = screen.getAllByRole('gridcell');
    expect(within(a).getAllByTestId('card-tag').map(e => e.textContent)).toEqual(['Menu', 'Brand']);
    expect(within(a).getByTestId('card-tags-more').textContent).toBe('+1');
    expect(within(b).queryAllByTestId('card-tag')).toHaveLength(0);
    expect(within(b).queryByTestId('card-tags-more')).toBeNull();
    const calls = tagsOf.mock.calls.length;
    fireEvent.click(within(a).getByTestId('card-tags-more'));
    expect(within(a).getByTestId('card-tags-pop').querySelectorAll('[data-testid="card-tag"]')).toHaveLength(3);
    expect(tagsOf.mock.calls.length).toBe(calls);
  });
});

describe('chipsThatFit', () => {
  it('chưa đo → 2; đủ chỗ cho tất cả thì không +n; chật thì bớt chip nhưng luôn còn ≥ 1', async () => {
    const { chipsThatFit } = await import('../cardParts');
    expect(chipsThatFit(['Brand', 'Menu', 'Poster'], null)).toBe(2); // chưa đo
    expect(chipsThatFit(['Brand', 'Menu', 'Poster'], 0)).toBe(0); // hết chỗ: ẩn, không co còn "S…"
    expect(chipsThatFit(['Brand', 'Menu'], 200)).toBe(2);
    expect(chipsThatFit(['Brand', 'Menu', 'Poster'], 200)).toBe(3);
    expect(chipsThatFit(['Brand', 'Menu', 'Poster'], 90)).toBe(1);
    expect(chipsThatFit(['Một tag có tên rất dài không được xuống dòng', 'Menu'], 40)).toBe(0);
    expect(chipsThatFit(['Sans'], 30)).toBe(0);
    expect(chipsThatFit(['Sans'], 44)).toBe(1);
  });
});
