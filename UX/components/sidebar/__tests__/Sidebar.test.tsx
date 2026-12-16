import { useSmartEditor } from '../../../store/smartEditor';
import { act, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useNoticeStore } from '../../../store/notices';
import { CmdError } from '../../../api/types';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useCloudDownloadStore } from '../../../store/cloudDownload';
import { useScanStore } from '../../../store/scan';
import { useUiStore } from '../../../store/ui';
import { useFaceDragStore } from '../../../store/faceDrag';
import { Sidebar } from '../Sidebar';
import { tipOf } from '../../../test/tip';
import { expectFirstPage, markReady, resetReadiness, useReadiness } from '../../../store/readiness';

const initial = useUiStore.getState();
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
/** `legacy`: bản chạy chưa có Library (thêm thư mục thẳng, không hỏi Theo dõi / Chép vào Library). */
async function mount(over: Partial<React.ComponentProps<typeof Sidebar>> = {}, legacy = false) {
  const api = createMockApi(legacy ? { library: { unsupported: true } } : {});
  const r = render(<Sidebar api={api} pickFolder={async () => null} {...over} />);
  await settle();
  return { api, ...r };
}

describe('Sidebar', () => {
  beforeEach(() => { useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });

  it('counts, duplicates and pairings wait for the first page of the grid; the lists and the splash do not', async () => {
    resetReadiness(); expectFirstPage();
    const api = createMockApi();
    const faces = vi.spyOn(api, 'queryFaces'); const dups = vi.spyOn(api, 'duplicateSummary'); const cases = vi.spyOn(api, 'listCases'); const cols = vi.spyOn(api, 'listCollections');
    render(<Sidebar api={api} pickFolder={async () => null} />);
    await settle();
    expect(screen.getByRole('button', { name: /^Dự án khách/ })).toBeTruthy();
    expect(useReadiness.getState().done.sidebar).toBe(true);
    expect([faces.mock.calls.length, dups.mock.calls.length, cases.mock.calls.length, cols.mock.calls.length]).toEqual([0, 0, 0, 0]); // Font Set: đọc nó tính lại Smart Set
    act(() => markReady('view'));
    await settle();
    expect(dups).toHaveBeenCalled();
    expect(cols).toHaveBeenCalled();
    expect(within(screen.getByRole('button', { name: /Tất cả/ })).getByText(/^\d+$/).textContent).not.toBe('0');
    resetReadiness();
  });

  it('lists nav items with counts and marks the current view', async () => {
    await mount();
    const all = screen.getByRole('button', { name: /Tất cả/ });
    expect(all.getAttribute('aria-current')).toBe('true');
    expect(within(all).getByText(/^\d+$/).textContent).not.toBe('0');
    fireEvent.click(screen.getByRole('button', { name: /Yêu thích/ }));
    expect(useUiStore.getState().view).toBe('star');
    fireEvent.click(screen.getByRole('button', { name: /Đang bật/ }));
    expect(useUiStore.getState().view).toBe('active');
  });

  it('shows sources with face counts, and strikes through an unplugged drive', async () => {
    await mount();
    const src = screen.getByRole('button', { name: /^Dự án khách/ });
    fireEvent.click(src);
    expect(useUiStore.getState().view).toBe('src:2');
    const gone = screen.getByRole('button', { name: /^Ổ ngoài/ });
    expect(gone.getAttribute('data-unavailable')).toBe('true');
    expect(await tipOf(gone)).toMatch(/chưa kết nối/i);
  });

  it('leaves Settings when selecting a sidebar view, including the current view', async () => {
    await mount();
    for (const [name, view] of [[/Tất cả/, 'all'], [/Yêu thích/, 'star'], [/^Dự án khách/, 'src:2']] as const) {
      act(() => useUiStore.getState().setSettingsOpen(true));
      fireEvent.click(screen.getByRole('button', { name }));
      expect(useUiStore.getState().view).toBe(view);
      expect(useUiStore.getState().settingsOpen).toBe(false);
    }
  });

  it('leaves Settings when selecting a tag filter', async () => {
    const api = createMockApi();
    await api.createTag('serif');
    render(<Sidebar api={api} pickFolder={async () => null} />);
    await settle();
    act(() => useUiStore.getState().setSettingsOpen(true));
    fireEvent.click(screen.getByRole('button', { name: 'serif' }));
    expect(useUiStore.getState().filters.tagIds).toHaveLength(1);
    expect(useUiStore.getState().settingsOpen).toBe(false);
  });

  it('sections collapse with aria-expanded and persist through the store', async () => {
    await mount();
    const head = screen.getByRole('button', { name: /^Thư mục theo dõi/ });
    expect(head.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(head);
    expect(head.getAttribute('aria-expanded')).toBe('false');
    expect(useUiStore.getState().openSections.src).toBe(false);
  });

  it('creates a collection and selects it', async () => {
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Thêm set' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Font Set mới' }));
    const input = screen.getByRole('textbox', { name: 'Tên Font Set' });
    fireEvent.change(input, { target: { value: 'Menu quán' } });
    fireEvent.keyDown(input, { key: 'Enter', currentTarget: { value: 'Menu quán' } });
    await settle();
    expect(screen.getByRole('button', { name: /^Menu quán/ })).toBeTruthy();
    expect(useUiStore.getState().view).toMatch(/^col:/);
  });

  it('Smart Set: menu ghi Xoá Smart Set…, không có Nhân bản, hộp xác nhận nói chỉ xoá điều kiện', async () => {
    const api = createMockApi();
    const smart = await api.createCollection('Serif đọc dài', null);
    const list = api.listCollections.bind(api);
    api.listCollections = async () => (await list()).map(c => (c.id === smart.id ? { ...c, smart: true } : c));
    render(<Sidebar api={api} pickFolder={async () => null} />);
    await settle();
    fireEvent.contextMenu(await screen.findByRole('button', { name: /^Serif đọc dài/ }));
    await screen.findByRole('menu');
    expect(screen.queryByRole('menuitem', { name: 'Nhân bản' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Xoá Font Set…' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Xoá Smart Set…' }));
    expect(await screen.findByText(/Chỉ xoá Smart Set và điều kiện của nó; các font vẫn còn/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Xoá Smart Set' })).toBeTruthy();
  });

  it('menu + có "Smart Set mới…" mở hộp soạn (điểm vào cho 05)', async () => {
    useSmartEditor.getState().close();
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Thêm set' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Smart Set mới…' }));
    expect(useSmartEditor.getState().req).toEqual({});
  });

  it('Smart Set: icon riêng và "Sửa điều kiện…" trong menu chuột phải; Font Set thường không có', async () => {
    useSmartEditor.getState().close();
    const api = createMockApi();
    const smart = await api.createCollection('Serif đọc dài', null);
    const plain = await api.createCollection('Tạp chí', null);
    const list = api.listCollections.bind(api);
    api.listCollections = async () => (await list()).map(c => (c.id === smart.id ? { ...c, smart: true } : c));
    render(<Sidebar api={api} pickFolder={async () => null} />);
    await settle();
    const row = await screen.findByRole('button', { name: /^Serif đọc dài/ });
    expect(row.querySelector('.fa-swatch')).toBeNull();
    expect(row.closest('.fa-nav-wrap')?.hasAttribute('data-drop-col')).toBe(false); // Smart Set không nhận font thả vào
    expect(screen.getByRole('button', { name: /^Tạp chí/ }).closest('.fa-nav-wrap')?.hasAttribute('data-drop-col')).toBe(true);
    expect(screen.getByRole('button', { name: /^Tạp chí/ }).querySelector('.fa-swatch')).not.toBeNull();
    fireEvent.contextMenu(row);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sửa điều kiện…' }));
    expect(useSmartEditor.getState().req).toEqual({ id: smart.id, name: 'Serif đọc dài' });
    fireEvent.contextMenu(screen.getByRole('button', { name: /^Tạp chí/ }));
    await screen.findByRole('menu');
    expect(screen.queryByRole('menuitem', { name: 'Sửa điều kiện…' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Nhân bản' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Xoá Font Set…' })).toBeTruthy();
    void plain;
  });

  it('renames and deletes a collection from its menu', async () => {
    const api = createMockApi();
    const c = await api.createCollection('Cũ', null);
    render(<Sidebar api={api} pickFolder={async () => null} />);
    await settle();
    useUiStore.getState().setView(`col:${c.id}`);
    fireEvent.click(screen.getByRole('button', { name: 'Tuỳ chọn Cũ' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Xoá Font Set…' }));
    await settle();
    expect(screen.getByRole('button', { name: /^Cũ/ })).toBeTruthy(); // chưa xoá: đang hỏi xác nhận
    fireEvent.click(screen.getByTestId('smenu-confirm'));
    await settle();
    expect(screen.queryByRole('button', { name: /^Cũ/ })).toBeNull();
    expect(useUiStore.getState().view).toBe('all');
  });

  it('deleting a collection offers a real Undo that brings back the same list', async () => {
    useNoticeStore.setState({ notices: [] });
    const api = createMockApi();
    const c = await api.createCollection('Cũ', '#c00');
    render(<Sidebar api={api} pickFolder={async () => null} />);
    await settle();
    const remove = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Tuỳ chọn Cũ' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Xoá Font Set…' }));
      await settle();
      fireEvent.click(screen.getByTestId('smenu-confirm'));
      await settle();
    };
    await remove();
    const n = useNoticeStore.getState().notices.at(-1)!;
    expect(n.text).toBe('Đã xoá «Cũ»');
    expect(n.action?.label).toBe('Hoàn tác');
    await act(async () => { n.action!.run(); }); await settle();
    expect(screen.getByRole('button', { name: /^Cũ/ })).toBeTruthy();
    expect((await api.listCollections()).find(x => x.id === c.id)).toMatchObject({ name: 'Cũ', color: '#c00' });
    // token dùng một lần: chạy lại thì báo hết hạn, không im lặng
    await act(async () => { n.action!.run(); }); await settle();
    expect(useNoticeStore.getState().notices.at(-1)).toMatchObject({ kind: 'error', text: 'Không còn hoàn tác được nữa.' });
  });

  it('tag chips toggle the tag filter', async () => {
    const api = createMockApi();
    const t = await api.createTag('serif');
    render(<Sidebar api={api} pickFolder={async () => null} />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'serif' }));
    expect(useUiStore.getState().filters.tagIds).toEqual([t.id]);
    fireEvent.click(screen.getByRole('button', { name: 'serif' }));
    expect(useUiStore.getState().filters.tagIds).toBeUndefined();
  });

  it('adds a font folder through the picker and switches to the new source', async () => {
    const pickFolder = vi.fn(async () => '/Users/me/NewFonts');
    await mount({ pickFolder }, true);
    fireEvent.click(screen.getByRole('button', { name: /Thêm font/ }));
    await settle();
    expect(pickFolder).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /NewFonts/ })).toBeTruthy();
    expect(useUiStore.getState().view).toMatch(/^src:/);
  });

  it('D4: a folder inside an existing source opens a dialog with both paths and offers a collection instead', async () => {
    const { api } = await mount({ pickFolder: async () => '/Users/me/Fonts/src1/Khách A' }, true);
    fireEvent.click(screen.getByRole('button', { name: /Thêm font/ }));
    await settle();
    const dlg = screen.getByRole('dialog', { name: /nằm trong một nguồn đã có/ });
    expect(within(dlg).getByText('/Users/me/Fonts/src1/Khách A')).toBeTruthy();
    expect(within(dlg).getByText('/Users/me/Fonts/src1')).toBeTruthy();
    expect(dlg.textContent).toMatch(/73 font/);
    expect(dlg.textContent).toMatch(/tạo một collection/i);
    fireEvent.click(within(dlg).getByRole('button', { name: 'Tạo collection “Khách A”' }));
    await settle();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((await api.listCollections()).map(c => c.name)).toContain('Khách A');
    expect(useUiStore.getState().view).toMatch(/^col:/);
  });

  it('D4: Esc and Huỷ close the dialog without changing anything', async () => {
    const { api } = await mount({ pickFolder: async () => '/Users/me/Fonts/src1/x' });
    fireEvent.click(screen.getByRole('button', { name: /Thêm font/ }));
    await settle();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Thêm font/ }));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Huỷ' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await api.listCollections()).toEqual([]);
  });

  it('D4: a folder that contains an existing source can replace it (child removed, parent added)', async () => {
    const api = createMockApi({ library: { unsupported: true } });
    const child = await api.addSource('/Volumes/Ổ/Fonts/Khách A');
    render(<Sidebar api={api} pickFolder={async () => '/Volumes/Ổ/Fonts'} />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /Thêm font/ }));
    await settle();
    const dlg = screen.getByRole('dialog', { name: /chứa nguồn/ });
    expect(dlg.textContent).toMatch(/Khách A/);
    fireEvent.click(within(dlg).getByRole('button', { name: 'Thay nguồn cũ bằng thư mục này' }));
    await settle();
    const names = (await api.listSources()).map(s => s.path);
    expect(names).toContain('/Volumes/Ổ/Fonts');
    expect(names).not.toContain(child.path);
    expect(useUiStore.getState().view).toMatch(/^src:/);
  });

  it('D4: the exact same path is not a dialog, just a note that it is already there', async () => {
    await mount({ pickFolder: async () => '/Users/me/Fonts/src1' }, true);
    fireEvent.click(screen.getByRole('button', { name: /Thêm font/ }));
    await settle();
    expect(screen.queryByRole('dialog')).toBeNull();
    const note = useNoticeStore.getState().notices.at(-1)!;
    expect(note).toMatchObject({ kind: 'info', key: 'side' });
    expect(note.text).toMatch(/Đã có/);
    expect(note.action?.label).toMatch(/Xem nguồn/);
    expect(document.querySelector('[data-testid=sidebar]')!.textContent).not.toMatch(/Đã có/); // không còn khối thông báo trong thanh bên
    act(() => note.action!.run());
    expect(useUiStore.getState().view).toBe('src:1');
  });

  it('cancelled picker does nothing', async () => {
    const { api } = await mount();
    const spy = vi.spyOn(api, 'addSource');
    fireEvent.click(screen.getByRole('button', { name: /Thêm font/ }));
    await settle();
    expect(spy).not.toHaveBeenCalled();
  });

  it('collapses to icons only with the toggle, keeping labels as accessible names', async () => {
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn thanh bên' })); // nút nằm cuối rail
    expect(useUiStore.getState().sidebarCollapsed).toBe(true);
    expect(screen.getByTestId('sidebar').getAttribute('data-collapsed')).toBe('true');
    expect(screen.getByRole('button', { name: /Tất cả/ })).toBeTruthy();
  });

  it('theme toggle sets data-theme on the root', async () => {
    await mount();
    fireEvent.click(screen.getByRole('button', { name: /Giao diện/ }));
    expect(['light', 'dark']).toContain(document.documentElement.dataset.theme);
    document.documentElement.removeAttribute('data-theme');
  });

  it('refreshes counts when a scan finishes, and no longer shows a scan line in the footer (the task tray does)', async () => {
    const { api } = await mount();
    const spy = vi.spyOn(api, 'listSources');
    act(() => useScanStore.getState().bump());
    await settle();
    expect(spy).toHaveBeenCalled();
    act(() => useScanStore.setState({ scanning: true, written: 120 }));
    expect(screen.queryByRole('status', { name: 'Đang quét' })).toBeNull(); // khay Tác vụ nền là chỗ duy nhất báo quét
    expect(screen.queryByText(/Đang quét/)).toBeNull();
    act(() => useScanStore.setState({ scanning: false }));
  });

  it('opens the folder picker when another part of the UI asks for it', async () => {
    const pickFolder = vi.fn(async () => null);
    await mount({ pickFolder });
    expect(pickFolder).not.toHaveBeenCalled();
    act(() => useUiStore.getState().requestAddFolder());
    await settle();
    expect(pickFolder).toHaveBeenCalledTimes(1);
  });

  it('a source that needs access is marked in the list (title says so)', async () => {
    await mount();
    act(() => useScanStore.setState({ access: { 3: 'denied' } }));
    expect(await tipOf(screen.getByRole('button', { name: /^Ổ ngoài/ }))).toBe('Ổ ngoài: cần quyền truy cập');
    act(() => useScanStore.setState({ access: {} }));
  });

  describe('files still in the cloud (not downloaded)', () => {
    it('sourcesRev đổi: chỉ nạp lại danh sách nguồn, không chạy lại thẻ/tag/case', async () => {
      const api = createMockApi();
      const ls = vi.spyOn(api, 'listSources'); const tags = vi.spyOn(api, 'listTags'); const cols = vi.spyOn(api, 'listCollections');
      render(<Sidebar api={api} pickFolder={async () => null} />);
      await settle();
      const [l0, t0, c0] = [ls.mock.calls.length, tags.mock.calls.length, cols.mock.calls.length];
      act(() => useScanStore.getState().bumpSources()); await settle();
      expect(ls.mock.calls.length).toBe(l0 + 1);
      expect(tags.mock.calls.length).toBe(t0);
      expect(cols.mock.calls.length).toBe(c0);
    });
    it('khối phụ đúng MỘT dòng: đang tải + có cloud-hint cùng một container, ✕ nằm ngay sau tiến độ, bỏ ✓M', async () => {
      await mount();
      act(() => useUiStore.getState().setView('src:2'));
      act(() => useCloudDownloadStore.getState().set(2, { done: 214, total: 1983, failed: 0, cancelling: false }));
      const lines = document.querySelectorAll('.fa-cloud');
      expect(lines).toHaveLength(1);
      const line = screen.getByTestId('src-cloud-line');
      expect(line).toBe(lines[0]);
      expect(line.contains(screen.getByTestId('cloud-hint'))).toBe(true);
      expect(line.contains(screen.getByTestId('not-downloaded'))).toBe(true);
      expect(screen.queryByTestId('cloud-ready')).toBeNull();
      const box = screen.getByTestId('cloud-dl-running').parentElement!; // ✕ cùng hộp với tiến độ, đi liền sau nó
      expect(box.className).toContain('fa-cloud-runbox');
      expect(box.contains(screen.getByTestId('cloud-dl-cancel'))).toBe(true);
      act(() => useCloudDownloadStore.getState().set(2, null));
      expect(document.querySelectorAll('.fa-cloud')).toHaveLength(1); // xong/huỷ: vẫn đúng một dòng
      expect(screen.getByTestId('cloud-ready')).toBeTruthy();
    });

    const withSources = async (list: object[]) => {
      const api = createMockApi();
      const base = (await api.listSources()).find(s => s.kind !== 'library')!;
      const stats = { status: 'ok' as const, seen: 3, unchanged: 3, notDownloaded: 0, relinked: 0, analyzed: 0, failed: 0, missing: 0, purged: 0, unreadable: [] };
      api.listSources = (async () => list.map((o, i) => ({ ...base, id: 9 + i, name: `Cloud ${i}`, cloudProvider: 'icloud', cloudOnlyCount: 0, faceCount: 3, lastScan: stats, ...o }))) as never;
      render(<Sidebar api={api} pickFolder={async () => null} />);
      await settle();
    };

    it('nguồn không được chọn đang tải: có đúng một dòng; huỷ dở (cancelling) vẫn một dòng, nút ✕ bị khoá', async () => {
      await withSources([{ cloudOnlyCount: 5 }]);
      act(() => useCloudDownloadStore.getState().set(9, { done: 1, total: 5, failed: 0, cancelling: false }));
      expect(screen.getAllByTestId('src-cloud-line')).toHaveLength(1);
      act(() => useCloudDownloadStore.getState().set(9, { done: 1, total: 5, failed: 0, cancelling: true }));
      expect(screen.getAllByTestId('src-cloud-line')).toHaveLength(1);
      expect((screen.getByTestId('cloud-dl-cancel') as HTMLButtonElement).disabled).toBe(true);
      act(() => useCloudDownloadStore.getState().set(9, null));
      expect(screen.queryByTestId('src-cloud-line')).toBeNull(); // không được chọn: xong thì dòng đi (chờ owner quyết)
    });

    it('tải xong ở nguồn đang chọn: giữ dòng ✓ trong phiên này dù đã hết mục chưa tải', async () => {
      await withSources([{}]);
      act(() => useUiStore.getState().setView('src:9'));
      expect(screen.queryByTestId('src-cloud-line')).toBeNull();
      act(() => useCloudDownloadStore.getState().set(9, { done: 3, total: 3, failed: 0, cancelling: false }));
      act(() => useCloudDownloadStore.getState().set(9, null));
      expect(screen.getByTestId('src-cloud-line')).toBeTruthy();
      expect(screen.getByTestId('cloud-ready').textContent).toBe('3');
    });

    it('chỉ có gợi ý (số đếm trực tiếp 0): một dòng chứa cloud-hint, không ✓', async () => {
      await withSources([{ cloudOnlyCount: 2 }]);
      act(() => useUiStore.getState().setView('src:9'));
      act(() => useScanStore.setState({ cloud: { 9: 0 } }));
      const line = screen.getByTestId('src-cloud-line');
      expect(line.contains(screen.getByTestId('cloud-hint'))).toBe(true);
      expect(screen.queryByTestId('not-downloaded')).toBeNull();
      expect(screen.queryByTestId('cloud-ready')).toBeNull();
      act(() => useScanStore.setState({ cloud: {} }));
    });

    it('nguồn không cắm: đã tải hết thì không có dòng trống; còn mục chưa tải thì có ☁ nhưng không có nút tải', async () => {
      await withSources([{ available: false }, { available: false, cloudOnlyCount: 4 }]);
      act(() => useUiStore.getState().setView('src:9'));
      expect(screen.queryByTestId('src-cloud-line')).toBeNull();
      act(() => useUiStore.getState().setView('src:10'));
      expect(screen.getByTestId('not-downloaded')).toBeTruthy();
      expect(screen.queryByTestId('cloud-dl-start')).toBeNull();
    });

    it('CSS: dòng phụ không wrap, cao cố định, số tabular-nums', () => {
      const css = readFileSync(resolve(__dirname, '../sidebar.css'), 'utf8');
      const rule = css.match(/^\.fa-cloud-stats \{[^}]*\}/m)![0];
      expect(rule).toMatch(/flex-wrap: nowrap/);
      expect(rule).toMatch(/height: 26px/);
      expect(rule).toMatch(/tabular-nums/);
    });
    it('đã tải hết (cloudOnlyCount 0, lastScan.notDownloaded 0): không có ☁N, không có nút Tải về máy', async () => {
      const api = createMockApi();
      const base = (await api.listSources()).filter(s => s.kind !== 'library');
      const stats = { status: 'ok' as const, seen: 3, unchanged: 3, notDownloaded: 0, relinked: 0, analyzed: 0, failed: 0, missing: 0, purged: 0, unreadable: [] };
      const done = { ...base[0], id: 9, name: 'iCloud fonts', cloudProvider: 'icloud', cloudOnlyCount: 0, faceCount: 3, lastScan: stats };
      api.listSources = (async () => [done]) as never;
      render(<Sidebar api={api} pickFolder={async () => null} />);
      await settle();
      act(() => useUiStore.getState().setView('src:9'));
      expect(screen.queryByTestId('src-cloud-status')).toBeNull();
      expect(screen.queryByTestId('not-downloaded')).toBeNull();
      expect(screen.queryByTestId('cloud-dl-start')).toBeNull();
      expect(screen.queryByTestId('cloud-ready')).toBeNull(); // đã tải hết từ trước: không ✓ trùng số đếm
      expect(screen.queryByTestId('src-cloud-line')).toBeNull();
    });
    it('nguồn toàn file chưa tải (faceCount 0, cloudOnlyCount > 0) vẫn hiện, có ☁N trung tính và nút Tải về máy', async () => {
      const api = createMockApi();
      const base = (await api.listSources()).filter(s => s.kind !== 'library');
      const dataless = { ...base[0], id: 9, name: 'iCloud fonts', cloudProvider: 'icloud', cloudOnlyCount: 2, faceCount: 0, lastScan: null };
      const listed = [dataless];
      api.listSources = (async () => listed) as never;
      render(<Sidebar api={api} pickFolder={async () => null} />);
      await settle();
      expect(screen.getByTestId('src-cloud-status').getAttribute('aria-label')).toBe('2 mục chưa tải về');
      act(() => useUiStore.getState().setView('src:9'));
      expect(screen.getByTestId('not-downloaded').getAttribute('aria-label')).toBe('2 mục chưa tải về');
      expect(screen.queryByTestId('cloud-ready')).toBeNull(); // 0 font đã có trên máy: không hiện ✓0
      expect(screen.getByTestId('cloud-dl-start').getAttribute('aria-label')).toBe('Tải về máy');
    });
    it('mặc định hàng Folder chỉ có 1 icon trạng thái; ☁N/✓M/gợi ý chỉ hiện khi chọn nguồn', async () => {
      await mount();
      expect(screen.getByTestId('src-cloud-status')).toBeTruthy();
      expect(screen.queryByTestId('not-downloaded')).toBeNull();
      expect(screen.queryByTestId('cloud-ready')).toBeNull();
      expect(screen.queryByTestId('cloud-hint')).toBeNull();
      expect(screen.queryByTestId('cloud-dl-start')).toBeNull();
      act(() => useUiStore.getState().setView('src:2'));
      expect(screen.queryByTestId('src-cloud-status')).toBeNull(); // chi tiết thay icon, không hiện cả hai
      expect(screen.getByTestId('not-downloaded')).toBeTruthy();
    });

    it('a source whose last scan skipped placeholders says how many, with a tooltip on how to download them', async () => {
      await mount();
      act(() => useUiStore.getState().setView('src:2'));
      const line = screen.getByTestId('not-downloaded');
      expect(line.textContent).toBe('18'); // chỉ icon + số; câu đầy đủ ở aria-label và tooltip
      expect(line.getAttribute('aria-label')).toBe('18 mục chưa tải về');
      expect(screen.getByTestId('cloud-ready').textContent).toMatch(/^\d+$/); // ✓ + số font đã có trên máy
      const tip = await tipOf(line);
      expect(tip).toMatch(/Finder/);
      expect(tip).toMatch(/Tải về/);
      expect(within(line).queryByRole('button')).toBeNull(); // không có nút tự tải
      expect(screen.getAllByTestId('not-downloaded')).toHaveLength(1); // chỉ nguồn có file chưa tải
    });

    it('a cloud source warns with the real share and the Finder advice; a local source has no hint', async () => {
      await mount();
      act(() => useUiStore.getState().setView('src:2'));
      const hints = screen.getAllByTestId('cloud-hint');
      expect(hints).toHaveLength(1);
      const tip = await tipOf(hints[0]);
      expect(tip).toMatch(/^90% font của nguồn này chưa tải về máy/);
      expect(tip).toMatch(/Always Keep on This Device/);
    });

    it('while scanning, the footer counts them too, and drops the line when the scan ends', async () => {
      await mount();
      act(() => useScanStore.setState({ scanning: true, written: 40, cloud: { 2: 7 } }));
      expect(screen.getByTestId('scan-not-downloaded').textContent).toBe('7 mục chưa tải về');
      act(() => useScanStore.setState({ scanning: false, cloud: {} }));
      expect(screen.queryByTestId('scan-not-downloaded')).toBeNull();
    });
  });

  it('shows "Trùng lặp" with the group count, hides it at 0, and opens the duplicates view', async () => {
    const api = createMockApi();
    const spy = vi.spyOn(api, 'duplicateSummary');
    const r = render(<Sidebar api={api} pickFolder={async () => null} />);
    await settle();
    const item = screen.getByRole('button', { name: /Trùng lặp/ });
    expect(within(item).getByText(String((await spy.mock.results[0].value).total))).toBeTruthy();
    fireEvent.click(item);
    expect(useUiStore.getState().view).toBe('dups');
    expect(screen.getByRole('button', { name: /Trùng lặp/ }).getAttribute('aria-current')).toBe('true');
    r.unmount();
    useUiStore.getState().setView('all');
    spy.mockResolvedValue({ sameFile: 0, versions: 0, formats: 0, total: 0 });
    render(<Sidebar api={api} pickFolder={async () => null} />);
    await settle();
    expect(screen.queryByRole('button', { name: /Trùng lặp/ })).toBeNull();
  });

  it('keeps the item while the current view is duplicates even if the count drops to 0 (so the user can leave)', async () => {
    useUiStore.getState().setView('dups');
    const api = createMockApi();
    vi.spyOn(api, 'duplicateSummary').mockResolvedValue({ sameFile: 0, versions: 0, formats: 0, total: 0 });
    render(<Sidebar api={api} pickFolder={async () => null} />);
    await settle();
    expect(screen.getByRole('button', { name: /Trùng lặp/ })).toBeTruthy();
  });

  it('H4: shows "Đang so sánh · N" only while a compare session exists, keeps it after leaving the page, and resumes it', async () => {
    await mount();
    expect(screen.queryByRole('button', { name: /Đang so sánh/ })).toBeNull();
    const f = (n: number) => ({ hashHex: String(n), faceIndex: 0 });
    act(() => { useUiStore.getState().openCompare([f(1), f(2), f(3)]); });
    const item = screen.getByRole('button', { name: /Đang so sánh · 3/ });
    expect(item.getAttribute('aria-current')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /Yêu thích/ })); // rời Compare
    expect(useUiStore.getState().compare).toBeNull();
    const again = screen.getByRole('button', { name: /Đang so sánh · 3/ });
    expect(again.getAttribute('aria-current')).toBeNull();
    fireEvent.click(again);
    expect(useUiStore.getState().compare).toHaveLength(3);
  });

  describe('context menu (C6)', () => {
    it('right click opens the menu of the item WITHOUT changing the view; the item is marked; Esc returns focus to it', async () => {
      const api = createMockApi();
      const c = await api.createCollection('Font Set A', null);
      render(<Sidebar api={api} pickFolder={async () => null} />); await settle();
      const item = screen.getByRole('button', { name: /^Font Set A/ });
      fireEvent.contextMenu(item, { clientX: 20, clientY: 40 }); await settle();
      expect(screen.getByRole('menu', { name: 'Menu Font Set A' })).toBeTruthy();
      expect(item.getAttribute('data-context')).toBe('true');
      expect(useUiStore.getState().view).toBe('all');
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' }); await settle();
      expect(screen.queryByRole('menu')).toBeNull();
      expect(item.getAttribute('data-context')).toBeNull();
      void c;
    });
    it('keyboard: ContextMenu key opens it with the first item focused; F2 renames a collection inline', async () => {
      const api = createMockApi();
      await api.createCollection('Font Set B', null);
      render(<Sidebar api={api} pickFolder={async () => null} />); await settle();
      const item = screen.getByRole('button', { name: /^Font Set B/ });
      item.focus(); fireEvent.keyDown(item, { key: 'F10', shiftKey: true }); await settle();
      expect(document.activeElement?.textContent).toMatch(/Mở/);
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' }); await settle();
      fireEvent.keyDown(item, { key: 'F2' }); await settle();
      expect(screen.getByRole('textbox', { name: 'Đổi tên Font Set' })).toBeTruthy();
    });
    it('Gần đây: clear history asks first; Đang bật: Tắt tất cả is disabled with a reason when nothing is active; plain items (Tất cả) have no menu', async () => {
      useUiStore.setState({ recentViews: [{ face: 'ab:0', at: 1 }] });
      await mount();
      fireEvent.contextMenu(screen.getByRole('button', { name: /Gần đây/ })); await settle();
      fireEvent.click(screen.getByRole('menuitem', { name: /Xoá lịch sử/ })); await settle();
      expect(useUiStore.getState().recentViews).toHaveLength(1);
      fireEvent.click(screen.getByTestId('smenu-cancel')); await settle();
      expect(useUiStore.getState().recentViews).toHaveLength(1);
      fireEvent.contextMenu(screen.getByRole('button', { name: /Gần đây/ })); await settle();
      fireEvent.click(screen.getByRole('menuitem', { name: /Xoá lịch sử/ })); await settle();
      fireEvent.click(screen.getByTestId('smenu-confirm')); await settle();
      expect(useUiStore.getState().recentViews).toHaveLength(0);
      fireEvent.contextMenu(screen.getByRole('button', { name: /Đang bật/ })); await settle();
      expect(screen.getByRole('menuitem', { name: /Tắt tất cả/ }).getAttribute('aria-disabled')).toBe('true');
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' }); await settle();
      const prevented = !fireEvent.contextMenu(screen.getByRole('button', { name: /Tất cả/ }));
      expect(prevented).toBe(false); // không chặn: menu hệ thống vẫn như cũ
      expect(screen.queryByRole('menu')).toBeNull();
    });
    it('tag: Hiện font có thẻ này sets the tag', async () => {
      const { api } = await mount();
      const t = await api.createTag('serif');
      useUiStore.getState().bumpLibrary(false); await settle();
      fireEvent.contextMenu(await screen.findByRole('button', { name: 'serif' })); await settle();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Hiện font có thẻ này' })); await settle();
      expect(useUiStore.getState().filters.tagIds).toEqual([t.id]);
    });
    it('tag: the menu toggles the filter like clicking the chip, and the label follows', async () => {
      const { api } = await mount();
      const tg = await api.createTag('serif');
      useUiStore.getState().bumpLibrary(false); await settle();
      const chip = await screen.findByRole('button', { name: 'serif' });
      fireEvent.contextMenu(chip); await settle();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Hiện font có thẻ này' })); await settle();
      expect(useUiStore.getState().filters.tagIds).toEqual([tg.id]);
      fireEvent.contextMenu(chip); await settle();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Bỏ lọc thẻ' })); await settle();
      expect(useUiStore.getState().filters.tagIds ?? []).toEqual([]);
    });
  });

  describe('Font Set: Bật tất cả (R-activate)', () => {
    it('menu has "Bật tất cả (N)" before Tắt tất cả; it activates the collection through the activation API', async () => {
      const { api } = await mount();
      const col = await api.createCollection('Font Set B', null);
      const rows = (await api.queryFaces({ limit: 3 })).items;
      await api.addToCollection(col.id, rows.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex })));
      useUiStore.getState().bumpLibrary(false); await settle();
      const spy = vi.spyOn(api, 'activationActivateCollection');
      fireEvent.contextMenu(screen.getByRole('button', { name: /^Font Set B/ })); await settle();
      const items = screen.getAllByRole('menuitem').map(i => i.textContent ?? '');
      expect(items.findIndex(x => /Bật tất cả \(3\)/.test(x))).toBeGreaterThan(-1);
      expect(items.findIndex(x => /Bật tất cả/.test(x))).toBeLessThan(items.findIndex(x => /Tắt tất cả/.test(x)));
      fireEvent.click(screen.getByRole('menuitem', { name: /Bật tất cả/ })); await settle();
      expect(spy).toHaveBeenCalledWith(col.id);
    });
    it('a double click on Bật tất cả sends one request while the first is running', async () => {
      const { api } = await mount();
      const col = await api.createCollection('Kép', null);
      const rows = (await api.queryFaces({ limit: 2 })).items;
      await api.addToCollection(col.id, rows.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex })));
      useUiStore.getState().bumpLibrary(false); await settle();
      let release: () => void = () => {};
      const real = api.activationActivateCollection.bind(api);
      const spy = vi.spyOn(api, 'activationActivateCollection').mockImplementation(async (id, o) => { await new Promise<void>(r => { release = r; }); return real(id, o); });
      for (let n = 0; n < 2; n++) {
        fireEvent.contextMenu(screen.getByRole('button', { name: /^Kép/ })); await settle();
        fireEvent.click(screen.getByRole('menuitem', { name: /Bật tất cả/ })); await settle();
      }
      expect(spy).toHaveBeenCalledTimes(1);
      await act(async () => { release(); }); await settle();
    });
    it('an empty Font Set: the entry is disabled with a reason', async () => {
      const { api } = await mount();
      await api.createCollection('Rỗng', null); useUiStore.getState().bumpLibrary(false); await settle();
      fireEvent.contextMenu(screen.getByRole('button', { name: /^Rỗng/ })); await settle();
      expect(screen.getByRole('menuitem', { name: /Bật tất cả/ }).getAttribute('aria-disabled')).toBe('true');
    });
  });

  describe('Gỡ nguồn (R7)', () => {
    it('source menu → Gỡ nguồn… opens the preview with real numbers; confirm removes it, leaves its view, and tells how many locations went', async () => {
      const { api } = await mount();
      const target = (await api.listSources()).find(s => s.name === 'Dự án khách')!;
      useUiStore.getState().setView(`src:${target.id}` as never); await settle();
      fireEvent.contextMenu(screen.getByRole('button', { name: /^Dự án khách/ })); await settle();
      fireEvent.click(screen.getByRole('menuitem', { name: /Gỡ nguồn/ })); await settle();
      const preview = await api.removeSourcePreview(target.id);
      expect(screen.getByTestId('rmsrc-facts').querySelector('[data-fact="locations"]')?.textContent).toContain(`${preview.removedLocations} vị trí`);
      expect((await api.listSources()).some(s => s.id === target.id)).toBe(true);
      fireEvent.click(screen.getByTestId('rmsrc-confirm')); await settle();
      expect((await api.listSources()).some(s => s.id === target.id)).toBe(false);
      expect(useUiStore.getState().view).toBe('all');
      expect(screen.queryByRole('button', { name: /^Dự án khách/ })).toBeNull();
    });
    it.each(['rmsrc-cancel', 'rmsrc-confirm'])('closing the dialog via %s moves focus to the library grid so ⌘A/Esc work (not left on the sidebar)', async (btn) => {
      const grid = document.createElement('div'); grid.setAttribute('role', 'grid');
      const cell = document.createElement('div'); cell.setAttribute('role', 'gridcell'); cell.tabIndex = 0; grid.append(cell); document.body.append(grid);
      try {
        const { api } = await mount();
        const target = (await api.listSources()).find(s => s.name === 'Dự án khách')!;
        useUiStore.getState().setView(`src:${target.id}` as never); await settle();
        fireEvent.contextMenu(screen.getByRole('button', { name: /^Dự án khách/ })); await settle();
        fireEvent.click(screen.getByRole('menuitem', { name: /Gỡ nguồn/ })); await settle();
        fireEvent.click(screen.getByTestId(btn)); await settle();
        await waitFor(() => expect(document.activeElement).toBe(cell));
      } finally { grid.remove(); }
    });
    it('with no grid cell to focus, closing the dialog leaves no sidebar control focused', async () => {
      await mount();
      fireEvent.contextMenu(screen.getByRole('button', { name: /^Dự án khách/ })); await settle();
      fireEvent.click(screen.getByRole('menuitem', { name: /Gỡ nguồn/ })); await settle();
      fireEvent.click(screen.getByTestId('rmsrc-cancel')); await settle();
      await waitFor(() => expect(document.activeElement).toBe(document.body), { timeout: 2000 });
    });
    it('is disabled with a reason while a scan runs', async () => {
      await mount();
      useScanStore.setState({ scanning: true });
      fireEvent.contextMenu(screen.getByRole('button', { name: /^Dự án khách/ })); await settle();
      expect(screen.getByRole('menuitem', { name: /Gỡ nguồn/ }).getAttribute('aria-disabled')).toBe('true');
      useScanStore.setState({ scanning: false });
    });
  });

  describe('Thẻ: đổi tên và xoá (R6)', () => {
    const openMenu = async (name: string | RegExp) => { fireEvent.contextMenu(await screen.findByRole('button', { name })); await settle(); };
    const seed = async () => { const m = await mount(); const a = await m.api.createTag('serif'); await m.api.createTag('display'); useUiStore.getState().bumpLibrary(false); await settle(); return { ...m, a }; };
    it('menu lists Lọc / Đổi tên (F2) / Xoá thẻ…; Đổi tên edits inline, Enter saves, focus returns to the chip, the name changes', async () => {
      const { api, a } = await seed();
      await openMenu('serif');
      const items = screen.getAllByRole('menuitem').map(i => i.textContent ?? '');
      expect(items).toHaveLength(5);
      expect(items[0]).toMatch(/Hiện font có thẻ này/); expect(items[1]).toMatch(/Đổi tên.*F2/); expect(items[2]).toMatch(/Đổi màu…/); expect(items[3]).toMatch(/Bật tất cả font có thẻ này/); expect(items[4]).toMatch(/Xoá thẻ…/);
      fireEvent.click(screen.getByRole('menuitem', { name: /Đổi tên/ })); await settle();
      const box = screen.getByTestId('tag-rename') as HTMLInputElement;
      expect(box.value).toBe('serif');
      fireEvent.change(box, { target: { value: 'serifs' } });
      fireEvent.keyDown(box, { key: 'Enter' }); await settle();
      expect(screen.queryByTestId('tag-rename')).toBeNull();
      expect((await api.listTags()).find(t => t.id === a.id)?.name).toBe('serifs');
      expect(document.activeElement?.textContent).toBe('serifs');
    });
    it('F2 on a focused chip starts the rename; Esc cancels and keeps the name', async () => {
      await seed();
      const chip = screen.getByRole('button', { name: 'display' });
      chip.focus(); fireEvent.keyDown(chip, { key: 'F2' }); await settle();
      const box = screen.getByTestId('tag-rename');
      fireEvent.change(box, { target: { value: 'zzz' } });
      fireEvent.keyDown(box, { key: 'Escape' }); await settle();
      expect(screen.getByRole('button', { name: 'display' })).toBeTruthy();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'display' }));
    });
    it('a duplicate name is reported (no silent merge) and the box keeps what was typed; empty is reported too', async () => {
      const { api } = await seed();
      await openMenu('serif');
      fireEvent.click(screen.getByRole('menuitem', { name: /Đổi tên/ })); await settle();
      const box = screen.getByTestId('tag-rename') as HTMLInputElement;
      fireEvent.change(box, { target: { value: 'Display' } });
      fireEvent.keyDown(box, { key: 'Enter' }); await settle();
      expect(useNoticeStore.getState().notices.at(-1)!.text).toMatch(/Đã có thẻ khác tên «Display»/);
      expect((screen.getByTestId('tag-rename') as HTMLInputElement).value).toBe('Display');
      expect((await api.listTags()).map(t => t.name).sort()).toEqual(['display', 'serif']);
      fireEvent.change(screen.getByTestId('tag-rename'), { target: { value: '  ' } });
      fireEvent.keyDown(screen.getByTestId('tag-rename'), { key: 'Enter' }); await settle();
      expect(useNoticeStore.getState().notices.at(-1)!.text).toBe('Tên thẻ không được để trống.');
    });
    it('NFC: the decomposed spelling of the same name is not a rename (no API call); a real rename is sent in NFC', async () => {
      const { api } = await seed();
      await api.createTag('Phở'); useUiStore.getState().bumpLibrary(false); await settle();
      const spy = vi.spyOn(api, 'renameTag');
      await openMenu('Phở');
      fireEvent.click(screen.getByRole('menuitem', { name: /Đổi tên/ })); await settle();
      fireEvent.change(screen.getByTestId('tag-rename'), { target: { value: 'Pho\u031b\u0309' } }); // NFD của "Phở"
      fireEvent.keyDown(screen.getByTestId('tag-rename'), { key: 'Enter' }); await settle();
      expect(spy).not.toHaveBeenCalled();
      await openMenu('Phở');
      fireEvent.click(screen.getByRole('menuitem', { name: /Đổi tên/ })); await settle();
      fireEvent.change(screen.getByTestId('tag-rename'), { target: { value: 'Cafe\u0301' } }); // NFD của "Café"
      fireEvent.keyDown(screen.getByTestId('tag-rename'), { key: 'Enter' }); await settle();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][1]).toBe('Café');
    });
    it('system tags (style:/mood:/use:) have no Đổi tên / Xoá and F2 does nothing', async () => {
      const { api } = await seed();
      const sysName = (await api.systemTagCatalog())[0].tags[0].name;
      await api.createTag(sysName); useUiStore.getState().bumpLibrary(false); await settle();
      await openMenu(sysName);
      expect(screen.getAllByRole('menuitem').map(i => i.textContent)).toEqual([expect.stringMatching(/Hiện font có thẻ này/), expect.stringMatching(/Bật tất cả font có thẻ này/)]);
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' }); await settle();
      const chip = screen.getByRole('button', { name: sysName });
      chip.focus(); fireEvent.keyDown(chip, { key: 'F2' }); await settle();
      expect(screen.queryByTestId('tag-rename')).toBeNull();
    });
    it('Xoá thẻ… asks first, names how many fonts lose the tag, and cancel keeps it; confirm deletes and clears the tag filter', async () => {
      const { api, a } = await seed();
      const rows = (await api.queryFaces({ limit: 3 })).items;
      await api.tagFaces(a.id, rows.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex })));
      useUiStore.getState().bumpLibrary(false); await settle();
      useUiStore.getState().setTag(String(a.id)); await settle();
      await openMenu('serif');
      fireEvent.click(screen.getByRole('menuitem', { name: /Xoá thẻ/ })); await settle();
      expect(screen.getByText(/Thẻ bị bỏ khỏi 3 font/)).toBeTruthy();
      fireEvent.click(screen.getByTestId('smenu-cancel')); await settle();
      expect((await api.listTags()).some(t => t.id === a.id)).toBe(true);
      await openMenu('serif');
      fireEvent.click(screen.getByRole('menuitem', { name: /Xoá thẻ/ })); await settle();
      fireEvent.click(screen.getByTestId('smenu-confirm')); await settle();
      expect((await api.listTags()).some(t => t.id === a.id)).toBe(false);
      expect(screen.queryByRole('button', { name: 'serif' })).toBeNull();
      expect(useUiStore.getState().filters.tagIds).toBeUndefined();
    });
  });

  describe('review fixes', () => {
    const report = (o: Partial<import('../../../bindings').ActivationReportDto>) => ({ results: [], changed: 0, needsConfirmation: 0, failed: 0, busy: 0, busyHashes: [] as string[], ...o });
    it('Tắt tất cả reports failures and needs-confirmation instead of staying silent', async () => {
      const { api } = await mount();
      vi.spyOn(api, 'activationDeactivateAll').mockResolvedValue(report({ changed: 2, failed: 3, needsConfirmation: 1 }));
      useNoticeStore.setState({ notices: [] });
      useUiStore.setState({ active: new Map([['aa', [0]]]) });
      fireEvent.contextMenu(screen.getByRole('button', { name: /Đang bật/ })); await settle();
      fireEvent.click(screen.getByRole('menuitem', { name: /Tắt tất cả/ })); await settle();
      const text = useNoticeStore.getState().notices.map(n => n.text).join(' | ');
      expect(text).toContain('Đã tắt 2 font, 3 lỗi');
      expect(text).toContain('1 font cần bạn xác nhận');
      expect(useNoticeStore.getState().notices[0].kind).toBe('error');
    });
    it('Tắt tất cả gặp font bận: MỘT thông báo (kết quả + "N font đang bận"), Thử lại chạy lại ĐÚNG "Tắt tất cả" (không phải tắt tay), không đẩy "0 đã tắt"', async () => {
      const { api } = await mount();
      const busy = report({ changed: 2, results: [{ hashHex: 'b1', requestedFaces: [0], outcome: { kind: 'busy' } }, { hashHex: 'b2', requestedFaces: [0], outcome: { kind: 'busy' } }] as never });
      const all = vi.spyOn(api, 'activationDeactivateAll').mockResolvedValueOnce(busy).mockResolvedValueOnce(report({ changed: 2 }));
      const manual = vi.spyOn(api, 'activationDeactivate');
      useNoticeStore.setState({ notices: [] });
      useUiStore.setState({ active: new Map([['aa', [0]]]) });
      fireEvent.contextMenu(screen.getByRole('button', { name: /Đang bật/ })); await settle();
      fireEvent.click(screen.getByRole('menuitem', { name: /Tắt tất cả/ })); await settle();
      expect(useNoticeStore.getState().notices).toHaveLength(1);
      const n = useNoticeStore.getState().notices[0];
      expect(n.text).toMatch(/Đã tắt 2 font.*2 font đang bận, sẽ thử lại/); expect(n.action?.label).toBe('Thử lại');
      await act(async () => { n.action!.run(); await new Promise(r => setTimeout(r, 0)); }); await settle();
      expect(all).toHaveBeenCalledTimes(2); expect(manual).not.toHaveBeenCalled();
      const last = useNoticeStore.getState().notices.at(-1)!;
      expect(last.text).toMatch(/Đã tắt 2 font/); expect(last.text).not.toMatch(/bận/);
    });
    it('Tắt cả Font Set gặp font bận: Thử lại chạy lại activation_deactivate_collection của đúng Font Set; lần thử lại không có gì mới thì chỉ nói đã xong', async () => {
      const api = createMockApi(); const c = await api.createCollection('Font Set B', null);
      const busy = report({ results: [{ hashHex: 'b1', requestedFaces: [0], outcome: { kind: 'busy' } }] as never });
      const col = vi.spyOn(api, 'activationDeactivateCollection').mockResolvedValueOnce(busy).mockResolvedValueOnce(report({}));
      const [f] = (await api.queryFaces({ limit: 1 })).items; const key = { hashHex: f.hashHex, faceIndex: f.faceIndex };
      await api.addToCollection(c.id, [key]); await api.activationActivate([key]);
      render(<Sidebar api={api} pickFolder={async () => null} />); await settle();
      await act(async () => { await useUiStore.getState().refreshActive(api); }); await settle();
      useNoticeStore.setState({ notices: [] });
      fireEvent.contextMenu(document.querySelector(`[data-nav-id="col:${c.id}"]`)!); await settle();
      const item = screen.getByRole('menuitem', { name: /Tắt tất cả/ });
      expect(item.getAttribute('aria-disabled')).not.toBe('true');
      {
        fireEvent.click(item); await settle();
        const n = useNoticeStore.getState().notices.at(-1)!; expect(n.text).toMatch(/1 font đang bận/);
        await act(async () => { n.action!.run(); await new Promise(r => setTimeout(r, 0)); }); await settle();
        expect(col).toHaveBeenCalledTimes(2); expect(col).toHaveBeenLastCalledWith(c.id);
        expect(useNoticeStore.getState().notices.at(-1)!.text).toBe('Đã xong: không còn font nào bận.');
      }
    });
    it('collection menu counts ACTIVE fonts: disabled with a reason when none are on', async () => {
      const api = createMockApi();
      const c = await api.createCollection('Font Set C', null);
      render(<Sidebar api={api} pickFolder={async () => null} />); await settle();
      fireEvent.contextMenu(screen.getByRole('button', { name: /^Font Set C/ })); await settle(); await settle();
      const item = screen.getByRole('menuitem', { name: /Tắt tất cả/ });
      expect(item.getAttribute('aria-disabled')).toBe('true');
      void c;
    });
    it('rename: an API error keeps the box with the typed name and shows the error; empty is reported, not silent; success returns focus to the item', async () => {
      const api = createMockApi();
      await api.createCollection('Cũ', null);
      render(<Sidebar api={api} pickFolder={async () => null} />); await settle();
      const item = screen.getByRole('button', { name: /^Cũ/ });
      fireEvent.keyDown(item, { key: 'F2' }); await settle();
      let box = screen.getByRole('textbox', { name: 'Đổi tên Font Set' }) as HTMLInputElement;
      useNoticeStore.setState({ notices: [] });
      vi.spyOn(api, 'renameCollection').mockRejectedValueOnce(new Error('db locked'));
      fireEvent.change(box, { target: { value: 'Mới' } });
      box.value = 'Mới'; fireEvent.keyDown(box, { key: 'Enter' }); await settle();
      box = screen.getByRole('textbox', { name: 'Đổi tên Font Set' }) as HTMLInputElement; // vẫn còn
      expect(box.value).toBe('Mới');
      expect(useNoticeStore.getState().notices.at(-1)!.text).toContain('db locked');
      box.value = '   '; fireEvent.keyDown(box, { key: 'Enter' }); await settle();
      expect(useNoticeStore.getState().notices.map(n => n.text)).toEqual([expect.stringContaining('không được để trống')]); // cùng chỗ đứng: thông báo mới thay cũ
      box.value = 'Mới'; fireEvent.keyDown(box, { key: 'Enter' }); await settle(); await settle();
      expect(screen.queryByRole('textbox', { name: 'Đổi tên Font Set' })).toBeNull();
      expect(screen.getByRole('button', { name: /^Mới/ })).toBeTruthy();
      await act(async () => { await new Promise(r => setTimeout(r, 30)); });
      expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Mới/ }));
    });
    it('Pairing đã bị xoá ở nơi khác: báo bằng lời thường, nạp lại danh sách, không đưa chuỗi lỗi của kho ra', async () => {
      const api = createMockApi();
      const c = await api.createCase('Bỏ', null, null);
      render(<Sidebar api={api} pickFolder={async () => null} />); await settle();
      vi.spyOn(api, 'openCase').mockRejectedValueOnce(new CmdError('not_found', 'không tìm thấy: Pairing #2 đã xoá'));
      const list = vi.spyOn(api, 'listCases').mockResolvedValue([]);
      fireEvent.click(document.querySelector(`[data-nav-id="case:${c.id}"]`)!); await settle();
      expect(useNoticeStore.getState().notices.at(-1)).toMatchObject({ kind: 'info', text: 'Pairing này đã được xoá.' });
      expect(list).toHaveBeenCalled();
      expect(document.querySelector(`[data-nav-id="case:${c.id}"]`)).toBeNull();
    });
    it('a tag id that no longer exists is dropped from the filters when the tags load', async () => {
      useUiStore.setState({ filters: { tagIds: [9999] } });
      await mount(); await settle();
      expect(useUiStore.getState().filters.tagIds).toBeUndefined();
    });
  });
});

