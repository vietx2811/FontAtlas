import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { tipOf } from '../../../test/tip';
import { createMockLibraryApi, makeRow } from '../api';
import type { FontFaceLoader } from '../fontFaceLoader';
import { LibraryGrid } from '../LibraryGrid';
import { PreviewBlobs, type BlobDeps } from '../previewBlobs';

const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const blobs = () => {
  const d: BlobDeps = { fetch: async () => ({ ok: true, status: 200, blob: async () => new Blob(['p']), text: async () => '' }), createObjectURL: () => 'blob:x', revokeObjectURL: () => {} };
  return new PreviewBlobs(d);
};
/** Loader giả: mỗi lần acquire trả một promise ta tự giải, để thấy trạng thái "chưa nạp" rồi "đã nạp". */
function deferredLoader() {
  const waiting: Array<{ hash: string; index: number; resolve(v: string | null): void }> = [];
  const loader = {
    acquire: vi.fn((r: { hashHex: string; faceIndex: number }) => new Promise<string | null>(resolve => waiting.push({ hash: r.hashHex, index: r.faceIndex, resolve }))),
    release: vi.fn(), onScroll: vi.fn(),
  } as unknown as FontFaceLoader & { acquire: ReturnType<typeof vi.fn>; release: ReturnType<typeof vi.fn> };
  return { loader, waiting };
}
async function mount(rows = [makeRow(0, { family: 'Playfair Display', subfamily: 'Bold' }), makeRow(1, { family: 'Roboto', faceIndex: 1 })]) {
  const dl = deferredLoader();
  render(<LibraryGrid api={createMockLibraryApi(rows)} query={{}} width={1300} height={800} loader={dl.loader} blobs={blobs()} fontSize={34} />);
  await settle();
  return dl;
}
const names = () => screen.getAllByTestId('face-name');

describe('card title in the UI font', () => {
  // Owner: tên trên mọi thẻ dùng font giao diện; chỉ vùng preview dùng font thật.
  it('never draws the name in the card font and loads no font just for it', async () => {
    const { loader } = await mount();
    expect(names()[0].textContent).toBe('Playfair Display');
    expect(screen.getAllByTestId('face-style')[0].textContent).toBe('Bold');
    expect(names()[0].style.fontFamily).toBe('');
    expect(loader.acquire).not.toHaveBeenCalled();
  });

  it('a name that is cut gets a tooltip with the full name; a name that fits does not', async () => {
    await mount([makeRow(0, { family: 'Một cái tên rất rất dài của một gia đình font', subfamily: 'Black Condensed' })]);
    const n = names()[0];
    expect(n).not.toHaveAttribute('title');
    expect(await tipOf(n)).toBeNull();
    Object.defineProperty(n, 'scrollWidth', { configurable: true, value: 300 });
    Object.defineProperty(n, 'clientWidth', { configurable: true, value: 120 });
    expect(await tipOf(n)).toBe('Một cái tên rất rất dài của một gia đình font Black Condensed');
  });

  it('badges, star and active dot all carry tooltips instead of native titles', async () => {
    await mount([makeRow(0, { viMissing: 3, supportsVi: false, path: '/f/a.otf' })]);
    expect(await tipOf(screen.getByTestId('face-format'))).toBe('Định dạng file OTF');
    expect(await tipOf(screen.getByTestId('vi-mark'))).toBe('Tiếng Việt · thiếu 3/134 ký tự');
    expect(await tipOf(screen.getByRole('button', { name: 'Yêu thích' }))).toBe('Yêu thích');
    expect(document.querySelectorAll('[title]')).toHaveLength(0);
  });
});
