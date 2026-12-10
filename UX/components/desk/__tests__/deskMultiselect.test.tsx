import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useNoticeStore } from '../../../store/notices';
import { useUiStore } from '../../../store/ui';
import { FaceActionsProvider } from '../../faces/FaceActions';
import { PairingDesk } from '../PairingDesk';

const initial = useUiStore.getState();
const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
async function mount() {
  const api = createMockApi();
  const f = (await api.queryFaces({ limit: 200 })).items;
  const r = f.find(x => x.family === 'Playfair Display')!;
  const res = await api.openCaseFromPeek({ face: { hashHex: r.hashHex, faceIndex: 0 }, as: 'heading', candidate: null, caseId: null, settings: { vi: true, mode: 'safe' }, replace: false });
  await api.setComboSlot(res.comboId, 'body', { hashHex: f.find(x => x.family !== 'Playfair Display')!.hashHex, faceIndex: 0 }).catch(() => undefined);
  render(<FaceActionsProvider api={api}><PairingDesk api={api} desk={{ caseId: res.case.id, comboId: res.comboId, role: 'body' }} /></FaceActionsProvider>); await settle();
  return { api, res };
}
const ticked = () => screen.getAllByTestId('desk-cand').filter(c => c.hasAttribute('data-ticked'));

describe('Pairing Studio: nhiều lựa chọn + menu ngữ cảnh', () => {
  beforeEach(() => { useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('khay: ⌘-click bật tắt, ⇧-click dải; click thường vẫn ĐẶT font (không chọn)', async () => {
    const { api } = await mount();
    const cards = screen.getAllByTestId('desk-cand');
    expect(cards.length).toBeGreaterThan(3);
    fireEvent.click(cards[1], { metaKey: true }); fireEvent.click(cards[3], { metaKey: true });
    expect(ticked()).toHaveLength(2);
    fireEvent.click(cards[3], { metaKey: true });
    expect(ticked()).toHaveLength(1);
    fireEvent.click(cards[1], { metaKey: true }); // bỏ tick, đặt lại mốc
    fireEvent.click(cards[1], { metaKey: true }); fireEvent.click(cards[3], { shiftKey: true });
    expect(ticked()).toHaveLength(3);
    const set = vi.spyOn(api, 'setComboSlot');
    fireEvent.click(cards[0]); await settle();
    expect(set).toHaveBeenCalled(); // click thường = đặt
  });

  it('⌘A tick cả khay, Esc bỏ tick rồi mới thoát', async () => {
    await mount();
    const list = screen.getAllByTestId('desk-cand');
    fireEvent.keyDown(list[0], { key: 'a', metaKey: true });
    expect(ticked()).toHaveLength(list.length);
    fireEvent.keyDown(screen.getAllByTestId('desk-cand')[0], { key: 'Escape' });
    if (ticked().length) fireEvent.keyDown(screen.getAllByTestId('desk-cand')[0], { key: 'Escape' }); // lần đầu có thể chỉ đóng tooltip đang mở
    await settle();
    expect(ticked()).toHaveLength(0);
  });

  it('chuột phải thẻ chưa tick = chọn riêng nó + menu chung kèm "Đặt vào vai"; thẻ đã tick = cả vùng tick', async () => {
    await mount();
    const cards = screen.getAllByTestId('desk-cand');
    fireEvent.click(cards[1], { metaKey: true }); fireEvent.click(cards[2], { metaKey: true });
    fireEvent.contextMenu(cards[0]); await settle();
    expect(ticked()).toHaveLength(1);
    let menu = screen.getByRole('menu');
    expect(within(menu).getByText(/Đặt vào vai/)).toBeTruthy();
    expect(within(menu).getByText(/Ghim|Pin/)).toBeTruthy();
    fireEvent.keyDown(menu, { key: 'Escape' }); await settle();
    const now = screen.getAllByTestId('desk-cand');
    fireEvent.click(now[1], { metaKey: true }); fireEvent.click(now[2], { metaKey: true });
    fireEvent.contextMenu(now[1]); await settle();
    menu = screen.getByRole('menu');
    expect(within(menu).getByText(/\b3\b/)).toBeTruthy(); // nhãn "3 font đã chọn"
    expect(within(menu).queryByText(/Đặt vào vai/)).toBeNull(); // nhiều font: không có "đặt"
    expect(within(menu).getByText('So sánh')).toBeTruthy();
  });

  it('vai: ⌘-click chọn nhiều vai, chuột phải có "Gỡ khỏi Pairing" và "Đổi vai" khi chọn đúng 2', async () => {
    const { api, res } = await mount();
    const roles = screen.getAllByTestId('desk-role').filter(r => !r.querySelector('.fa-desk-role-empty'));
    expect(roles.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(roles[0], { metaKey: true }); fireEvent.click(roles[1], { metaKey: true });
    const li = (el: HTMLElement) => el.closest('li')!;
    expect(li(roles[0]).hasAttribute('data-multi') && li(roles[1]).hasAttribute('data-multi')).toBe(true);
    fireEvent.contextMenu(li(roles[0])); await settle();
    const menu = screen.getByRole('menu');
    expect(within(menu).getByText(/Gỡ khỏi Pairing \(2\)/)).toBeTruthy();
    const swap = within(menu).getByText(/Đổi vai/);
    const before = (await api.getCase(res.case.id)).combos[0].slots.map(s => `${s.role}:${s.key.hashHex}`);
    fireEvent.click(swap); await settle();
    const after = (await api.getCase(res.case.id)).combos[0].slots.map(s => `${s.role}:${s.key.hashHex}`);
    expect(after).not.toEqual(before);
  });
});
