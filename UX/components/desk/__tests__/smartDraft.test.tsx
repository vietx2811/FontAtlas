import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useNoticeStore } from '../../../store/notices';
import { useUiStore } from '../../../store/ui';
import { PairingDesk } from '../PairingDesk';

const initial = useUiStore.getState();
const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const click = async (id: string) => { fireEvent.click(screen.getByTestId(id)); await settle(); };
async function mount() {
  const api = createMockApi();
  const r = (await api.queryFaces({ limit: 200 })).items.find(x => x.family === 'Playfair Display')!;
  const res = await api.openCaseFromPeek({ face: { hashHex: r.hashHex, faceIndex: 0 }, as: 'heading', candidate: null, caseId: null, settings: { vi: true, mode: 'safe' }, replace: false });
  render(<PairingDesk api={api} desk={{ caseId: res.case.id, comboId: res.comboId, role: 'body', trial: null }} />); await settle();
  const slots = async (id = res.comboId) => (await api.getCase(res.case.id)).combos.find(c => c.id === id)!.slots.map(s => `${s.role}:${s.key.hashHex}`);
  return { api, res, slots };
}

describe('Smart Suggest = nháp combo trong Edit', () => {
  beforeEach(() => { useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('mở nháp trên trang, ‹ › đổi gợi ý, khay vẫn còn; Bỏ thì không lưu gì', async () => {
    const { slots, res, api } = await mount();
    const before = await slots();
    await click('desk-combo-suggest');
    expect(screen.getByTestId('draft-count').textContent).toMatch(/Gợi ý 1\/\d/);
    expect(screen.getByTestId('tray-tabs')).toBeTruthy();
    await click('draft-next');
    expect(screen.getByTestId('draft-count').textContent).toMatch(/Gợi ý 2\//);
    await click('draft-discard');
    expect(screen.queryByTestId('draft-bar')).toBeNull();
    expect(await slots()).toEqual(before);
    expect((await api.getCase(res.case.id)).combos).toHaveLength(1);
  });

  it('Lưu khi combo đã có font → combo mới, combo cũ nguyên; Hoàn tác xoá combo mới', async () => {
    const { api, res, slots } = await mount();
    const before = await slots();
    await click('desk-combo-suggest');
    await click('draft-save');
    expect((await api.getCase(res.case.id)).combos).toHaveLength(2);
    expect(await slots()).toEqual(before);
    useNoticeStore.getState().notices.at(-1)!.action!.run(); await settle();
    expect((await api.getCase(res.case.id)).combos).toHaveLength(1);
  });

  it('Esc đóng nháp trước, không rời Studio; lỗi backend hiện trong thanh nháp', async () => {
    const { api } = await mount();
    vi.spyOn(api, 'suggestCombos').mockRejectedValueOnce(new Error('boom'));
    await click('desk-combo-suggest');
    expect(screen.getByRole('alert').textContent).toMatch(/boom/);
    fireEvent.keyDown(screen.getByTestId('pairing-desk'), { key: 'Escape' }); await settle();
    expect(screen.queryByTestId('draft-bar')).toBeNull();
    expect(screen.getByTestId('pairing-desk')).toBeTruthy();
  });

  it('combo chỉ có một vai: gợi ý vẫn xin thêm vai đối tác; mặc định không khoá vai nào', async () => {
    const api = createMockApi();
    const r = (await api.queryFaces({ limit: 200 })).items.find(x => x.family === 'Abril Fatface')!;
    const res = await api.openCaseFromPeek({ face: { hashHex: r.hashHex, faceIndex: 0 }, as: 'heading', candidate: null, caseId: null, settings: { vi: true, mode: 'safe' }, replace: false });
    const spy = vi.spyOn(api, 'suggestCombos');
    render(<PairingDesk api={api} desk={{ caseId: res.case.id, comboId: res.comboId, role: res.otherRole, trial: res.trial }} />); await settle();
    await click('desk-combo-suggest');
    expect(spy.mock.calls.at(-1)![0].roles.length).toBeGreaterThanOrEqual(2);
    expect(spy.mock.calls.at(-1)![0].locked).toEqual([]);
  });
});
