import { within, act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import type { Api } from '../../../api';
import { useUiStore } from '../../../store/ui';
import { useFamilySelection } from '../../../store/familySelection';
import { useSelectionStore } from '../../../store/selection';
import { DetailPanel } from '../../detail/DetailPanel';
import { FaceActionsProvider } from '../../faces/FaceActions';
import { Library } from '../Library';
import { TopBar } from '../TopBar';

const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const initial = useUiStore.getState();
const cards = () => screen.getAllByTestId('family-card');
const peek = () => screen.getByTestId('selection-peek');

async function mount(api: Api = createMockApi(), group = true) {
  render(<FaceActionsProvider api={api}><TopBar api={api} /><Library api={api} width={1300} height={800} /><DetailPanel api={api} /></FaceActionsProvider>);
  await settle();
  act(() => useUiStore.getState().setGroupByFamily(group));
  await settle();
  return api;
}

describe('Side Peek theo vùng chọn', () => {
  beforeEach(() => { useUiStore.setState(initial, true); useFamilySelection.getState().clear(); useSelectionStore.getState().clear(); });

  it('chọn một family: có nút "Xem family" đưa vào các kiểu', async () => {
    await mount();
    const i = cards().findIndex(c => !!c.dataset.stack);
    const name = cards()[i].getAttribute('aria-label')!;
    fireEvent.click(cards()[i]); await settle();
    expect(screen.queryByTestId('selection-peek')).toBeNull();
    fireEvent.click(screen.getByTestId('peek-view-family')); await settle();
    expect(useUiStore.getState().familyScope?.name).toBe(name);
  });

  it('chọn nhiều family: peek tóm tắt + thanh chọn; hành động áp cả nhóm', async () => {
    const api = createMockApi();
    const fav = vi.spyOn(api, 'setFamilyFavorite');
    await mount(api);
    fireEvent.click(cards()[0]); fireEvent.click(cards()[1], { metaKey: true }); await settle();
    expect(within(peek()).getByTestId('peek-count').textContent).toBe('2 family');
    expect(screen.getByTestId('family-selbar').textContent).toContain('2 family');
    for (const name of ['Yêu thích', 'Thêm vào Font Set', 'So sánh', 'Gắn thẻ']) expect(within(peek()).getByRole('button', { name: new RegExp(name.replace(/[.…]/g, '.')) })).toBeTruthy();
    fireEvent.click(within(peek()).getByRole('button', { name: /^Yêu thích/ })); await settle();
    expect(fav).toHaveBeenCalledTimes(2);
    expect(within(peek()).getByRole('button', { name: /^Bỏ yêu thích/ })).toBeTruthy();
    fireEvent.click(within(peek()).getByRole('button', { name: /Thêm vào Font Set/ })); await settle();
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' }); await settle();
    fireEvent.click(within(peek()).getByRole('button', { name: /Bỏ chọn/ })); await settle();
    expect(screen.queryByTestId('selection-peek')).toBeNull();
    expect(screen.queryByTestId('family-selbar')).toBeNull();
  });

  it('menu family "Phân tích lại" gửi mọi file của các family đang chọn', async () => {
    const api = createMockApi();
    const spy = vi.spyOn(api, 'reanalyzeFaces');
    await mount(api);
    fireEvent.click(cards()[0]); fireEvent.click(cards()[1], { metaKey: true }); await settle();
    const want = [...useFamilySelection.getState().cards.values()].flatMap(c => c.styles.flatMap(s => (s.face ? [s.face.hashHex] : [])));
    expect(want.length).toBeGreaterThan(1);
    fireEvent.contextMenu(cards()[1]); await settle();
    fireEvent.click(screen.getByRole('menuitem', { name: /Phân tích lại/ })); await settle();
    const sent = spy.mock.calls[0]![0];
    expect(new Set(sent.map(f => f.hashHex))).toEqual(new Set(want));
  });

  it('chọn nhiều family: số "kiểu", nút "Bật tất cả"; Gắn tag bị xám thì rê vào có lý do', async () => {
    const api = createMockApi();
    api.listTags = async () => [];
    await mount(api);
    fireEvent.click(cards()[0]); fireEvent.click(cards()[1], { metaKey: true }); await settle();
    expect(within(peek()).getByTestId('peek-facts').textContent).toMatch(/^\d+ kiểu/);
    expect(within(peek()).getByTestId('group-activate').textContent).toMatch(/^(Bật|Tắt) tất cả/);
    const tag = within(peek()).getByTestId('group-tag');
    expect(tag.getAttribute('aria-disabled')).toBe('true');
    fireEvent.pointerEnter(tag); await act(async () => { await new Promise(r => setTimeout(r, 700)); });
    expect(screen.getByRole('tooltip').textContent).toContain('Chưa có tag nào');
  });

  it('chọn nhiều face: peek tóm tắt số face và family', async () => {
    await mount(createMockApi(), false);
    const cells = screen.getAllByRole('gridcell');
    fireEvent.click(cells[0]); fireEvent.click(cells[1], { metaKey: true }); await settle();
    expect(within(peek()).getByTestId('peek-count').textContent).toBe('2 kiểu');
  });
});

describe('Lưới face: mũi tên di chuyển vùng chọn', () => {
  beforeEach(() => { useUiStore.setState(initial, true); useFamilySelection.getState().clear(); useSelectionStore.getState().clear(); });

  it('→ chuyển chọn, ⇧→ mở rộng, danh sách dùng ↓', async () => {
    await mount(createMockApi(), false);
    const cell = (i: number) => document.querySelector<HTMLElement>(`[role="gridcell"][data-index="${i}"]`)!;
    const picked = () => [0, 1, 2].map(i => cell(i).getAttribute('aria-selected') === 'true');
    fireEvent.click(cell(0)); await settle();
    fireEvent.keyDown(cell(0), { key: 'ArrowRight' }); await settle();
    expect(picked()).toEqual([false, true, false]);
    expect(document.activeElement).toBe(cell(1));
    fireEvent.keyDown(cell(1), { key: 'ArrowRight', shiftKey: true }); await settle();
    expect(picked()).toEqual([false, true, true]);
    act(() => useUiStore.getState().setLayout('list')); await settle();
    fireEvent.click(cell(0)); await settle();
    fireEvent.keyDown(cell(0), { key: 'ArrowDown' }); await settle();
    expect(picked()).toEqual([false, true, false]);
  });

  it('Side Peek: Pairing tạo bằng Api thô hiện ở submenu sau cú bấm nút Pairing; bấm chọn thẻ thường không đọc lại danh sách', async () => {
    const api = createMockApi();
    await api.createCase('QA Pairing Đầu'); // có sẵn một Pairing thì mục "Thêm vào Pairing" mới hiện
    await mount(api);
    const spy = vi.spyOn(api, 'listCases');
    fireEvent.click(cards()[0]); fireEvent.click(cards()[1], { metaKey: true }); await settle();
    const before = spy.mock.calls.length;
    fireEvent.pointerDown(cards()[2]); await settle();
    expect(spy.mock.calls.length).toBe(before);
    await api.createCase('QA Pairing Thô');
    const btn = within(peek()).getByTestId('group-pairing');
    fireEvent.pointerDown(btn); await settle();
    fireEvent.click(btn); await settle();
    expect(screen.getAllByRole('menuitem').some(i => (i.textContent ?? '').includes('QA Pairing Thô'))).toBe(true);
  });

  it('chọn 2 family → Side Peek: "Thêm vào Font Set" mở danh sách Font Set + Pairing; "Thêm vào Pairing" mở danh sách Pairing', async () => {
    const api = createMockApi();
    await api.createCollection('Menu quán', null);
    await api.createCase('Poster');
    await mount(api);
    fireEvent.click(cards()[0]); fireEvent.click(cards()[1], { metaKey: true }); await settle();
    fireEvent.click(within(peek()).getByTestId('group-project')); await settle();
    const names = () => screen.getAllByRole('menuitem').map(i => i.textContent ?? '');
    expect(names().join('|')).toMatch(/Menu quán/);
    expect(names().join('|')).toMatch(/Poster/);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' }); await settle();
    fireEvent.click(within(peek()).getByTestId('group-pairing')); await settle();
    expect(screen.getByRole('menu')).toBeTruthy();
    expect(names().join('|')).toMatch(/Poster/);
  });

  it('"Thêm vào Font Set" mở menu NGAY khi bấm, kể cả khi queryFaces treo; việc ghi chờ danh sách font', async () => {
    const api = createMockApi();
    const col = await api.createCollection('Menu quán', null);
    const add = vi.spyOn(api, 'addToCollection');
    const real = api.queryFaces.bind(api);
    let release: () => void = () => {};
    const gate = new Promise<void>(r => { release = r; });
    vi.spyOn(api, 'queryFaces').mockImplementation(async q => { if (q?.faceKeys) await gate; return real(q); });
    await mount(api);
    fireEvent.click(cards()[0]); fireEvent.click(cards()[1], { metaKey: true }); await settle();
    fireEvent.click(within(peek()).getByTestId('group-project')); // KHÔNG settle: menu phải có đồng bộ
    expect(screen.getByRole('menu')).toBeTruthy();
    await settle();
    expect(screen.getByRole('menuitem', { name: /Menu quán/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: /Menu quán/ })); await settle();
    expect(add).not.toHaveBeenCalled(); // danh sách font chưa về: chưa ghi
    release(); await settle();
    expect(add).toHaveBeenCalledTimes(1);
    expect(add.mock.calls[0]![0]).toBe(col.id);
    expect(add.mock.calls[0]![1].length).toBeGreaterThan(1);
  });
});
