import { StrictMode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockLibraryApi, makeRow, type MockApi } from '../api';
import { FontFaceLoader } from '../fontFaceLoader';
import { HOVER_DELAY_MS, LibraryGrid, type LibraryGridProps } from '../LibraryGrid';
import { PENDING_AFTER_MS } from '../useLate';
import { PreviewBlobs, type BlobDeps } from '../previewBlobs';

const rows = Array.from({ length: 5000 }, (_, i) => makeRow(i));
const flush = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });
/** Chuỗi previewInfo → trang → fetch blob → rAF (setTimeout 0 trong setup) cần vài lượt microtask + timer. */
const settle = async () => {
  for (let i = 0; i < 5; i++) { await flush(); await act(async () => { await new Promise(r => setTimeout(r, 0)); }); }
  await flush();
};

function stubLoader() {
  return { acquire: vi.fn(async (r: { faceIndex: number }) => (r.faceIndex > 0 ? null : 'fa-live')), release: vi.fn(), onScroll: vi.fn() } as unknown as FontFaceLoader & { acquire: ReturnType<typeof vi.fn>; release: ReturnType<typeof vi.fn> };
}
function blobs(status: (url: string) => number = () => 200) {
  const fetched: string[] = []; let n = 0;
  const d: BlobDeps = {
    fetch: async (url) => { fetched.push(url); const s = status(url); return { ok: s === 200, status: s, blob: async () => new Blob(['p']), text: async () => 'no_outlines' }; },
    createObjectURL: () => `blob:${++n}`, revokeObjectURL: () => {},
  };
  return { b: new PreviewBlobs(d), fetched };
}
function ui(api: MockApi, extra: Partial<LibraryGridProps>, deps: { loader: ReturnType<typeof stubLoader>; b: PreviewBlobs }) {
  return <LibraryGrid api={api} query={{}} width={1300} height={800} loader={deps.loader} blobs={deps.b} {...extra} />;
}
async function mount(extra: Partial<LibraryGridProps> = {}, data = rows, status?: (u: string) => number) {
  const api = createMockLibraryApi(data);
  const loader = stubLoader(); const { b, fetched } = blobs(status);
  const r = render(ui(api, extra, { loader, b }));
  await settle();
  return { ...r, api, loader, b, fetched, rerenderWith: (e: Partial<LibraryGridProps>) => r.rerender(ui(api, { ...extra, ...e }, { loader, b })) };
}
const cells = () => screen.getAllByRole('gridcell');

afterEach(() => { vi.useRealTimers(); document.documentElement.classList.remove('dark'); });

it('mask stylesheet tints with the theme foreground; img fallback inverts in dark', () => {
  const css = readFileSync(resolve(__dirname, '../libraryGrid.css'), 'utf8');
  expect(css).toMatch(/\.fa-preview-mask\s*{[^}]*background-color:\s*var\(--foreground\)/);
  expect(css).toMatch(/-webkit-mask-image:\s*var\(--preview-url\)/);
  expect(css).toMatch(/\.dark\s+\.fa-preview-img\s*{[^}]*filter:\s*invert\(1\)/);
});

