import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useNoticeStore } from '../../../store/notices';
import { useUiStore } from '../../../store/ui';
import { Sidebar } from '../Sidebar';

const initial = useUiStore.getState();
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
async function mount() {
  const api = createMockApi();
  render(<Sidebar api={api} pickFolder={async () => null} />);
  await settle();
  return api;
}
const item = (name: RegExp) => screen.getByRole('menuitem', { name });

beforeEach(() => { useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); localStorage.clear(); });

describe('sidebar menu actions', () => {
  it('Font Set · Nhân bản creates "(bản sao)" with the same fonts', async () => {
    const api = await mount();
    const col = await api.createCollection('Gốc', '#3E63DD');
    const rows = (await api.queryFaces({ limit: 3 })).items;
    await api.addToCollection(col.id, rows.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex })));
    useUiStore.getState().bumpLibrary(false); await settle();
    fireEvent.contextMenu(screen.getByRole('button', { name: /^Gốc/ })); await settle();
    fireEvent.click(item(/^Nhân bản/)); await settle();
    const copy = (await api.listCollections()).find(c => c.name === 'Gốc (bản sao)');
    expect(copy).toBeTruthy();
    expect(copy!.color).toBe('#3E63DD');
    expect((await api.queryFaces({ collectionId: copy!.id, limit: 100 })).items).toHaveLength(3);
    expect(useNoticeStore.getState().notices.at(-1)?.text).toBe('Đã tạo «Gốc (bản sao)»');
  });

  it('Pairing · Nhân bản creates "(bản sao)" with the same fonts and Combos, via duplicate_case(id, name)', async () => {
    const api = await mount();
    const c = await api.createCase('Gốc', null, null);
    const rows = (await api.queryFaces({ limit: 2 })).items;
    await api.addToCase(c.id, rows.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex })));
    useUiStore.getState().bumpLibrary(false); await settle();
    const dup = vi.spyOn(api, 'duplicateCase');
    fireEvent.contextMenu(document.querySelector(`[data-nav-id="case:${c.id}"]`)!); await settle();
    fireEvent.click(item(/^Nhân bản/)); await settle();
    expect(dup).toHaveBeenCalledWith(c.id, 'Gốc (bản sao)');
    const copy = (await api.listCases()).find(x => x.name === 'Gốc (bản sao)');
    expect(copy?.faceCount).toBe(2);
    expect(copy!.id).not.toBe(c.id);
    expect(useNoticeStore.getState().notices.at(-1)?.text).toBe('Đã tạo «Gốc (bản sao)»');
  });

  it('Font Set · Xuất… picks a folder, copies the set\'s fonts (export_faces_to_folder) and toasts the result with Show in Finder', async () => {
    const api = createMockApi();
    const picked = vi.fn(async () => '/Users/me/Out');
    render(<Sidebar api={api} pickFolder={picked} />); await settle();
    const col = await api.createCollection('Bộ xuất', '#3E63DD');
    const rows = (await api.queryFaces({ limit: 3 })).items;
    await api.addToCollection(col.id, rows.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex })));
    useUiStore.getState().bumpLibrary(false); await settle();
    const exp = vi.spyOn(api, 'exportFacesToFolder'), reveal = vi.spyOn(api, 'revealLocation');
    fireEvent.contextMenu(screen.getByRole('button', { name: /^Bộ xuất/ })); await settle();
    fireEvent.click(item(/^Xuất…/)); await settle();
    expect(picked).toHaveBeenCalled();
    expect(exp).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ hashHex: rows[0].hashHex })]), '/Users/me/Out', { zip: false, zipName: null });
    expect(exp.mock.calls[0][0]).toHaveLength(3);
    const toast = useNoticeStore.getState().notices.at(-1)!;
    expect(toast.text).toBe('Đã chép 3 file font');
    expect(toast.action?.label).toBe('Hiện trong Finder');
    await act(async () => { toast.action!.run(); }); await settle();
    expect(reveal).toHaveBeenCalledWith('/Users/me/Out');
  });

  it('Font Set · Xuất thành file zip… sends zip:true and toasts the zip result', async () => {
    const api = createMockApi();
    render(<Sidebar api={api} pickFolder={async () => '/Users/me/Out'} />); await settle();
    const col = await api.createCollection('Bộ zip', '#3E63DD');
    const rows = (await api.queryFaces({ limit: 2 })).items;
    await api.addToCollection(col.id, rows.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex })));
    useUiStore.getState().bumpLibrary(false); await settle();
    const exp = vi.spyOn(api, 'exportFacesToFolder');
    fireEvent.contextMenu(screen.getByRole('button', { name: /^Bộ zip/ })); await settle();
    fireEvent.click(item(/^Xuất thành file zip…/)); await settle();
    expect(exp).toHaveBeenCalledWith(expect.any(Array), '/Users/me/Out', { zip: true, zipName: 'Bộ zip' });
    expect(useNoticeStore.getState().notices.at(-1)!.text).toBe('Đã gói 2 file font vào một file zip');
  });

  it('Font Set · Xuất… does nothing when the folder dialog is cancelled; a protected folder shows the error', async () => {
    const api = createMockApi();
    let dest: string | null = null;
    render(<Sidebar api={api} pickFolder={async () => dest} />); await settle();
    const col = await api.createCollection('Bộ hai', '#3E63DD');
    const rows = (await api.queryFaces({ limit: 1 })).items;
    await api.addToCollection(col.id, rows.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex })));
    useUiStore.getState().bumpLibrary(false); await settle();
    const exp = vi.spyOn(api, 'exportFacesToFolder');
    const run = async () => { fireEvent.contextMenu(screen.getByRole('button', { name: /^Bộ hai/ })); await settle(); fireEvent.click(item(/^Xuất…/)); await settle(); };
    await run();
    expect(exp).not.toHaveBeenCalled();
    dest = '/Library/Fonts';
    await run();
    const toast = useNoticeStore.getState().notices.at(-1)!;
    expect(toast.kind).toBe('error');
    expect(toast.text).toMatch(/^Không xuất được:/);
  });

  it('Pairing · Xoá Pairing… asks first, deletes, then Hoàn tác (10 s toast) restores it', async () => {
    const api = await mount();
    const c = await api.createCase('Bỏ đi', null, null);
    useUiStore.getState().bumpLibrary(false); await settle();
    const del = vi.spyOn(api, 'deleteCase'), restore = vi.spyOn(api, 'restoreCase');
    fireEvent.contextMenu(document.querySelector(`[data-nav-id="case:${c.id}"]`)!); await settle();
    fireEvent.click(item(/Xoá Pairing…/)); await settle();
    expect(del).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('smenu-confirm')); await settle();
    expect(del).toHaveBeenCalledWith(c.id);
    const toast = useNoticeStore.getState().notices.at(-1)!;
    expect(toast.text).toBe('Đã xoá Pairing «Bỏ đi»');
    expect(toast.ttlMs).toBe(10000);
    expect(toast.action?.label).toBe('Hoàn tác');
    await act(async () => { toast.action!.run(); }); await settle();
    expect(restore).toHaveBeenCalledWith(c.id);
  });

  it('Pairing · Bật các font goes through the Pairing activation', async () => {
    const api = await mount();
    const c = await api.createCase('Bật', null, null);
    const row = (await api.queryFaces({ limit: 1 })).items[0];
    await api.addToCase(c.id, [{ hashHex: row.hashHex, faceIndex: row.faceIndex }]);
    useUiStore.getState().bumpLibrary(false); await settle();
    const spy = vi.spyOn(api, 'activationActivateCase');
    fireEvent.contextMenu(document.querySelector(`[data-nav-id="case:${c.id}"]`)!); await settle();
    fireEvent.click(item(/Bật các font/)); await settle();
    expect(spy).toHaveBeenCalledWith(c.id);
  });

  it('Watched folder · Bật tất cả activates only that source\'s fonts', async () => {
    const api = await mount();
    const spy = vi.spyOn(api, 'activationActivate');
    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dự án khách/ })); await settle();
    fireEvent.click(item(/^Bật tất cả/)); await settle();
    const faces = spy.mock.calls[0][0];
    const inSource = (await api.queryFaces({ sourceIds: [2], limit: 20000 })).items.map(r => r.hashHex);
    expect(faces.length).toBeGreaterThan(0);
    expect(faces.every(f => inSource.includes(f.hashHex))).toBe(true);
  });

  it('Tag · Đổi màu… saves the colour (kept across reloads) and paints the chip; Không màu clears it', async () => {
    const api = await mount();
    const tg = await api.createTag('serif');
    useUiStore.getState().bumpLibrary(false); await settle();
    fireEvent.contextMenu(await screen.findByRole('button', { name: 'serif' })); await settle();
    fireEvent.click(item(/Đổi màu…/)); await settle();
    fireEvent.click(screen.getAllByTestId('tag-colour')[3]); await settle();
    expect(JSON.parse((await api.getSetting('ui.tag_colors'))!)).toEqual({ [String(tg.id)]: '#30A46C' });
    const chip = screen.getByRole('button', { name: 'serif' });
    expect(chip.getAttribute('data-coloured')).toBe('true');
    fireEvent.contextMenu(chip); await settle();
    fireEvent.click(item(/Đổi màu…/)); await settle();
    fireEvent.click(screen.getByTestId('tag-colour-none')); await settle();
    expect(JSON.parse((await api.getSetting('ui.tag_colors'))!)).toEqual({});
    expect(screen.getByRole('button', { name: 'serif' }).getAttribute('data-coloured')).toBeNull();
  });

  it('Tag · Bật tất cả font có thẻ này activates the tagged fonts', async () => {
    const api = await mount();
    const tg = await api.createTag('serif');
    const rows = (await api.queryFaces({ limit: 2 })).items;
    await api.tagFaces(tg.id, rows.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex })));
    useUiStore.getState().bumpLibrary(false); await settle();
    const spy = vi.spyOn(api, 'activationActivate');
    fireEvent.contextMenu(await screen.findByRole('button', { name: 'serif' })); await settle();
    fireEvent.click(item(/Bật tất cả font có thẻ này/)); await settle();
    expect(spy).toHaveBeenCalled();
  });

  it('Yêu thích has a menu: Mở · Bật tất cả · Tắt tất cả', async () => {
    await mount();
    fireEvent.contextMenu(screen.getByRole('button', { name: /^Yêu thích/ })); await settle();
    expect(screen.getAllByRole('menuitem').map(i => i.textContent)).toEqual([expect.stringMatching(/^Mở/), expect.stringMatching(/^Bật tất cả/), expect.stringMatching(/^Tắt tất cả/)]);
  });
});
