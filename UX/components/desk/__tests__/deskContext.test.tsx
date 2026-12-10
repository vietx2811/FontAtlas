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

describe('Desk theo ngữ cảnh (Combo / vai)', () => {
  beforeEach(() => { useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('thanh Combo nằm trong top bar, trên danh sách vai, nút gợi ý ở thanh dọc bên phải; top bar không còn nút theme/ngôn ngữ', async () => {
    await mount();
    const bar = screen.getByTestId('desk-combobar'); const roles = screen.getAllByTestId('desk-role')[0];
    expect(bar.compareDocumentPosition(roles) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(bar).getByTestId('combo-stepper')).toBeTruthy(); expect(within(screen.getByTestId('desk-rail')).getByTestId('desk-combo-suggest')).toBeTruthy();
    expect(screen.getByTestId('pick-vi')).toBeTruthy();
    expect(bar.closest('header.fa-desk-head')).toBeTruthy();
    expect(screen.queryByTestId('desk-theme')).toBeNull(); expect(screen.queryByTestId('desk-lang')).toBeNull();
  });

  it('xem trước có đủ MỌI vai của Combo (kể cả vai trống) và bấm vai ở xem trước chọn vai đó', async () => {
    const { res } = await mount();
    const listed = screen.getAllByTestId('desk-role').map(r => r.dataset.role);
    const prev = screen.getAllByTestId('desk-prev-role');
    expect(prev.map(p => p.dataset.role)).toEqual(listed);
    expect(prev.length).toBeGreaterThanOrEqual(2);
    expect(prev.some(p => p.dataset.empty === 'true')).toBe(true); // vai chưa có font = ô trống
    void res;
    const heading = prev.find(p => p.dataset.role !== 'body')!;
    fireEvent.click(within(heading).getByTestId('desk-role')); await settle();
    expect(useUiStore.getState().desk?.role).toBe(heading.dataset.role); // Desk mở lại ở vai vừa bấm (Desk trong test nhận desk cố định nên không tự chuyển)
  });

  it('mặc định không khoá vai nào (kể cả khi mọi vai đã có font) và mỗi vai đã có font có nút ghim', async () => {
    const { api } = await mount();
    const spy = vi.spyOn(api, 'suggestCombos');
    fireEvent.click(screen.getByTestId('desk-combo-suggest')); await settle();
    expect(spy.mock.calls.at(-1)![0].locked).toEqual([]);
    expect(screen.getAllByTestId('role-pin').length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('role-pin')[0].getAttribute('aria-label')).toBe('Giữ font này khi gợi ý combo');
  });


});