describe('LibraryGrid', () => {
  it('virtualizes: only a few rows of 5000 are in the DOM', async () => {
    await mount();
    expect(cells().length).toBeGreaterThan(0);
    expect(cells().length).toBeLessThan(100);
    expect(screen.getByRole('grid')).toHaveAttribute('aria-rowcount', String(Math.ceil(5000 / 3)));
  });

  it('mask mode: one fetch per url, blob url in the mask, ready after a frame', async () => {
    const { fetched } = await mount();
    const c = cells()[0];
    expect(c).toHaveAttribute('data-state', 'ready');
    expect(c.querySelector('img')).toBeNull();
    const mask = c.querySelector('[data-mask]') as HTMLElement;
    expect(mask).toHaveClass('fa-preview-mask');
    expect(mask.style.getPropertyValue('--preview-url')).toMatch(/^url\("blob:\d+"\)$/);
    expect(new Set(fetched).size).toBe(fetched.length);
  });

  it('theme_toggle_keeps_preview', async () => {
    const { fetched } = await mount();
    const before = fetched.length;
    document.documentElement.classList.add('dark');
    await settle();
    expect(fetched.length).toBe(before);
    expect(cells()[0]).toHaveAttribute('data-state', 'ready');
  });

  it('text_change_keeps_old_image_until_new_ready and uses a backend generation', async () => {
    const { api, rerenderWith } = await mount({ sampleText: 'Một' });
    const c = () => cells()[0];
    const oldShown = c().getAttribute('data-shown-url')!;
    expect(oldShown).toMatch(/g=0/);
    rerenderWith({ sampleText: 'Hai' });
    expect(c().getAttribute('data-shown-url')).toBe(oldShown); // chưa đổi ảnh ngay
    await settle();
    expect(api.currentGeneration()).toBe(1);
    expect(c().getAttribute('data-shown-url')).toMatch(/g=1/);
    expect(c().getAttribute('data-shown-url')).toContain(encodeURIComponent('Hai'));
    expect(c()).toHaveAttribute('data-state', 'ready');
  });

  it('remount_uses_backend_generation', async () => {
    const api = createMockLibraryApi(rows);
    await api.bumpGeneration(); await api.bumpGeneration(); // backend đã ở thế hệ 2 (phiên trước)
    const loader = stubLoader(); const { b } = blobs();
    const first = render(ui(api, {}, { loader, b })); await settle();
    first.unmount();
    render(ui(api, {}, { loader, b })); await settle();
    expect(cells()[0].getAttribute('data-shown-url')).toMatch(/g=2/);
  });

  it('works_under_strict_mode', async () => {
    const api = createMockLibraryApi(rows);
    const loader = stubLoader(); const { b } = blobs();
    render(<StrictMode>{ui(api, {}, { loader, b })}</StrictMode>);
    await settle();
    expect(cells().length).toBeGreaterThan(0);
    expect(cells()[0]).toHaveAttribute('data-state', 'ready');
    expect(cells()[0].getAttribute('data-shown-url')).toMatch(/g=0/);
  });

  it('error_state_shows_placeholder', async () => {
    await mount({}, rows.slice(0, 3), () => 422);
    const c = cells()[0];
    expect(c).toHaveAttribute('data-state', 'error');
    expect(c).toHaveTextContent('Không có preview');
  });

  it('img fallback mode renders a plain img with the protocol url', async () => {
    const { fetched } = await mount({ previewMode: 'img' }, rows.slice(0, 3));
    const img = cells()[0].querySelector('img.fa-preview-img') as HTMLImageElement;
    expect(img.getAttribute('src')).toMatch(/^\/preview\/0{64}_0_48\.png\?/);
    expect(fetched).toHaveLength(0);
    fireEvent.load(img);
    expect(cells()[0]).toHaveAttribute('data-state', 'ready');
  });

  it('hover loads live font after delay and releases on leave', async () => {
    const { loader } = await mount();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const c = cells()[0];
    const [acq, rel] = [loader.acquire.mock.calls.length, loader.release.mock.calls.length];
    fireEvent.pointerEnter(c);
    expect(loader.acquire).toHaveBeenCalledTimes(acq);
    await act(async () => { await vi.advanceTimersByTimeAsync(HOVER_DELAY_MS); });
    expect(loader.acquire).toHaveBeenCalledTimes(acq + 1);
    expect(c).toHaveAttribute('data-state', 'live');
    fireEvent.pointerLeave(c);
    expect(loader.release).toHaveBeenCalledTimes(rel + 1);
  });

  it('live font renders at the same size as the preview (no jump, no clipping)', async () => {
    await mount({ px: 48 });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const c = cells()[0];
    fireEvent.pointerEnter(c);
    await act(async () => { await vi.advanceTimersByTimeAsync(HOVER_DELAY_MS); });
    const span = c.querySelector('span[data-live]') as HTMLElement;
    expect(span.style.fontSize).toBe('24px'); // ảnh vẽ ở 48 px trên canvas 2× → 24 css px
  });

  it('hover_on_ttc_face_keeps_preview', async () => {
    const { loader } = await mount({}, [makeRow(0, { faceIndex: 1 })]);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const c = cells()[0];
    const acq = loader.acquire.mock.calls.length;
    fireEvent.pointerEnter(c);
    await act(async () => { await vi.advanceTimersByTimeAsync(HOVER_DELAY_MS); });
    expect(loader.acquire).toHaveBeenCalledTimes(acq); // không nạp thêm để vẽ live
    expect(c).toHaveAttribute('data-state', 'ready');
  });

  it('click and Enter select the face', async () => {
    const onSelect = vi.fn();
    await mount({ onSelect });
    const c = cells()[1];
    fireEvent.click(c);
    fireEvent.keyDown(c, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledTimes(2);
    expect(onSelect.mock.calls[0][0].faceId).toBe(2);
  });

  it('disposes its own FontFaceLoader on unmount', async () => {
    const spy = vi.spyOn(FontFaceLoader.prototype, 'dispose');
    const api = createMockLibraryApi(rows.slice(0, 3)); const { b } = blobs();
    const r = render(<LibraryGrid api={api} query={{}} width={1300} height={800} blobs={b} />);
    await settle();
    r.unmount();
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('never leaves orphan cells when a refetch briefly shows a face at two positions', async () => {
    // Seen in the native app during a scan: pages refetched while the list grew, the same face sat at
    // two indices of one row, and keying cells by faceId left a stale "loading" cell in the DOM.
    const base = rows.slice(0, 6);
    const dup = [base[0], base[1], base[1], base[3], base[4], base[4]];
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const loader = stubLoader(); const { b } = blobs();
    const r = render(ui(createMockLibraryApi(base), {}, { loader, b }));
    await settle();
    r.rerender(ui(createMockLibraryApi(dup), {}, { loader, b }));
    await settle();
    r.rerender(ui(createMockLibraryApi(base), {}, { loader, b }));
    await settle();
    expect(cells()).toHaveLength(6);
    expect(new Set(cells().map(c => c.getAttribute('data-face-id'))).size).toBe(6);
    expect(err.mock.calls.filter(c => String(c[0]).includes('same key'))).toEqual([]);
    err.mockRestore();
  });

  it('shows the empty state', async () => {
    await mount({ query: { text: 'khong co font nao' } });
    expect(screen.getByText('Không có font nào khớp')).toBeInTheDocument();
  });

  it('recovers when the backend generation moved on elsewhere (410)', async () => {
    const api = createMockLibraryApi(rows);
    const realInfo = api.previewInfo.bind(api);
    let first = true;
    // Trả thế hệ 0 nhưng backend đã sang 1 (ví dụ một lần bump treo của grid cũ tới sau).
    api.previewInfo = async () => { const i = await realInfo(); if (first) { first = false; await api.bumpGeneration(); } return i; };
    const loader = stubLoader(); const { b } = blobs(u => (u.includes('g=0') ? 410 : 200));
    render(ui(api, {}, { loader, b }));
    await settle();
    expect(cells()[0]).toHaveAttribute('data-state', 'ready');
    expect(cells()[0].getAttribute('data-shown-url')).toMatch(/g=1/);
  });

  it('shows an error when preview info cannot be loaded', async () => {
    const api = createMockLibraryApi(rows);
    api.previewInfo = async () => { throw new Error('ipc'); };
    const { b } = blobs();
    render(<LibraryGrid api={api} query={{}} width={1300} height={800} loader={stubLoader()} blobs={b} />);
    await settle();
    expect(screen.getByRole('alert')).toHaveTextContent('Không tải được preview');
  });

  it('a failed page keeps the grid and can be retried', async () => {
    let failing = true;
    const api = createMockLibraryApi(rows, { fail: q => ((q.offset ?? 0) >= 200 && failing ? new Error('bận') : null) });
    const { b } = blobs();
    render(<LibraryGrid api={api} query={{}} width={1300} height={8000} loader={stubLoader()} blobs={b} />); // cao → cần trang 1
    await settle();
    expect(cells().length).toBeGreaterThan(0);
    expect(screen.getByRole('alert')).toHaveTextContent('bận');
    expect(api.calls.filter(c => c.offset === 200)).toHaveLength(1); // không tự fetch lại liên tục
    failing = false;
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    await settle();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(api.calls.filter(c => c.offset === 200)).toHaveLength(2);
  });

  it('shows the backend error state', async () => {
    const api = createMockLibraryApi(rows, { fail: () => new Error('db hỏng') });
    const { b } = blobs();
    render(<LibraryGrid api={api} query={{}} width={1300} height={800} loader={stubLoader()} blobs={b} />);
    await settle();
    expect(screen.getByRole('alert')).toHaveTextContent('Lỗi tải thư viện: db hỏng');
  });
});

describe('loading look: no running bar, dim + pulsing skeletons', () => {
  it('a new query dims the old results (still clickable) after the threshold, with no progress bar element', async () => {
    const api = createMockLibraryApi(rows);
    const q = api.queryFaces.bind(api); let release: () => void = () => {};
    const gate = new Promise<void>(r => { release = r; });
    let slow = false;
    (api as { queryFaces: typeof api.queryFaces }).queryFaces = async (...a) => { if (slow) await gate; return q(...a); };
    const loader = stubLoader(); const { b } = blobs();
    const r = render(ui(api, {}, { loader, b })); await settle();
    slow = true;
    vi.useFakeTimers();
    r.rerender(ui(api, { query: { text: 'a' } }, { loader, b }));
    await act(async () => { await vi.advanceTimersByTimeAsync(PENDING_AFTER_MS + 20); });
    const grid = screen.getByRole('grid');
    expect(grid).toHaveAttribute('data-pending', 'true');
    expect(grid).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByTestId('grid-status')).toHaveTextContent('Đang tải'); // trình đọc màn hình: status ẩn thị giác thay thanh cũ
    expect(screen.getByTestId('grid-status')).toHaveAttribute('aria-live', 'polite');
    expect(document.querySelector('.fa-pending')).toBeNull();
    expect(cells().length).toBeGreaterThan(0); // thẻ cũ vẫn còn, không thay bằng skeleton
    release();
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
  });

  it('a silent content refresh (refreshKey, e.g. re-analysing one face) never dims or skeletons the grid', async () => {
    vi.useFakeTimers();
    const api = createMockLibraryApi(rows);
    const loader = stubLoader(); const { b } = blobs();
    const r = render(ui(api, { refreshKey: 0 }, { loader, b }));
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    const before = cells().length;
    r.rerender(ui(api, { refreshKey: 1 }, { loader, b }));
    await act(async () => { await vi.advanceTimersByTimeAsync(PENDING_AFTER_MS * 3); });
    const grid = screen.getByRole('grid');
    expect(grid).not.toHaveAttribute('data-pending');
    expect(grid).not.toHaveAttribute('aria-busy');
    expect(screen.getByTestId('grid-status').textContent).toBe('');
    expect(document.querySelectorAll('[data-testid="grid-skeleton"]').length).toBe(0);
    expect(cells().length).toBe(before);
  });

  it('empty cells are skeletons that pulse (fa-skel), staggered by --k', async () => {
    const api = createMockLibraryApi(rows);
    (api as { queryFaces: typeof api.queryFaces }).queryFaces = () => new Promise(() => {});
    const loader = stubLoader(); const { b } = blobs();
    render(ui(api, {}, { loader, b }));
    await act(async () => { await Promise.resolve(); });
    const sk = [...document.querySelectorAll<HTMLElement>('[data-testid="grid-skeleton"]')];
    // trước khi có total chưa dựng ô nào; nếu dựng thì phải là skeleton có xung
    for (const s of sk) { expect(s.className).toContain('fa-skel'); expect(s.style.getPropertyValue('--k')).not.toBe(''); }
  });

  it('the stylesheet pulses skeletons softly, dims at .6 and is static under reduced motion', () => {
    const sk = readFileSync(resolve(__dirname, '../../../components/ui/skeleton.css'), 'utf8');
    expect(sk).toMatch(/\.fa-skel\s*{[^}]*animation:\s*fa-skel-pulse 1\.4s ease-in-out infinite/);
    expect(sk).toMatch(/prefers-reduced-motion: reduce\)\s*{\s*\.fa-skel\s*{\s*animation:\s*none/);
    const g = readFileSync(resolve(__dirname, '../gridPending.css'), 'utf8');
    expect(g).toMatch(/\[data-pending="true"\] \[role="gridcell"\][^}]*opacity:\s*\.6/);
    expect(g).not.toMatch(/pending-run|\.fa-pending/);
  });
});