describe('Sidebar: đích thả font (G1)', () => {
  beforeEach(() => { useUiStore.setState(initial, true); useFaceDragStore.setState({ drag: null }); });
  it('mỗi Font Set là đích thả; Font Set đang xem đánh dấu "here"; rê qua khi đang kéo thì sáng lên (hợp lệ) hoặc mờ (đang xem)', async () => {
    const api = createMockApi(); const a = await api.createCollection('Menu', null); const b = await api.createCollection('Poster', null);
    useUiStore.setState({ view: `col:${b.id}` as never });
    const { container } = render(<Sidebar api={api} pickFolder={async () => null} />); await settle();
    const wrapA = container.querySelector(`[data-drop-col="${a.id}"]`) as HTMLElement; const wrapB = container.querySelector(`[data-drop-col="${b.id}"]`) as HTMLElement;
    expect(wrapA.dataset.dropName).toBe('Menu'); expect(wrapA.dataset.dropHere).toBeUndefined(); expect(wrapB.dataset.dropHere).toBe('true');
    expect(wrapA.dataset.dropOver).toBeUndefined();
    const rows = (await api.queryFaces({ limit: 2 })).items as never[];
    act(() => useFaceDragStore.setState({ drag: { rows, x: 1, y: 1, moveFrom: null, move: false, over: { kind: 'col', id: a.id, name: 'Menu', valid: true } } }));
    expect(wrapA.dataset.dropOver).toBe('ok'); expect(wrapA.dataset.dropArmed).toBe('true'); expect(wrapB.dataset.dropArmed).toBeUndefined();
    act(() => useFaceDragStore.setState({ drag: { rows, x: 1, y: 1, moveFrom: null, move: false, over: { kind: 'col', id: b.id, name: 'Poster', valid: false } } }));
    expect(wrapB.dataset.dropOver).toBe('no'); expect(wrapA.dataset.dropOver).toBeUndefined();
  });
});

