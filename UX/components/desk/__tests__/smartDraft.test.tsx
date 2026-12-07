import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useNoticeStore } from '../../../store/notices';
import { useUiStore } from '../../../store/ui';
import { PairingDesk } from '../PairingDesk';
import { usePairingTips } from '../../../store/pairingTips';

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
  beforeEach(() => { usePairingTips.setState({ loaded: true, done: true }); useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('mở nháp trên trang, ‹ › đổi gợi ý, khay vẫn còn; Bỏ thì không lưu gì', async () => {
    const { slots, res, api } = await mount();
    const before = await slots();
    await click('desk-combo-suggest');
    expect(screen.getByTestId('draft-count').textContent).toMatch(/Gợi ý 1\/\d/);
    expect(screen.getByTestId('tray-tabs')).toBeTruthy();
    expect(screen.getByTestId('draft-basis').textContent).toMatch(/Chưa nhận ra ý đồ|Hiểu là/);
    // mỗi ô vai có gợi ý nói lý do riêng của nó: mức hợp vai + lý do đã dịch (không hiện mã thô)
    const whys = screen.getAllByTestId('zone-why');
    expect(whys.length).toBeGreaterThanOrEqual(2);
    for (const w of whys) { expect(w.textContent).toMatch(/hợp vai|dùng được/); expect(w.textContent).toContain('x-height vừa phải'); expect(w.textContent).not.toContain('x_height_ok'); expect(w.closest('[data-testid=desk-prev-role]')).toBeTruthy(); }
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

  it('gửi template của Combo, và Combo mới tạo khi Lưu giữ template đó', async () => {
    const { api, res } = await mount();
    await api.updateCombo(res.comboId, { template: 'editorial' });
    cleanup(); render(<PairingDesk api={api} desk={{ caseId: res.case.id, comboId: res.comboId, role: 'body', trial: null }} />); await settle();
    const spy = vi.spyOn(api, 'suggestCombos');
    await click('desk-combo-suggest');
    expect(spy.mock.calls.at(-1)![0].template).toBe('editorial');
    await click('draft-save');
    expect((await api.getCase(res.case.id)).combos.map(c => c.template)).toEqual(['editorial', 'editorial']);
  });

  it('đang xem nháp: khay gợi ý ghép với font của NHÁP; Bỏ thì về font đã lưu', async () => {
    const { api } = await mount();
    const other = (await api.queryFaces({ limit: 200 })).items.find(x => x.family === 'Abril Fatface')!;
    const key = { hashHex: other.hashHex, faceIndex: other.faceIndex };
    const real = api.suggestCombos.bind(api);
    vi.spyOn(api, 'suggestCombos').mockImplementation(async q => (await real(q)).map(c => ({ ...c, slots: c.slots.map(sl => (sl.role.name === 'display' ? { ...sl, face: key, row: other } : sl)) })));
    const spy = vi.spyOn(api, 'deskSuggest');
    await click('desk-combo-suggest');
    expect(spy.mock.calls.at(-1)![0].anchor).toEqual(key);
    // Font nháp đang giữ vai đang gợi ý (body) không được đề xuất lại.
    const shown = await vi.mocked(api.suggestCombos).mock.results.at(-1)!.value;
    const spyArgs = spy.mock.calls.at(-1)![0];
    const draftBody = shown.flatMap(c => c.slots).find(sl => sl.role.name === 'body' && screen.getByTestId('pairing-desk').textContent!.includes(sl.row.fullName))!;
    expect(spyArgs.targetRole).toMatchObject({ name: 'body' });
    const cards = screen.queryAllByTestId('desk-cand');
    expect(cards.length).toBeGreaterThan(0);
    for (const c of cards) expect(c.textContent).not.toContain(draftBody.row.fullName);
    await click('draft-discard');
    expect(spy.mock.calls.at(-1)![0].anchor).not.toEqual(key);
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

describe('Sửa chữ mẫu tại chỗ (§9)', () => {
  beforeEach(() => { usePairingTips.setState({ loaded: true, done: true }); useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('chỉ chữ thuần; Enter thoát; phím gõ trong ô không chạy phím tắt; chữ đã sửa giữ theo vai', async () => {
    await mount();
    const h = screen.getByTestId('desk-heading');
    expect(h.getAttribute('contenteditable')).toBe('plaintext-only');
    const blur = vi.spyOn(h, 'blur');
    h.textContent = 'Phở ngọt';
    fireEvent.keyDown(h, { key: 'v' });
    expect((screen.getByTestId('pick-vi') as HTMLInputElement).checked).toBe(true);
    const enter = fireEvent.keyDown(h, { key: 'Enter' });
    expect(enter).toBe(false); // không chèn dòng mới
    expect(blur).toHaveBeenCalled();
    fireEvent.blur(h); await settle();
    expect(screen.getByTestId('desk-heading').textContent).toBe('Phở ngọt');
  });
});

describe('vai là vùng trên trang', () => {
  beforeEach(() => { usePairingTips.setState({ loaded: true, done: true }); useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('không còn hàng chip: mỗi vùng có đầu vai và ⋯; ⋯ mở rồi Esc đóng, không rời Studio', async () => {
    await mount();
    const zones = screen.getAllByTestId('desk-prev-role');
    expect(screen.getAllByTestId('desk-role')).toHaveLength(zones.length);
    expect(document.querySelector('.fa-desk-roles')).toBeNull();
    const zone = zones.find(z => z.querySelector('[data-testid=role-more]'))!;
    fireEvent.click(zone.querySelector('[data-testid=role-more]')!);
    expect(zone.dataset.menu).toBe('open');
    fireEvent.keyDown(zone, { key: 'Escape' });
    expect(zone.dataset.menu).toBeUndefined();
    expect(screen.getByTestId('pairing-desk')).toBeTruthy();
  });
});
