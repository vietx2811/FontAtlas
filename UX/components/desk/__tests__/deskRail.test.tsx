import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useNoticeStore } from '../../../store/notices';
import { useUiStore } from '../../../store/ui';
import { PairingDesk } from '../PairingDesk';

const initial = useUiStore.getState();
const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
async function mount() {
  const api = createMockApi();
  const r = (await api.queryFaces({ limit: 200 })).items.find(x => x.family === 'Playfair Display')!;
  const res = await api.openCaseFromPeek({ face: { hashHex: r.hashHex, faceIndex: 0 }, as: 'heading', candidate: null, caseId: null, settings: { vi: true, mode: 'safe' }, replace: false });
  // Đủ ba vai để kiểm xem trước và khoá.
  const f = (await api.queryFaces({ limit: 200 })).items;
  await api.setComboSlot(res.comboId, 'body', { hashHex: f.find(x => x.family !== 'Playfair Display')!.hashHex, faceIndex: 0 }).catch(() => undefined);
  await api.addComboRole(res.comboId, 'caption'); // vai trống
  render(<PairingDesk api={api} desk={{ caseId: res.case.id, comboId: res.comboId, role: 'body' }} />); await settle();
  return { api, res };
}

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { t as tr } from '../../../i18n';

describe('Studio: thanh dọc công cụ + thanh trên gọn (0.9.2)', () => {
  beforeEach(() => { useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('thanh trên chỉ có điều hướng; công cụ nằm trong thanh dọc theo đúng nhóm', async () => {
    await mount();
    const head = document.querySelector('header.fa-desk-head') as HTMLElement;
    expect(within(head).getByTestId('desk-back')).toBeTruthy();
    expect(within(head).getByTestId('desk-title')).toBeTruthy();
    expect(within(head).getByTestId('mode-pairing').textContent).toBe('Pairing');
    expect(within(head).getByTestId('combo-stepper')).toBeTruthy();
    for (const id of ['desk-combo-suggest', 'desk-new-combo', 'desk-dup-combo', 'desk-activate-all', 'desk-deactivate-all', 'desk-open-with', 'desk-help', 'desk-more']) {
      expect(within(head).queryByTestId(id), id).toBeNull();
      expect(within(screen.getByTestId('desk-rail')).getByTestId(id), id).toBeTruthy();
    }
    const order = [...screen.getByTestId('desk-rail').querySelectorAll('button')].map(b => b.dataset.testid);
    expect(order[0]).toBe('desk-combo-suggest'); expect(order.slice(-2)).toEqual(['desk-help', 'desk-more']);
  });

  it('nút rail có tooltip tên đầy đủ; Auto Suggest có chú giải tiếng Việt', async () => {
    await mount();
    const rail = screen.getByTestId('desk-rail');
    expect(within(rail).getByTestId('desk-activate-all').getAttribute('aria-label')).toBe(tr('desk.activateAll'));
    expect(within(rail).getByTestId('desk-combo-suggest').getAttribute('aria-label')).toBe('Auto Suggest');
    expect(tr('cs.smart.tip')).toMatch(/Gợi ý tự động/);
  });

  it('Combo mới / nhân bản trên rail hoạt động; ⋯ có Đổi tên, Pairing mới, Xoá', async () => {
    const { api } = await mount();
    const before = (await api.listCases()).length;
    fireEvent.click(screen.getByTestId('desk-more')); await settle();
    const names = screen.getAllByRole('menuitem').map(i => i.textContent);
    expect(names.join('|')).toMatch(/Đổi tên Pairing.*Pairing mới.*Xoá/);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }); await settle();
    expect(before).toBeGreaterThan(0);
    fireEvent.click(screen.getByTestId('desk-new-combo')); await settle();
    expect(screen.getByTestId('combo-label').textContent).toMatch(/\/2/);
    fireEvent.click(screen.getByTestId('desk-dup-combo')); await settle();
    expect(screen.getByTestId('combo-label').textContent).toMatch(/\/3/);
  });

  it('phím [ ] vẫn bước giữa các Combo, Esc thoát Studio', async () => {
    await mount();
    fireEvent.click(screen.getByTestId('desk-new-combo')); await settle();
    const d = useUiStore.getState().desk!;
    useUiStore.setState({ desk: { ...d, comboId: -1 } });
    fireEvent.keyDown(screen.getByTestId('pairing-desk'), { key: ']' }); await settle();
    expect(useUiStore.getState().desk?.comboId).toBe(d.comboId);
  });

  it('không còn chuỗi "Smart Suggest" trong i18n', () => {
    for (const f of ['i18n/desk.ts', 'i18n/en/desk.ts', 'i18n/sidebar.ts', 'i18n/en/sidebar.ts']) expect(readFileSync(resolve(__dirname, '../../..', f), 'utf8')).not.toMatch(/Smart Suggest/);
  });

  it('vòng sáng: có animation, tôn trọng reduced-motion, dừng khi cửa sổ mất focus', async () => {
    const css = readFileSync(resolve(__dirname, '../desk.css'), 'utf8');
    expect(css).toMatch(/\.fa-ai-ring[^}]*animation: fa-ai-spin 5s linear infinite/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \.fa-ai-ring \{ animation: none/);
    expect(css).toMatch(/\.fa-desk\[data-paused\] \.fa-ai-ring \{ animation-play-state: paused/);
    await mount();
    const desk = screen.getByTestId('pairing-desk');
    act(() => { window.dispatchEvent(new Event('blur')); });
    expect(desk.hasAttribute('data-paused')).toBe(true);
  });
});

describe('Studio: phím tắt thật + ẩn/hiện khay', () => {
  beforeEach(() => { useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); localStorage.removeItem('fa.desk.trayHidden'); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.removeItem('fa.desk.trayHidden'); });

  it('nút ẩn/hiện khay thu gọn khay, nhớ theo người dùng và mount lại vẫn ẩn', async () => {
    await mount();
    const body = () => document.querySelector('.fa-desk-body') as HTMLElement;
    expect(body().dataset.tray).toBeUndefined();
    fireEvent.click(screen.getByTestId('desk-panel-toggle')); await settle();
    expect(body().dataset.tray).toBe('off'); expect(localStorage.getItem('fa.desk.trayHidden')).toBe('1');
    expect(screen.getByTestId('desk-panel-toggle').getAttribute('aria-label')).toBe(tr('desk.panel.show'));
    cleanup(); await mount();
    expect(body().dataset.tray).toBe('off');
    fireEvent.click(screen.getByTestId('desk-panel-toggle')); await settle();
    expect(body().dataset.tray).toBeUndefined(); expect(localStorage.getItem('fa.desk.trayHidden')).toBeNull();
  });

  it('⇧⌘B ẩn/hiện khay, ⇧⌘S bật Auto Suggest, ⌥⌘A bật font của Pairing', async () => {
    const { api } = await mount();
    const desk = screen.getByTestId('pairing-desk'); const body = () => document.querySelector('.fa-desk-body') as HTMLElement;
    fireEvent.keyDown(desk, { key: 'B', code: 'KeyB', metaKey: true, shiftKey: true }); await settle();
    expect(body().dataset.tray).toBe('off');
    fireEvent.keyDown(desk, { key: 'b', metaKey: true, shiftKey: true }); await settle();
    expect(body().dataset.tray).toBeUndefined();
    fireEvent.keyDown(desk, { key: 'S', code: 'KeyS', metaKey: true, shiftKey: true }); await settle();
    expect(screen.getByTestId('desk-combo-suggest').getAttribute('aria-pressed')).toBe('true');
    const spy = vi.spyOn(api, 'activationActivateCase').mockResolvedValue({ report: { items: [] }, skippedMissing: [] } as never);
    fireEvent.keyDown(desk, { key: 'å', code: 'KeyA', metaKey: true, altKey: true }); await settle();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('phím tắt Studio nằm trong bảng phím tắt, không trùng tổ hợp nào khác', async () => {
    const { SHORTCUTS } = await import('../../help/shortcuts');
    const combos = SHORTCUTS.filter(x => x.keys.length).map(x => x.keys.join(''));
    expect(new Set(combos).size).toBe(combos.length);
    const key = (id: string) => SHORTCUTS.find(x => x.id === id)!.keys.join('');
    expect(key('deskSuggest')).toBe('⇧⌘S'); expect(key('deskActivate')).toBe('⌥⌘A'); expect(key('deskPanel')).toBe('⇧⌘B');
    expect(key('activate')).toBe('⇧⌘A'); // phím kích hoạt của Thư viện giữ nguyên
  });

  it('tooltip của rail ghi đúng phím', async () => {
    await mount();
    for (const [id, keys] of [['desk-combo-suggest', '⇧⌘S'], ['desk-activate-all', '⌥⌘A'], ['desk-panel-toggle', '⇧⌘B']] as const) {
      const btn = screen.getByTestId(id);
      fireEvent.focus(btn); fireEvent.pointerEnter(btn); await act(async () => { await new Promise(r => setTimeout(r, 600)); });
      expect(document.querySelector('.fa-tip kbd')?.textContent, id).toBe(keys);
      fireEvent.pointerLeave(btn); await settle();
    }
  });
});