describe('Sidebar: nhóm Pairing (G1)', () => {
  beforeEach(() => { useUiStore.setState(initial, true); useFaceDragStore.setState({ drag: null }); });
  it('không có Pairing thì không có nhóm; có Pairing thì liệt kê, là đích thả, bấm mở Pairing trong Pairing Desk ở Combo chính', async () => {
    const api = createMockApi();
    const none = render(<Sidebar api={api} pickFolder={async () => null} />); await settle();
    expect(none.container.querySelector('[data-drop-case]')).toBeNull(); none.unmount();
    const [r] = (await api.queryFaces({ limit: 1 })).items;
    const res = await api.openCaseFromPeek({ face: { hashHex: r.hashHex, faceIndex: r.faceIndex }, as: 'heading', candidate: null, caseId: null, settings: { vi: true, mode: 'safe' }, replace: false });
    const { container } = render(<Sidebar api={api} pickFolder={async () => null} />); await settle();
    const item = container.querySelector(`[data-drop-case="${res.case.id}"]`) as HTMLElement;
    expect(item).toBeTruthy(); expect(item.dataset.dropName).toBe(res.case.name);
    const rows = (await api.queryFaces({ limit: 2 })).items as never[];
    act(() => useFaceDragStore.setState({ drag: { rows, x: 1, y: 1, moveFrom: null, move: false, over: { kind: 'case', id: res.case.id, name: res.case.name, valid: true } } }));
    expect(item.dataset.dropOver).toBe('ok');
    act(() => useFaceDragStore.setState({ drag: null }));
    fireEvent.click(item.querySelector('button')!); await settle();
    expect(useUiStore.getState().desk?.caseId).toBe(res.case.id);
  });
  it('Pairing/Font Set tạo ngoài luồng thanh bên hiện ra khi cửa sổ lấy lại focus', async () => {
    const api = createMockApi();
    const { container } = render(<Sidebar api={api} pickFolder={async () => null} />); await settle();
    expect(container.querySelector('[data-drop-case]')).toBeNull();
    const [r] = (await api.queryFaces({ limit: 1 })).items;
    const res = await api.openCaseFromPeek({ face: { hashHex: r.hashHex, faceIndex: r.faceIndex }, as: 'heading', candidate: null, caseId: null, settings: { vi: true, mode: 'safe' }, replace: false });
    act(() => { window.dispatchEvent(new Event('focus')); }); await settle();
    expect(container.querySelector(`[data-drop-case="${res.case.id}"]`)).toBeTruthy();
  });
});

describe('Sidebar: Phân tích lại', () => {
  it.each([['thư mục theo dõi', /^Fonts \d/], ['Library', /^Library \d/]])('menu chuột phải của %s có "Phân tích lại"', async (_, name) => {
    const { api } = await mount();
    const spy = vi.spyOn(api, 'reanalyzeFaces');
    fireEvent.contextMenu(screen.getByRole('button', { name })); await settle();
    fireEvent.click(screen.getByRole('menuitem', { name: /Phân tích lại/ })); await settle();
    expect(spy.mock.calls[0]![0].length).toBeGreaterThan(1);
  });
});
