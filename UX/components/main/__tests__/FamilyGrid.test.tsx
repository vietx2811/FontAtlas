import { withPairingsRev } from '../../../store/pairingsRev';
import { within, act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import type { Api } from '../../../api';
import { useUiStore } from '../../../store/ui';
import { useFamilySelection } from '../../../store/familySelection';
import { useSelectionStore } from '../../../store/selection';
import { FaceActionsProvider } from '../../faces/FaceActions';
import { Library } from '../Library';
import { TopBar } from '../TopBar';

const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const initial = useUiStore.getState();
const cards = () => screen.getAllByTestId('family-card');
const slots = () => screen.getAllByTestId('family-slot');

async function mount(api: Api = createMockApi()) {
  render(<FaceActionsProvider api={api}><TopBar api={api} /><Library api={api} width={1300} height={800} /></FaceActionsProvider>);
  await settle();
  act(() => useUiStore.getState().setGroupByFamily(true));
  await settle();
  return api;
}

describe('Library: chế độ Theo họ', () => {
  beforeEach(() => { useUiStore.setState(initial, true); useFamilySelection.getState().clear(); useSelectionStore.getState().clear(); });

  it('bấm 1 lần = chọn thẻ và hiện Side Peek, không đi vào họ', async () => {
    await mount();
    fireEvent.click(cards()[1]);
    await settle();
    expect(useUiStore.getState().familyScope).toBeNull();
    expect(screen.getByTestId('family-grid')).toBeTruthy();
    expect(slots().map(s => !!s.dataset.selected).filter(Boolean)).toHaveLength(1);
    expect(slots()[1].dataset.selected).toBe('true');
    expect(useUiStore.getState().selectedId).toMatch(/:\d+$/);
    fireEvent.click(cards()[0]); await settle();
    expect(slots()[0].dataset.selected).toBe('true');
    expect(slots()[1].dataset.selected).toBeUndefined();
    act(() => useUiStore.getState().select(null)); await settle(); // đóng Side Peek = bỏ chọn
    expect(slots().filter(s => s.dataset.selected)).toHaveLength(0);
  });

  it('bấm nút sao trên thẻ không đổi vùng chọn', async () => {
    await mount();
    fireEvent.click(cards()[0]); await settle();
    fireEvent.click(screen.getAllByTestId('family-favorite')[1]); await settle();
    expect(slots()[0].dataset.selected).toBe('true');
    expect(slots().filter(s => s.dataset.selected)).toHaveLength(1);
  });

  it('⇧-click chọn dải, ⌘A chọn hết họ, Esc bỏ chọn', async () => {
    const api = createMockApi();
    await mount(api);
    const total = (await api.queryFamilies({ sources: ['library'] })).total;
    fireEvent.click(cards()[0]); await settle();
    fireEvent.click(cards()[2], { shiftKey: true }); await settle();
    expect(slots().filter(s => s.dataset.selected)).toHaveLength(3);
    fireEvent.keyDown(document.body, { key: 'a', metaKey: true }); await settle();
    expect(useFamilySelection.getState().cards.size).toBe(total);
    expect(useSelectionStore.getState().rows.size).toBe(0); // ⌘A trong lưới họ không chọn face ẩn phía sau
    fireEvent.keyDown(document.body, { key: 'Escape' }); await settle();
    expect(useFamilySelection.getState().cards.size).toBe(0);
    expect(useUiStore.getState().selectedId).toBeNull();
  });

  it('mũi tên chuyển vùng chọn, ⇧+mũi tên mở rộng', async () => {
    await mount();
    fireEvent.click(cards()[0]); await settle();
    fireEvent.keyDown(cards()[0], { key: 'ArrowRight' }); await settle();
    expect(slots().map(s => !!s.dataset.selected).slice(0, 3)).toEqual([false, true, false]);
    expect(document.activeElement).toBe(cards()[1]);
    fireEvent.keyDown(cards()[1], { key: 'ArrowRight', shiftKey: true }); await settle();
    expect(slots().map(s => !!s.dataset.selected).slice(0, 3)).toEqual([false, true, true]);
    fireEvent.keyDown(cards()[2], { key: 'ArrowLeft', shiftKey: true }); await settle();
    expect(slots().map(s => !!s.dataset.selected).slice(0, 3)).toEqual([false, true, false]);
  });

  it('bấm đúp hoặc Enter vào xem các kiểu của họ; bỏ phạm vi họ thì về lại thẻ', async () => {
    const api = createMockApi();
    const total = (await api.queryFamilies({ sources: ['library'] })).total;
    await mount(api);
    expect(useUiStore.getState()).toMatchObject({ layout: 'grid', sort: { group: true } });
    expect(cards().length).toBeGreaterThan(1);
    expect(cards().length).toBeLessThanOrEqual(total);
    const name = cards()[0].getAttribute('aria-label')!;
    fireEvent.keyDown(cards()[0], { key: 'Enter' }); await settle();
    expect(useUiStore.getState().familyScope?.name).toBe(name);
    fireEvent.click(document.querySelector('.fa-family-chip')!); await settle();
    fireEvent.click(cards()[0]); fireEvent.doubleClick(cards()[0]);
    await settle();
    expect(useUiStore.getState().familyScope?.name).toBe(name);
    expect(screen.queryByTestId('family-grid')).toBeNull();
    expect(screen.getAllByRole('gridcell').length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(name);
    const info = screen.getByTestId('family-info');
    expect(within(info).getByTestId('faminfo-styles').textContent).toMatch(/\d+ style/);
    expect(within(info).getByTestId('faminfo-weight')).toBeTruthy();
    expect(within(info).getByTestId('faminfo-source')).toBeTruthy();
    fireEvent.click(document.querySelector('.fa-family-chip')!); // breadcrumb "‹ Library"
    await settle();
    expect(screen.getByTestId('family-grid')).toBeTruthy();
  });

  it('⌘-click chọn nhiều họ, menu Yêu thích áp cho cả nhóm; lưới đọc lại', async () => {
    const api = createMockApi();
    const fav = vi.spyOn(api, 'setFamilyFavorite');
    await mount(api);
    fireEvent.click(cards()[0], { metaKey: true });
    fireEvent.click(cards()[1], { metaKey: true });
    expect(useUiStore.getState().familyScope).toBeNull();
    expect(slots().filter(s => s.dataset.selected)).toHaveLength(2);
    fireEvent.contextMenu(slots()[1], { clientX: 10, clientY: 10 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Yêu thích' }));
    await settle();
    expect(fav).toHaveBeenCalledTimes(2);
    expect(screen.getAllByTestId('family-favorite').filter(b => b.getAttribute('aria-pressed') === 'true')).toHaveLength(2);
  });

  it('bật họ bị trùng tên: hỏi trước, đồng ý mới gọi lại với proceed=true', async () => {
    const api = createMockApi();
    const act1 = vi.spyOn(api, 'activateFamily').mockResolvedValueOnce({ changed: 0, needsConfirmation: 2, failed: 0, busy: 0, taskId: null });
    await mount(api);
    fireEvent.click(screen.getAllByTestId('family-active')[0]);
    await settle();
    expect(screen.getByTestId('family-confirm').textContent).toContain('2 file');
    expect(act1).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('family-confirm-ok'));
    await settle();
    expect(act1.mock.calls[1][1]).toBe(true);
  });

  it('bấm đúp nút bật khi đang chờ: chỉ gọi một lần; một họ lỗi không làm mất hộp xác nhận của họ khác', async () => {
    const api = createMockApi();
    let release!: () => void;
    const gate = new Promise<void>(r => { release = r; });
    const spy = vi.spyOn(api, 'activateFamily').mockImplementation(async () => { await gate; return { changed: 0, needsConfirmation: 1, failed: 0, busy: 0, taskId: null }; });
    await mount(api);
    const btn = screen.getAllByTestId('family-active')[0];
    fireEvent.click(btn); fireEvent.click(btn);
    expect(spy).toHaveBeenCalledTimes(1);
    await act(async () => { release(); });
    await settle();
    fireEvent.click(screen.getAllByTestId('family-active')[1]); // đang chờ xác nhận: không gọi, không ghi đè
    expect(spy).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Huỷ' }));
    spy.mockReset();
    spy.mockRejectedValueOnce(new Error('hỏng')).mockResolvedValue({ changed: 0, needsConfirmation: 1, failed: 0, busy: 0, taskId: null });
    fireEvent.click(cards()[0], { metaKey: true }); fireEvent.click(cards()[1], { metaKey: true });
    fireEvent.contextMenu(slots()[0]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Bật tất cả' }));
    await settle();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('family-confirm')).toBeTruthy();
  });

  it('mục thanh bên và bộ lọc đi theo vào truy vấn họ; "All" không gửi measured', async () => {
    const api = createMockApi();
    const q = vi.spyOn(api, 'queryFamilies');
    await mount(api);
    expect(q.mock.calls.at(-1)![0].measured).toBeNull();
    const last = () => q.mock.calls.at(-1)![0];
    act(() => useUiStore.getState().setView('src:1')); await settle();
    expect(last().measured?.sourceIds).toEqual([1]);
    act(() => useUiStore.getState().setView('col:2')); await settle();
    expect(last().measured?.collectionId).toBe(2);
    act(() => useUiStore.getState().setView('recent')); await settle();
    expect(last().measured?.faceKeys).toEqual([]);
    act(() => useUiStore.getState().setView('active')); await settle();
    expect(last().measured?.faceKeys).toBeTruthy();
    act(() => useUiStore.getState().setView('star')); await settle();
    expect(last().favoritesOnly).toBe(true);
    act(() => { useUiStore.getState().setView('all'); useUiStore.getState().setTag('3'); }); await settle();
    expect(last().tagIds).toEqual([]);
    expect(last().measured?.tagIds).toEqual([3]);
  });

  it('đổi chế độ face↔họ bỏ vùng chọn ở cả hai chiều', async () => {
    await mount();
    const pickOne = () => act(() => { useUiStore.setState({ selectedId: 'x:0' }); });
    pickOne();
    act(() => useUiStore.getState().setGroupByFamily(false)); await settle();
    expect(useUiStore.getState().selectedId).toBeNull();
    pickOne();
    act(() => useUiStore.getState().setGroupByFamily(true)); await settle();
    expect(useUiStore.getState().selectedId).toBeNull();
  });
  it('dữ liệu nạp lại: họ không còn thì rời vùng chọn', async () => {
    const api = createMockApi();
    await mount(api);
    fireEvent.click(cards()[0], { metaKey: true }); fireEvent.click(cards()[1], { metaKey: true });
    const gone = cards()[0].getAttribute('aria-label');
    const real = api.getFamilyCard.bind(api);
    vi.spyOn(api, 'getFamilyCard').mockImplementation(k => (k.family === gone ? Promise.reject(new Error('not_found')) : real(k)));
    act(() => useUiStore.getState().bumpContent()); await settle();
    expect(slots().filter(x => x.dataset.selected)).toHaveLength(1);
  });

  it('view Thẻ gửi thẻ qua measured (một face mang thẻ là đủ), không đòi cả họ', async () => {
    const api = createMockApi();
    const query = vi.spyOn(api, 'queryFamilies');
    await mount(api);
    act(() => useUiStore.getState().setTag('1')); await settle();
    const sent = query.mock.calls.at(-1)![0];
    expect(sent.tagIds).toEqual([]);
    expect(sent.measured?.tagIds).toEqual([1]);
  });
  it('view nguồn: chỉ lọc thành viên, không kèm bộ lọc đo (họ chưa đo vẫn hiện ở backend)', async () => {
    const api = createMockApi();
    const query = vi.spyOn(api, 'queryFamilies');
    await mount(api);
    expect(query.mock.calls.at(-1)![0].measured).toBeNull();
    act(() => useUiStore.setState({ filters: { sourceIds: [1] } })); await settle();
    const sent = query.mock.calls.at(-1)![0];
    expect(sent.measured?.sourceIds).toEqual([1]);
    expect(sent.measured?.rawAxisRanges).toEqual([]);
    expect(sent.measured?.vi).toBeNull();
  });
});

describe('Gộp theo family là tuỳ chọn của Lưới', () => {
  beforeEach(() => useUiStore.setState(initial, true));

  it('top bar chỉ còn Lưới | Danh sách; Danh sách giữ tiêu đề nhóm, không phải thẻ family', async () => {
    await mount();
    expect(screen.queryByRole('button', { name: 'Theo họ' })).toBeNull();
    expect(screen.getByTestId('family-grid')).toBeTruthy();
    act(() => useUiStore.getState().setLayout('list')); await settle();
    expect(screen.queryByTestId('family-grid')).toBeNull();
    expect(screen.getAllByTestId('group-head').length).toBeGreaterThan(0);
  });

  it("pref cũ layout 'family' → Lưới + gộp, và được ghi lại", async () => {
    const api = createMockApi();
    const base = await api.getUiState();
    vi.spyOn(api, 'getUiState').mockResolvedValue({ ...base, layout: 'family' });
    const saveUi = vi.spyOn(api, 'setUiState');
    const saveSetting = vi.spyOn(api, 'setSetting');
    await act(async () => { await useUiStore.getState().hydrate(api); });
    expect(useUiStore.getState()).toMatchObject({ layout: 'grid', sort: { group: true } });
    await act(async () => { await new Promise(r => setTimeout(r, 600)); });
    expect(saveUi.mock.calls.at(-1)?.[0]).toMatchObject({ layout: 'grid' });
    expect(saveSetting.mock.calls.some(c => String(c[1]).includes('group'))).toBe(true);
  });
});

describe('A6: menu họ dùng chung bảng với menu font', () => {
  beforeEach(() => { useUiStore.setState(initial, true); useFamilySelection.getState().clear(); useSelectionStore.getState().clear(); });

  it('Pairing tạo bằng Api THÔ (ngoài wrapper) vẫn có trong submenu ngay lần mở sau', async () => {
    const api = await mount();
    await api.createCase('QA Pairing Thô');
    fireEvent.contextMenu(slots()[1], { clientX: 10, clientY: 10 });
    await settle();
    const pairing = screen.getAllByRole('menuitem').find(i => (i.textContent ?? '').startsWith('Thêm vào Pairing'));
    fireEvent.click(pairing!);
    await settle();
    expect(screen.getAllByRole('menuitem').some(i => (i.textContent ?? '').includes('QA Pairing Thô'))).toBe(true);
  });

  it('Pairing tạo sau khi lưới đã mount (Studio/thanh bên) có ngay trong menu họ, không cần đổi vùng chọn hay thư viện', async () => {
    const api = await mount(withPairingsRev(createMockApi()));
    await api.createCase('QA Pairing Regular'); // như tạo ở Studio: không bump libraryRev, không đổi vùng chọn
    await settle();
    fireEvent.contextMenu(slots()[1], { clientX: 10, clientY: 10 });
    await settle();
    const pairing = screen.getAllByRole('menuitem').find(i => (i.textContent ?? '').startsWith('Thêm vào Pairing'));
    expect(pairing).toBeTruthy();
    fireEvent.click(pairing!);
    await settle();
    expect(screen.getAllByRole('menuitem').some(i => (i.textContent ?? '').includes('QA Pairing Regular'))).toBe(true);
  });

  it('one family: same shared items, same order, same icons/labels as the font menu; Giống/Ghép say they use the representative style', async () => {
    const { MENU_ORDER, MENU_SPEC } = await import('../../faces/menuSpec');
    const api0 = createMockApi(); await api0.createCase('Menu quán');
    await mount(api0);
    fireEvent.contextMenu(slots()[0], { clientX: 10, clientY: 10 });
    const items = screen.getAllByRole('menuitem');
    const names = items.map(i => i.textContent ?? '');
    // Thứ tự các mục chung = thứ tự bảng chung.
    const shown = (['open', 'family', 'similar', 'pair', 'fav', 'project', 'pairing', 'tag', 'activate', 'reanalyze', 'reveal', 'copy'] as const).map(id => names.findIndex(n => n.startsWith(MENU_SPEC[id].label(false, id === 'activate'))));
    expect(shown.every(i => i >= 0)).toBe(true);
    expect([...shown].sort((a, b) => a - b)).toEqual(shown);
    expect(MENU_ORDER.indexOf('open')).toBeLessThan(MENU_ORDER.indexOf('reveal'));
    // Giống / Ghép từ họ nêu rõ kiểu đại diện.
    expect(names.find(n => n.startsWith('Tìm tương tự'))).toMatch(/kiểu /);
    expect(names.find(n => n.startsWith('Ghép cặp'))).toMatch(/kiểu /);
  });

  it('Giống opens the representative face on the Similar tab', async () => {
    await mount();
    fireEvent.contextMenu(slots()[0], { clientX: 10, clientY: 10 });
    fireEvent.click(screen.getByRole('menuitem', { name: /Tìm tương tự/ }));
    await settle();
    expect(useUiStore.getState().panelTab).toBe('sim');
    expect(useUiStore.getState().selectedId).toMatch(/:\d+$/);
  });

  it('Sao chép tên: one family copies just its name (several families: one name per line, built by copyFamilyNames)', async () => {
    const written: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x: string) => { written.push(x); } } });
    await mount();
    fireEvent.contextMenu(slots()[0], { clientX: 10, clientY: 10 });
    fireEvent.click(screen.getByRole('menuitem', { name: /Sao chép tên/ }));
    await settle();
    expect(written[0]).not.toContain('\n');
    expect(written[0].length).toBeGreaterThan(0);
  });
});
