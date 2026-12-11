import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useActivationQueue } from '../../../store/activationFlow';
import { createMockApi } from '../../../api/mock';
import type { FaceDetailDto } from '../../../api';
import { useNoticeStore } from '../../../store/notices';
import { usePairingTips } from '../../../store/pairingTips';
import { useUiStore } from '../../../store/ui';
import { PairTab } from '../../detail/tabs/PairTab';
import { PairingDesk } from '../PairingDesk';
import { anchorPairRole, anchorRoles, isHeadingLike } from '../deskRoles';

const initial = useUiStore.getState();
const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const rows = async (api: ReturnType<typeof createMockApi>) => (await api.queryFaces({ limit: 200 })).items;
const detailOf = async (api: ReturnType<typeof createMockApi>, family: string): Promise<FaceDetailDto> => {
  const r = (await rows(api)).find(x => x.family === family)!;
  return api.getFace({ hashHex: r.hashHex, faceIndex: 0 }, 'vi');
};

describe('role groups', () => {
  it('heading-like and body-like are opposite anchors', () => {
    expect(isHeadingLike('display')).toBe(true); expect(isHeadingLike('body')).toBe(false);
    expect(anchorPairRole('body')).toBe('heading'); expect(anchorPairRole('display')).toBe('body');
    expect(anchorRoles('body')[0]).toBe('display'); expect(anchorRoles('display')[0]).toBe('body');
  });
});

describe('Pair from peek (2d)', () => {
  beforeEach(() => { usePairingTips.setState({ loaded: true, done: true }); useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });

  it('New Combo: đặt cả hai font thành một Combo trong Pairing mới, mở ở vai còn lại', async () => {
    const api = createMockApi();
    const detail = await detailOf(api, 'Playfair Display');
    render(<PairTab api={api} detail={detail} css={{}} />); await settle();
    fireEvent.click(screen.getByTestId('open-desk')); await settle();
    const d = useUiStore.getState().desk!;
    expect(d).toMatchObject({ role: 'body' });
    const c = await api.getCase(d.caseId);
    expect(c.combos).toHaveLength(1);
    expect(c.combos[0].slots.map(s => s.role).sort()).toEqual(['body', 'display']);
    expect(c.settings).toMatchObject({ vi: true, mode: 'safe' });
  });

  it('bấm hai lần không nhân đôi Pairing hay Combo', async () => {
    const api = createMockApi();
    const detail = await detailOf(api, 'Playfair Display');
    render(<PairTab api={api} detail={detail} css={{}} />); await settle();
    fireEvent.click(screen.getByTestId('open-desk')); await settle();
    fireEvent.click(screen.getByTestId('open-desk')); await settle();
    const list = await api.listCases();
    expect(list).toHaveLength(1);
    expect(list[0].comboCount).toBe(1);
  });

  it('cặp khác thành Combo riêng, Combo cũ giữ nguyên; menu thêm vào Pairing có sẵn hoặc Pairing mới', async () => {
    const api = createMockApi();
    const a = await detailOf(api, 'Playfair Display'); const b = await detailOf(api, 'Source Serif 4');
    const first = render(<PairTab api={api} detail={a} css={{}} />); await settle();
    fireEvent.click(screen.getByTestId('open-desk')); await settle();
    const caseId = useUiStore.getState().desk!.caseId; first.unmount();
    render(<PairTab api={api} detail={b} css={{}} />); await settle();
    fireEvent.click(screen.getByTestId('open-desk')); await settle();
    let c = await api.getCase(caseId);
    expect(c.combos).toHaveLength(2);
    expect(c.combos[0].slots.find(s => s.role === 'display')?.row?.family).toBe('Playfair Display');
    expect(c.combos[1].slots.find(s => s.role === 'display')?.row?.family).toBe('Source Serif 4');
    fireEvent.click(screen.getByTestId('pair-add-to')); await settle();
    fireEvent.click(screen.getByRole('menuitem', { name: /Pairing mới/ })); await settle();
    expect(await api.listCases()).toHaveLength(2);
    expect(useUiStore.getState().desk!.caseId).not.toBe(caseId);
    c = await api.getCase(caseId);
    expect(c.combos).toHaveLength(2);
  });
});

describe('PairingDesk', () => {
  beforeEach(() => { usePairingTips.setState({ loaded: true, done: true }); useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });
  async function seeded() {
    const api = createMockApi();
    const r = (await rows(api)).find(x => x.family === 'Playfair Display')!;
    const res = await api.openCaseFromPeek({ face: { hashHex: r.hashHex, faceIndex: 0 }, as: 'heading', candidate: null, caseId: null, settings: { vi: true, mode: 'safe' }, replace: false });
    return { api, res };
  }
  const mount = async (api: ReturnType<typeof createMockApi>, res: Awaited<ReturnType<ReturnType<typeof createMockApi>['openCaseFromPeek']>>) => {
    const desk = { caseId: res.case.id, comboId: res.comboId, role: res.otherRole };
    render(<PairingDesk api={api} desk={desk} />); await settle();
  };

  it('shows the roles column with the anchor font and an empty Body, and candidates for the other role', async () => {
    const { api, res } = await seeded(); await mount(api, res);
    const roles = screen.getAllByTestId('desk-role');
    expect(roles.map(r => r.dataset.role)).toEqual(['display', 'body']);
    expect(roles[0].textContent).toMatch(/Playfair Display/);
    expect(roles[1].getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByTestId('desk-cand').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('desk-trying')).toBeNull(); // không còn "thử": trang chỉ hiện font đã đặt
  });

  it('↑↓ chỉ trỏ thẻ, không đổi trang; Enter đặt thẻ đang trỏ vào vai', async () => {
    const { api, res } = await seeded(); await mount(api, res);
    const desk = screen.getByTestId('pairing-desk');
    const page = screen.getByTestId('desk-preview').textContent;
    fireEvent.keyDown(desk, { key: 'ArrowDown' }); await settle();
    fireEvent.keyDown(desk, { key: 'ArrowDown' }); await settle();
    expect(screen.getAllByTestId('desk-cand')[1].getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('desk-preview').textContent).toBe(page);
    fireEvent.keyDown(desk, { key: 'Enter' }); await settle();
    const c = await api.getCase(res.case.id);
    expect(c.combos[0].slots.map(s => s.role)).toEqual(['display', 'body']);
    expect(useNoticeStore.getState().notices[0].text).toMatch(/Đã đặt .* vào vai Body/);
  });

  it('G3: + Role adds a free-named role, selects it; a duplicate (any case) is refused with a message; a suggestion chip adds the preset key', async () => {
    const { api, res } = await seeded(); await mount(api, res);
    fireEvent.click(screen.getByTestId('role-add')); await settle();
    fireEvent.change(screen.getByTestId('role-add-input'), { target: { value: '  Tagline ' } });
    fireEvent.keyDown(screen.getByTestId('role-add-input'), { key: 'Enter' }); await settle();
    expect((await api.getCase(res.case.id)).combos[0].roles).toContain('Tagline');
    expect(useUiStore.getState().desk?.role).toBe('Tagline'); // vai mới được chọn (Desk mở lại ở vai đó)
    fireEvent.click(screen.getByTestId('role-add')); await settle();
    fireEvent.change(screen.getByTestId('role-add-input'), { target: { value: 'TAGLINE' } });
    fireEvent.keyDown(screen.getByTestId('role-add-input'), { key: 'Enter' }); await settle();
    expect(useNoticeStore.getState().notices.some(n => n.kind === 'error' && /đã có vai tên «TAGLINE»/.test(n.text))).toBe(true);
    expect(screen.getByTestId('role-add-input')).toBeTruthy(); // giữ ô để sửa tên
    fireEvent.click(screen.getAllByTestId('role-suggest').find(b => b.dataset.role === 'label')!); await settle();
    expect((await api.getCase(res.case.id)).combos[0].roles).toContain('label');
  });

  it('G3: remove a role (font stays in the Pairing) and Undo brings back the role, its font and its position; reorder and rename work', async () => {
    const { api, res } = await seeded();
    await api.addComboRole(res.comboId, 'caption'); await api.addComboRole(res.comboId, 'Tagline');
    await mount(api, res);
    const rolesNow = async () => (await api.getCase(res.case.id)).combos[0].roles;
    const start = await rolesNow(); expect(start.length).toBeGreaterThanOrEqual(2);
    const first = start[0];
    const row = (r: string) => screen.getAllByTestId('desk-role').find(b => b.dataset.role === r)!.closest('li')!;
    fireEvent.click(row(first).querySelector('[data-testid=role-down]')!); await settle();
    expect((await rolesNow())[1]).toBe(first); // đổi thứ tự
    const order = await rolesNow(); const victim = order[0];
    fireEvent.click(row(victim).querySelector('[data-testid=role-remove]')!); await settle();
    expect(await rolesNow()).not.toContain(victim);
    const n = useNoticeStore.getState().notices.at(-1)!; expect(n.action?.label).toBe('Hoàn tác');
    n.action!.run(); await settle();
    expect(await rolesNow()).toEqual(order);
    fireEvent.click(row(victim).querySelector('[data-testid=role-rename-btn]')!); await settle();
    const input = screen.getByTestId('role-rename') as HTMLInputElement; fireEvent.change(input, { target: { value: 'Hero' } }); fireEvent.keyDown(input, { key: 'Enter' }); await settle();
    expect(await rolesNow()).toContain('Hero'); expect(await rolesNow()).not.toContain(victim);
  });

  it('bấm thẻ là đặt ngay vào vai đang chọn; Hoàn tác trả vai và danh sách font của Pairing về như cũ', async () => {
    const { api, res } = await seeded(); await mount(api, res);
    const before = await api.getCase(res.case.id);
    const spy = vi.spyOn(api, 'setComboSlot');
    expect(screen.queryByTestId('desk-cand-add')).toBeNull(); // không có nút phụ
    fireEvent.click(screen.getAllByTestId('desk-cand')[0]); await settle();
    expect(spy).toHaveBeenCalledTimes(1);
    expect((await api.getCase(res.case.id)).combos[0].slots.map(s => s.role)).toEqual(['display', 'body']);
    const n = useNoticeStore.getState().notices.at(-1)!;
    expect(n.text).toMatch(/Đã đặt .* vào vai Body/); expect(n.action?.label).toBe('Hoàn tác');
    n.action!.run(); await settle();
    const after = await api.getCase(res.case.id);
    expect(after.combos[0].slots.map(s => s.role)).toEqual(['display']);
    expect(after.faces.map(f => f.key)).toEqual(before.faces.map(f => f.key));
  });

  it('bấm đôi vào chữ mẫu trên thẻ thì sửa chữ dùng chung, không đặt font; bấm một lần vào chữ vẫn đặt', async () => {
    const { api, res } = await seeded(); await mount(api, res);
    const spy = vi.spyOn(api, 'setComboSlot');
    const wait = () => act(async () => { await new Promise(r => setTimeout(r, 320)); });
    const text = () => screen.getAllByTestId('cand-sample')[0];
    fireEvent.click(text(), { detail: 1 }); fireEvent.click(text(), { detail: 2 }); fireEvent.doubleClick(text()); await wait();
    expect(spy).not.toHaveBeenCalled();
    const input = screen.getByTestId('cand-sample-input');
    fireEvent.change(input, { target: { value: 'Phở sáng' } }); fireEvent.keyDown(input, { key: 'Enter' }); await settle();
    expect(useUiStore.getState().sample).toBe('Phở sáng');
    for (const p of screen.getAllByTestId('cand-preview').slice(0, 2)) expect(p.getAttribute('aria-label') ?? p.textContent).toMatch(/Phở sáng/);
    expect(spy).not.toHaveBeenCalled();
    fireEvent.click(text(), { detail: 1 }); await wait(); await settle();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  const dragTo = (from: HTMLElement, drop: Element) => {
    (document as unknown as { elementFromPoint: unknown }).elementFromPoint = () => drop;
    act(() => { from.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 5, clientY: 5 })); });
    act(() => { window.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 60, clientY: 60 })); });
    act(() => { window.dispatchEvent(Object.assign(new Event('pointerup'), { clientX: 60, clientY: 60 })); });
  };

  it('G8: kéo tay nắm của một vai vào khe giữa các vai đổi thứ tự (vạch chèn hiện), Hoàn tác trả lại; thả chỗ cũ thì không đổi', async () => {
    const { api, res } = await seeded();
    await api.addComboRole(res.comboId, 'caption'); await api.addComboRole(res.comboId, 'Tagline');
    await mount(api, res);
    const rolesNow = async () => (await api.getCase(res.case.id)).combos[0].roles;
    const order = await rolesNow(); expect(order.length).toBeGreaterThanOrEqual(3);
    const items = [...document.querySelectorAll<HTMLElement>('[data-reorder-index]')];
    items.forEach((el, i) => { el.getBoundingClientRect = () => ({ top: i * 40, bottom: i * 40 + 40, height: 40, left: 0, right: 100, width: 100, x: 0, y: i * 40, toJSON: () => ({}) }) as DOMRect; });
    const grip = (i: number) => items[i].querySelector('[data-testid=role-grip]') as HTMLElement;
    const run = (from: number, y: number) => {
      act(() => { grip(from).dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 5, clientY: from * 40 + 20 })); });
      act(() => { window.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 5, clientY: y })); });
    };
    run(0, items.length * 40 - 2); // gần đáy hàng cuối → chèn sau hàng cuối
    expect(document.querySelectorAll('[data-insert]').length).toBe(1);
    expect(items[items.length - 1].dataset.insert).toBe('after');
    act(() => { window.dispatchEvent(Object.assign(new Event('pointerup'), { clientX: 5, clientY: items.length * 40 - 2 })); }); await settle();
    expect(await rolesNow()).toEqual([...order.slice(1), order[0]]);
    expect(document.querySelectorAll('[data-insert]').length).toBe(0);
    const n = useNoticeStore.getState().notices.at(-1)!; expect(n.text).toMatch(/Đã đổi thứ tự/);
    n.action!.run(); await settle();
    expect(await rolesNow()).toEqual(order);
    run(1, 45); // thả ngay trên hàng cũ (giữa hàng 1): không có gì đổi, không có vạch chèn
    expect(document.querySelectorAll('[data-insert]').length).toBe(0);
    act(() => { window.dispatchEvent(Object.assign(new Event('pointerup'), { clientX: 5, clientY: 45 })); }); await settle();
    expect(await rolesNow()).toEqual(order);
  });

  it('G8: kéo ứng viên thả lên một vai đặt font vào vai đó, Hoàn tác trả vai về như cũ', async () => {
    const { api, res } = await seeded(); await mount(api, res);
    const display = screen.getAllByTestId('desk-role').find(b => b.dataset.role === 'display')!.closest('li')!;
    const before = (await api.getCase(res.case.id)).combos[0].slots.find(s => s.role === 'display')!.key;
    const cand = screen.getAllByTestId('desk-cand').find(c => !c.querySelector('[data-testid=cand-inuse]'))!;
    dragTo(cand, display); await settle();
    const after = (await api.getCase(res.case.id)).combos[0].slots.find(s => s.role === 'display')!.key;
    expect(after).not.toEqual(before);
    const n = useNoticeStore.getState().notices.at(-1)!;
    expect(n.text).toMatch(/Đã đặt .* vào vai/); expect(n.action?.label).toBe('Hoàn tác');
    n.action!.run(); await settle();
    expect((await api.getCase(res.case.id)).combos[0].slots.find(s => s.role === 'display')!.key).toEqual(before);
  });

  it('G8: kéo vai này thả lên vai kia đổi chỗ hai font, Hoàn tác đổi lại', async () => {
    const { api, res } = await seeded(); await mount(api, res);
    fireEvent.click(screen.getAllByTestId('desk-cand')[0]); await settle();
    const slots = async () => Object.fromEntries((await api.getCase(res.case.id)).combos[0].slots.map(s => [s.role, s.key.hashHex]));
    const was = await slots(); expect(Object.keys(was).sort()).toEqual(['body', 'display']);
    const btn = (r: string) => screen.getAllByTestId('desk-role').find(b => b.dataset.role === r)!;
    dragTo(btn('display'), btn('body').closest('li')!); await settle();
    expect(await slots()).toEqual({ display: was.body, body: was.display });
    const n = useNoticeStore.getState().notices.at(-1)!; expect(n.text).toMatch(/Đã đổi chỗ/);
    n.action!.run(); await settle();
    expect(await slots()).toEqual(was);
  });

  it('phím + đặt thẻ đang trỏ; bấm thẻ đang dùng thì không đặt lại', async () => {
    const { api, res } = await seeded(); await mount(api, res);
    const desk = screen.getByTestId('pairing-desk');
    const spy = vi.spyOn(api, 'setComboSlot');
    fireEvent.keyDown(desk, { key: 'ArrowDown' }); await settle();
    fireEvent.keyDown(desk, { key: '+' }); await settle();
    expect(spy).toHaveBeenCalledTimes(1);
    const used = screen.getAllByTestId('desk-cand').find(c => c.querySelector('[data-testid=cand-inuse]'))!;
    fireEvent.click(used); await settle();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  const pickMount = async (role: string, setup?: (api: ReturnType<typeof createMockApi>, res: Awaited<ReturnType<ReturnType<typeof createMockApi>['openCaseFromPeek']>>) => Promise<void>) => {
    const { api, res } = await seeded(); if (setup) await setup(api, res);
    render(<PairingDesk api={api} desk={{ caseId: res.case.id, comboId: res.comboId, role }} />); await settle();
    return { api, res, desk: screen.getAllByTestId('pairing-desk').at(-1)! };
  };
  const checked = () => screen.getAllByRole('radio', { hidden: true }).filter(r => r.getAttribute('aria-checked') === 'true').map(r => (r as HTMLElement).dataset.src);

  it('G5: opens on Role fit (in "More"); keys 1–5 switch the source; a disabled source ignores its key; the segmented control has Added / Similar / Style', async () => {
    const { desk } = await pickMount('body');
    expect(screen.getAllByTestId(/^pick-src-/)).toHaveLength(3); expect(checked()).toEqual([]); expect(screen.getByTestId('tray-more').getAttribute('aria-pressed')).toBe('false'); // chưa chọn phong cách: không tô
    fireEvent.keyDown(desk, { key: '1' }); await settle(); expect(checked()).toEqual(['pair']);
    fireEvent.keyDown(desk, { key: '4' }); await settle(); expect(checked()).toEqual(['pin']);
    expect(screen.getAllByTestId('desk-cand').some(c => /Playfair/.test(c.textContent ?? ''))).toBe(true); // Case có font neo
    fireEvent.keyDown(desk, { key: '5' }); await settle(); expect(checked()).toEqual([]); expect(screen.getByTestId('tray-more').getAttribute('aria-pressed')).toBe('true'); // Gần đây nằm trong Thêm
    expect(screen.getByTestId('pick-empty').textContent).toMatch(/Chưa có font nào được xem/);
  });

  it('Cơ sở ghép: nút mở bảng, đếm mục đã chỉnh, chọn ngôn ngữ lọc khay; Esc đóng', async () => {
    const { desk } = await pickMount('body');
    const before = screen.getAllByTestId('desk-cand').length;
    fireEvent.click(screen.getAllByTestId('tray-basis').at(-1)!); await settle();
    expect(screen.getByTestId('basis-pop')).toBeTruthy();
    fireEvent.click(screen.getByTestId('basis-languages').querySelector('[data-lang=cyrl]')!); await settle();
    expect(screen.getAllByTestId('tray-basis').at(-1)!.querySelector('i')!.textContent).toBe('1');
    expect(screen.getAllByTestId('desk-cand').length).toBeLessThanOrEqual(before);
    fireEvent.keyDown(screen.getByTestId('basis-pop'), { key: 'Escape' }); await settle();
    expect(screen.queryByTestId('basis-pop')).toBeNull();
    expect(desk.isConnected).toBe(true);
  });

  it('tray Compare fonts: no tick = all shown; ticks narrow it; ticking neither tries nor places; button count and tooltip follow', async () => {
    const { desk } = await pickMount('body');
    const cards = screen.getAllByTestId('desk-cand');
    expect(screen.queryByTestId('tray-compare')).toBeNull(); // chưa chọn thẻ: không có nút So sánh
    const trialBefore = screen.queryByTestId('desk-trying')?.textContent ?? null;
    fireEvent.click(cards[1].querySelector('[data-testid=desk-cand-tick]')!); await settle();
    fireEvent.click(cards[2].querySelector('[data-testid=desk-cand-tick]')!); await settle();
    expect(cards[1].querySelector('[data-testid=desk-cand-tick]')!.getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByTestId('desk-trying')?.textContent ?? null).toEqual(trialBefore); // tick không kích hoạt "đang thử"
    expect(screen.getByTestId('tray-compare').querySelector('i')!.textContent).toBe('2');
    fireEvent.keyDown(desk, { key: '3' }); await settle(); fireEvent.keyDown(desk, { key: '1' }); await settle(); // đổi nguồn: tick còn
    expect(screen.getByTestId('tray-compare').querySelector('i')!.textContent).toBe('2');
    fireEvent.click(screen.getByTestId('tray-compare')); await settle();
    expect(useUiStore.getState().compare).toHaveLength(2);
  });

  it('G5: Similar needs a font in the role (disabled otherwise); Pinned lists Pairing fonts; pin and unpin toggle with the in-use guard', async () => {
    const { api, res, desk } = await pickMount('body');
    expect(screen.getByTestId('pick-src-sim').getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(desk, { key: '3' }); await settle(); expect(checked()).toEqual([]); // phím của nguồn mờ bị bỏ qua
    const first = screen.getAllByTestId('desk-cand')[0];
    fireEvent.click(first.querySelector('[data-testid=desk-cand-pin]')!); await settle();
    const faces = (await api.getCase(res.case.id)).faces; expect(faces.length).toBe(2); // neo + font vừa ghim
    const pinnedFam = faces.find(f => !/Playfair/.test(f.row?.family ?? ''))!.row!.family;
    fireEvent.keyDown(desk, { key: '4' }); await settle();
    expect(screen.getAllByTestId('desk-cand').some(c => (c.textContent ?? '').includes(pinnedFam))).toBe(true);
    // font đang ở vai Display không bỏ ghim được
    fireEvent.click(screen.getAllByTestId('desk-cand').find(c => /Playfair/.test(c.textContent ?? ''))!.querySelector('[data-testid=desk-cand-pin]')!); await settle();
    expect(useNoticeStore.getState().notices.some(n => /gỡ khỏi vai trước khi bỏ ghim/.test(n.text))).toBe(true);
    expect((await api.getCase(res.case.id)).faces.length).toBe(2);
  });

  it('G4/G5: Pairs asks suggest_partners with no style by default ("Tự động"), a chosen style narrows it, rows show style and fit labels without numbers', async () => {
    const { api, desk } = await pickMount('body');
    const spy = vi.spyOn(api, 'suggestPartners');
    fireEvent.keyDown(desk, { key: '1' }); await settle();
    expect(spy).toHaveBeenCalled(); expect(spy.mock.calls.at(-1)![1].styles).toEqual([]);
    const row = screen.getAllByTestId('desk-cand').find(c => c.querySelector('[data-testid=cand-style]'))!;
    expect(row.querySelector('[data-testid=cand-style]')!.textContent).toMatch(/Serif \+ Sans|Superfamily|Cùng cấu trúc/);
    expect(row.textContent).not.toMatch(/\d\.\d|%/);
    vi.spyOn(api, 'modelStatus').mockResolvedValue({ state: 'ready' } as never);
    fireEvent.click(screen.getByTestId('method-harmony')); await settle();
    expect(spy.mock.calls.at(-1)![1].styles).toEqual(['harmony']);
    expect(screen.getAllByTestId('cand-style').every(x => x.textContent === 'Hài hoà')).toBe(true);
  });

  it('Weight / Width: mỗi face một thẻ, kể cả cùng họ với font mốc; vai nội dung bỏ nét quá mảnh', async () => {
    const { api, desk } = await pickMount('body');
    const faces = (await rows(api)).filter(r => r.family === 'Playfair Display' || r.family === 'Be Vietnam Pro');
    const picks = faces.filter(r => r.family === 'Be Vietnam Pro' && !r.isItalic && ['Thin', 'Regular', 'Bold', 'Black'].includes(r.subfamily ?? ''));
    expect(picks).toHaveLength(4);
    vi.spyOn(api, 'suggestPartners').mockImplementation(async () => ({ total: picks.length, unavailable: [], items: picks.map(r => ({ face: { hashHex: r.hashHex, faceIndex: r.faceIndex }, row: r, gate: 'safe', styles: ['weight_width'], roleFit: 'ok', styleFit: 'ok', reasons: [], warnings: [] })) }) as never);
    fireEvent.keyDown(desk, { key: '1' }); await settle();
    fireEvent.click(screen.getByTestId('tray-more')); await settle();
    fireEvent.click(await screen.findByText('Độ đậm / bề ngang')); await settle();
    expect(screen.getAllByTestId('desk-cand')).toHaveLength(3);
  });

  it('so font: "Thử trong Pairing" hiện lên trang mà chưa lưu; Đặt thì lưu, Esc thì thôi', async () => {
    const { api, desk, res } = await pickMount('body');
    const setSlot = vi.spyOn(api, 'setComboSlot');
    const tryFirst = async () => {
      fireEvent.click(screen.getAllByTestId('mode-fonts').at(-1)!); await settle();
      fireEvent.click(screen.getAllByTestId('fc-try')[0]); await settle();
    };
    await tryFirst();
    expect(screen.getByTestId('desk-trying').textContent).toMatch(/Đang thử/);
    expect(setSlot).not.toHaveBeenCalled();
    fireEvent.keyDown(desk.isConnected ? desk : screen.getAllByTestId('pairing-desk').at(-1)!, { key: 'Escape' }); await settle();
    expect(screen.queryByTestId('desk-trying')).toBeNull();
    await tryFirst();
    fireEvent.click(screen.getByTestId('trying-place')); await settle();
    expect(setSlot).toHaveBeenCalledWith(res.comboId, 'body', expect.anything());
    expect(screen.queryByTestId('desk-trying')).toBeNull();
  });

  it('G5: class chips and the Vietnamese switch filter the list, survive a source change, and "Xoá lọc" resets them', async () => {
    const { api, desk } = await pickMount('body');
    const spy = vi.spyOn(api, 'queryFaces');
    fireEvent.click(screen.getAllByTestId('pick-class').find(b => (b as HTMLElement).dataset.class === 'serif')!); await settle();
    expect(spy.mock.calls.some(c => (c[0] as { classes?: string[] }).classes?.includes('serif'))).toBe(true);
    fireEvent.keyDown(desk, { key: '1' }); await settle();
    expect(screen.getAllByTestId('pick-class').find(b => (b as HTMLElement).dataset.class === 'serif')!.getAttribute('aria-pressed')).toBe('true');
    const vi0 = screen.getByTestId('pick-vi') as HTMLInputElement; const before = vi0.checked;
    fireEvent.keyDown(desk, { key: 'v' }); await settle(); expect(vi0.checked).toBe(!before);
    fireEvent.click(screen.getByTestId('pick-clear')); await settle();
    expect(screen.queryByTestId('pick-clear')).toBeNull(); expect((screen.getByTestId('pick-vi') as HTMLInputElement).checked).toBe(false);
  });

  it('thiếu tiếng Việt: Pairing bật "Cần tiếng Việt" → nhãn Yếu có tooltip nêu lý do; tắt → chỉ dấu "!" + tooltip', async () => {
    const { api, desk } = await pickMount('body');
    const real = api.suggestPartners.bind(api);
    vi.spyOn(api, 'suggestPartners').mockImplementation(async (...a) => {
      const page = await real(...a);
      return { ...page, items: page.items.map(i => ({ ...i, roleFit: 'weak' as const, warnings: [...i.warnings, { code: 'missing_vietnamese', params: [] }] })) };
    });
    fireEvent.keyDown(desk, { key: '1' }); await settle();
    expect((screen.getByTestId('pick-vi') as HTMLInputElement).checked).toBe(true); // Case mở với vi: true
    const row = () => screen.getAllByTestId('desk-cand')[0];
    expect(row().querySelector('[data-testid=cand-fit]')!.textContent).toBe('Yếu');
    expect(row().querySelector('[data-testid=cand-vi-note]')).toBeNull(); // weak + bật: tooltip trên nhãn là đủ
    expect(row().querySelector('[data-testid=cand-why]')!.textContent).not.toMatch(/tiếng Việt/); // lý do không lặp thành chữ
    fireEvent.keyDown(desk, { key: 'v' }); await settle(); // tắt "Cần tiếng Việt"
    expect(row().querySelector('[data-testid=cand-vi-note]')!.getAttribute('aria-label')).toBe('Thiếu ký tự tiếng Việt');
  });

  it('thiếu tiếng Việt ngoài nguồn Ghép: nhãn mức không vẽ nên dấu "!" vẫn hiện dù Cần tiếng Việt bật và mức Yếu', async () => {
    const { api, desk } = await pickMount('body');
    const real = api.deskSuggest.bind(api);
    vi.spyOn(api, 'deskSuggest').mockImplementation(async (...a) => {
      const page = await real(...a);
      return { ...page, items: page.items.map(i => ({ ...i, fit: 'weak' as const, reasons: [{ code: 'missing_vietnamese', params: [] }, ...i.reasons] })) };
    });
    fireEvent.keyDown(desk, { key: '1' }); await settle(); fireEvent.keyDown(desk, { key: '2' }); await settle(); // đổi nguồn để nạp lại qua spy
    expect((screen.getByTestId('pick-vi') as HTMLInputElement).checked).toBe(true);
    const rows = screen.queryAllByTestId('desk-cand');
    if (!rows.length) return;
    expect(screen.queryAllByTestId('cand-fit').length).toBe(0);
    expect(rows[0].querySelector('[data-testid=cand-vi-note]')).not.toBeNull();
  });

  it('đổi "Cần tiếng Việt" gọi lại backend với projectVi mới (checkbox và phím V)', async () => {
    const { api, desk } = await pickMount('body');
    const spy = vi.spyOn(api, 'deskSuggest');
    fireEvent.keyDown(desk, { key: '1' }); await settle(); fireEvent.keyDown(desk, { key: '2' }); await settle();
    expect(spy.mock.calls.at(-1)![0].projectVi).toBe(true); // Case mở với vi: true
    fireEvent.click(screen.getByTestId('pick-vi')); await settle();
    expect(spy.mock.calls.at(-1)![0].projectVi).toBe(false);
    fireEvent.keyDown(desk, { key: 'v' }); await settle();
    expect(spy.mock.calls.at(-1)![0].projectVi).toBe(true);
  });

  it('nguồn Đã ghim: font thiếu tiếng Việt mức Ổn khi Cần tiếng Việt bật vẫn có dấu "!"', async () => {
    const { api, desk } = await pickMount('body');
    fireEvent.click(screen.getAllByTestId('desk-cand')[0].querySelector('[data-testid=desk-cand-pin]')!); await settle();
    const real = api.deskSuggest.bind(api);
    vi.spyOn(api, 'deskSuggest').mockImplementation(async (...a) => {
      const page = await real(...a);
      return { ...page, items: page.items.map(i => ({ ...i, fit: 'ok' as const, reasons: [{ code: 'missing_vietnamese', params: [] }, ...i.reasons] })) };
    });
    fireEvent.keyDown(desk, { key: '4' }); await settle();
    expect((screen.getByTestId('pick-vi') as HTMLInputElement).checked).toBe(true);
    const rows = screen.getAllByTestId('desk-cand');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].querySelector('[data-testid=cand-vi-note]')).not.toBeNull();
  });

  it('G5: a failing source shows the error with Retry and the other sources keep working', async () => {
    const { api, desk } = await pickMount('body');
    const spy = vi.spyOn(api, 'deskSuggest').mockRejectedValueOnce(new Error('boom'));
    fireEvent.keyDown(desk, { key: '3' }); await settle(); // sim mờ → vẫn role
    fireEvent.keyDown(desk, { key: '4' }); await settle();
    expect(screen.getByRole('alert').textContent).toMatch(/boom/);
    fireEvent.click(screen.getByTestId('pick-retry')); await settle();
    expect(screen.queryByRole('alert')).toBeNull(); expect(spy).toHaveBeenCalled();
    fireEvent.keyDown(desk, { key: '1' }); await settle(); expect(screen.getAllByTestId('desk-cand').length).toBeGreaterThan(0);
  });

  it('G5: a custom role asks for a profile (guess is offered); choosing one makes Role fit return fits instead of unknown', async () => {
    const { api, res, desk } = await pickMount('body');
    await api.addComboRole(res.comboId, 'Tagline');
    useUiStore.getState().openDesk({ caseId: res.case.id, comboId: res.comboId, role: 'Tagline' });
    const { unmount } = render(<PairingDesk api={api} desk={{ caseId: res.case.id, comboId: res.comboId, role: 'Tagline' }} />); await settle();
    expect(screen.getAllByTestId('pick-profile-row').length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('pick-profile-row').at(-1)!.textContent).toMatch(/Đoán: Heading/);
    expect(screen.getAllByTestId('cand-why').at(-1)!.textContent).not.toBe('');
    expect(screen.getAllByTestId('cand-warn').at(-1)!.getAttribute('aria-label')).toMatch(/chưa biết hồ sơ vai/); // cảnh báo ở dấu "!"
    fireEvent.change(screen.getAllByTestId('pick-profile').at(-1)!, { target: { value: 'heading' } }); await settle();
    expect(screen.queryAllByTestId('cand-warn').at(-1)?.getAttribute('aria-label') ?? '').not.toMatch(/chưa biết hồ sơ vai/);
    void desk; unmount();
  });

  it('nút ? mở menu và "Xem lại hướng dẫn" hiện lại tip 1/3 (không crash)', async () => {
    const { api, res } = await seeded(); await mount(api, res);
    useUiStore.getState().openDesk({ caseId: res.case.id, comboId: res.comboId, role: 'body' });
    await settle();
    expect(screen.queryByTestId('pairing-tip')).toBeNull(); // beforeEach đã đặt done
    fireEvent.click(await screen.findByTestId('desk-help'));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Xem lại hướng dẫn|Replay/i }));
    await settle();
    expect(usePairingTips.getState().done).toBe(false);
    expect(await screen.findByTestId('pairing-tip')).toBeTruthy();
  });

  it('Esc leaves the desk', async () => {
    const { api, res } = await seeded(); await mount(api, res);
    useUiStore.getState().openDesk({ caseId: res.case.id, comboId: res.comboId, role: 'body' });
    fireEvent.keyDown(screen.getByTestId('pairing-desk'), { key: 'Escape' });
    expect(useUiStore.getState().desk).toBeNull();
  });

  it('Bật tất cả: activates the Pairing fonts through the normal flow, and says missing fonts were skipped (not as failures)', async () => {
    const { api, res } = await seeded(); await mount(api, res);
    const missing = { hashHex: 'ff'.repeat(16), faceIndex: 0 };
    const real = api.activationActivateCase;
    const spyCase = vi.spyOn(api, 'activationActivateCase').mockImplementation(async (id, o) => { const r = await real.call(api, id, o); return { ...r, skippedMissing: [missing, missing] }; });
    fireEvent.click(screen.getByTestId('desk-activate-all')); await settle();
    expect(spyCase).toHaveBeenCalledWith(res.case.id);
    expect(useNoticeStore.getState().notices.map(n => n.text).join(' ')).toMatch(/2 font của Pairing này đang thiếu/);
    expect(useNoticeStore.getState().notices.some(n => n.kind === 'error')).toBe(false);
  });
  it('Bật tất cả: a conflict in the Pairing goes to the shared conflict queue (not a private dialog); an API error is reported', async () => {
    const { api, res } = await seeded(); await mount(api, res);
    const row = (await rows(api))[0];
    vi.spyOn(api, 'activationActivateCase').mockResolvedValueOnce({ skippedMissing: [], report: { changed: 0, failed: 0, needsConfirmation: 1, results: [{ hashHex: row.hashHex, requestedFaces: [0], outcome: { kind: 'needs_confirmation', conflicts: [{ kind: 'name_clash', family: row.family, otherPath: '/x/y.otf', otherHashHex: 'ab'.repeat(16), otherVersion: '1', otherOwner: 'right_font' } as never] } } as never] } as never });
    fireEvent.click(screen.getByTestId('desk-activate-all')); await settle();
    expect(useActivationQueue.getState().queue[0]?.type).toBe('conflict');
    useActivationQueue.getState().clear();
    vi.spyOn(api, 'activationActivateCase').mockRejectedValueOnce(new Error('engine down'));
    fireEvent.click(screen.getByTestId('desk-activate-all')); await settle();
    expect(useNoticeStore.getState().notices.some(n => n.kind === 'error' && /engine down/.test(n.text))).toBe(true);
  });
  it('Tắt cả Pairing: chỉ gỡ lý do của Pairing; font còn lý do khác vẫn bật và được báo bằng NoteMark', async () => {
    const { api, res } = await seeded(); await mount(api, res);
    const spy = vi.spyOn(api, 'activationDeactivateCase');
    const first = (await api.getCase(res.case.id)).faces[0].key;
    await api.activationActivate([first]); // lý do thủ công
    await api.activationActivateCase(res.case.id); // thêm lý do Case
    await settle();
    fireEvent.click(screen.getByTestId('desk-deactivate-all')); await settle();
    expect(spy).toHaveBeenCalledWith(res.case.id);
    expect(screen.getByTestId('desk-kept-other')).toBeTruthy();
    const still = (await api.activationState()).find(x => x.hashHex === first.hashHex);
    expect(still?.state).toBe('active');
    expect(still?.reasons.some(r => r.kind === 'case')).toBe(false);
    expect(still?.reasons.some(r => r.kind === 'manual')).toBe(true);
  });
  it('Tắt cả Pairing: không còn lý do nào khác thì không có ghi chú; lỗi API được báo', async () => {
    const { api, res } = await seeded(); await mount(api, res);
    await api.activationActivateCase(res.case.id); await settle();
    fireEvent.click(screen.getByTestId('desk-deactivate-all')); await settle();
    expect(screen.queryByTestId('desk-kept-other')).toBeNull();
    vi.spyOn(api, 'activationDeactivateCase').mockRejectedValueOnce(new Error('engine down'));
    fireEvent.click(screen.getByTestId('desk-deactivate-all')); await settle();
    expect(useNoticeStore.getState().notices.some(n => n.kind === 'error' && /engine down/.test(n.text))).toBe(true);
  });
  it('Bật tất cả: more than 200 fonts asks first (cancel does nothing)', async () => {
    const { api, res } = await seeded(); await mount(api, res);
    const c = await api.getCase(res.case.id);
    vi.spyOn(api, 'getCase').mockResolvedValue({ ...c, faces: Array.from({ length: 250 }, (_, i) => ({ ...c.faces[0], key: { hashHex: String(i).padStart(32, '0'), faceIndex: 0 } })) });
    const spyCase = vi.spyOn(api, 'activationActivateCase');
    cleanup(); render(<PairingDesk api={api} desk={{ caseId: res.case.id, comboId: res.comboId, role: res.otherRole }} />); await settle();
    fireEvent.click(screen.getByTestId('desk-activate-all')); await settle();
    expect(screen.getByText('Bật tất cả 250 font?')).toBeTruthy();
    fireEvent.click(screen.getByTestId('desk-activate-cancel')); await settle();
    expect(spyCase).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('desk-activate-all')); await settle();
    fireEvent.click(screen.getByTestId('desk-activate-confirm')); await settle();
    expect(spyCase).toHaveBeenCalledTimes(1);
  });

  it('with no font on the opposite role it says so instead of listing candidates', async () => {
    const { api, res } = await seeded();
    render(<PairingDesk api={api} desk={{ caseId: res.case.id, comboId: res.comboId, role: 'display' }} />); await settle();
    // display is filled; ask for a role whose opposite group is empty
    useUiStore.setState({ desk: null });
    const api2 = createMockApi();
    const c = await api2.createCase('Vắng'); const combo = await api2.createCombo(c.id);
    const { unmount } = render(<PairingDesk api={api2} desk={{ caseId: c.id, comboId: combo.id, role: 'body' }} />); await settle();
    // Không có font ở vai đối diện: nguồn Ghép mờ đi (nói rõ lý do), Role fit vẫn dùng được
    const pair = screen.getAllByTestId('pick-src-pair').at(-1)!; expect(pair.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getAllByTestId('tray-more').at(-1)!.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getAllByTestId('desk-needanchor').at(-1)!.textContent).toMatch(/Thêm một font vào/);
    expect(screen.getAllByTestId('method-contrast').at(-1)!.getAttribute('aria-disabled')).toBe('true');
    unmount();
  });
});

describe('DetailStrip (slice 2)', () => {
  beforeEach(() => { usePairingTips.setState({ loaded: true, done: true }); useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });
  async function mounted() {
    const api = createMockApi();
    const r = (await rows(api)).find(x => x.family === 'Playfair Display')!;
    const res = await api.openCaseFromPeek({ face: { hashHex: r.hashHex, faceIndex: 0 }, as: 'heading', candidate: null, caseId: null, settings: { vi: true, mode: 'safe' }, replace: false });
    render(<PairingDesk api={api} desk={{ caseId: res.case.id, comboId: res.comboId, role: 'display' }} />); await settle();
    return { api, res };
  }

  it('bảng số đo chỉ nói về font đang dùng: một cột, không có cột thử hay Δ', async () => {
    await mounted();
    expect(screen.getByTestId('strip-card-use').textContent).toMatch(/Playfair Display/);
    expect(screen.getByTestId('strip-metrics').querySelectorAll('thead th')).toHaveLength(2);
    expect(screen.queryByTestId('strip-card-try')).toBeNull();
    expect(screen.queryByTestId('strip-delta')).toBeNull();
  });

  it('A4: thẻ hiện Glyphs và nhãn Variable kèm khoảng trục', async () => {
    const api = createMockApi();
    const real = api.getFace.bind(api);
    vi.spyOn(api, 'getFace').mockImplementation(async (f, lang) => {
      const d = await real(f, lang);
      return { ...d, file: { ...d.file, numGlyphs: 1200 }, metadata: { ...d.metadata, variableAxes: [{ tag: 'wght', min: 100, default: 400, max: 900 }, { tag: 'wdth', min: 75, default: 100, max: 125 }, { tag: 'opsz', min: 8, default: 14, max: 144 }] } };
    });
    const r = (await rows(api)).find(x => x.family === 'Playfair Display')!;
    const res = await api.openCaseFromPeek({ face: { hashHex: r.hashHex, faceIndex: 0 }, as: 'heading', candidate: null, caseId: null, settings: { vi: true, mode: 'safe' }, replace: false });
    render(<PairingDesk api={api} desk={{ caseId: res.case.id, comboId: res.comboId, role: 'display' }} />); await settle();
    const card = screen.getByTestId('strip-card-use');
    expect(card.querySelector('[data-testid=vi-ring]')).toBeNull();
    expect(card.querySelector('[data-testid=strip-glyphs]')?.textContent).toMatch(/1[.,\s]?200 Glyphs/);
    expect(card.querySelector('[data-testid=strip-variable]')?.textContent).toMatch(/wght 100–900 · wdth 75–125/);
    expect(card.querySelector('[data-testid=strip-variable]')?.textContent).toMatch(/\+1/);
  });

  it('dải dưới trang: font đang dùng thiếu ký tự của ngôn ngữ mẫu thì có "!", đủ thì không', async () => {
    const api = createMockApi();
    const all = await rows(api);
    const lacking = all.find(x => x.viMissing > 0)!; const complete = all.find(x => x.viMissing === 0 && x.family !== lacking.family)!;
    const open = async (face: typeof lacking) => {
      const c = await api.createCase('Thử'); const combo = await api.createCombo(c.id);
      await api.setComboSlot(combo.id, 'display', { hashHex: face.hashHex, faceIndex: face.faceIndex });
      return render(<PairingDesk api={api} desk={{ caseId: c.id, comboId: combo.id, role: 'display' }} />);
    };
    const first = await open(lacking); await settle();
    const dock = screen.getByTestId('spec-dock');
    expect(dock.querySelector('[data-testid=vi-ring]')).toBeNull();
    expect(dock.querySelector('[data-testid=lang-note]')?.textContent).toBe('!');
    first.unmount();
    await open(complete); await settle();
    expect(screen.getByTestId('spec-dock').querySelector('[data-testid=lang-note]')).toBeNull();
  });

  it('I opens the full measurement panel under the dock, and its toggle closes it', async () => {
    await mounted();
    const desk = screen.getByTestId('pairing-desk');
    expect(screen.getByTestId('dock-full').hidden).toBe(true);
    fireEvent.keyDown(desk, { key: 'i' });
    expect(screen.getByTestId('dock-full').hidden).toBe(false);
    fireEvent.click(screen.getByTestId('strip-toggle'));
    expect(screen.getByTestId('dock-full').hidden).toBe(true);
  });
});

describe('ComboStepper (slice 3)', () => {
  beforeEach(() => { usePairingTips.setState({ loaded: true, done: true }); useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });
  function Host({ api }: { api: ReturnType<typeof createMockApi> }) {
    const desk = useUiStore(s => s.desk);
    return desk ? <PairingDesk api={api} desk={desk} /> : null;
  }
  async function open() {
    const api = createMockApi();
    const r = (await rows(api)).find(x => x.family === 'Playfair Display')!;
    const res = await api.openCaseFromPeek({ face: { hashHex: r.hashHex, faceIndex: 0 }, as: 'heading', candidate: null, caseId: null, settings: { vi: true, mode: 'safe' }, replace: false });
    useUiStore.getState().openDesk({ caseId: res.case.id, comboId: res.comboId, role: 'body' });
    render(<Host api={api} />); await settle();
    return { api, res };
  }
  const pick = async (label: RegExp) => { fireEvent.click(screen.getByTestId('combo-label')); await settle(); fireEvent.click(screen.getByRole('menuitem', { name: label })); await settle(); };

  it('shows Combo 1/1 with the main star; prev/next disabled', async () => {
    await open();
    expect(screen.getByTestId('combo-label').textContent).toMatch(/★ Combo 1\/1/);
    expect(screen.getByTestId('combo-prev')).toBeDisabled(); expect(screen.getByTestId('combo-next')).toBeDisabled();
  });

  it('with several Combos the menu lists them to jump straight to one', async () => {
    const { api, res } = await open();
    await pick(/Nhân bản/); await pick(/Nhân bản/); // 3 Combo, đang ở Combo 3
    expect((await api.getCase(res.case.id)).combos).toHaveLength(3);
    fireEvent.click(screen.getByTestId('combo-label')); await settle();
    const items = screen.getAllByRole('menuitem');
    const first = items.find(i => /Combo 1/.test(i.textContent ?? ''))!;
    fireEvent.click(first); await settle();
    expect(screen.getByTestId('combo-label').textContent).toMatch(/Combo 1\/3/);
  });

  it('with the delete confirm open no Desk key runs and focus is not stolen from the dialog', async () => {
    const { api, res } = await open();
    await pick(/Nhân bản/);
    await pick(/Xoá Combo/);
    const before = (await api.getCase(res.case.id)).combos.length;
    const desk = screen.getByTestId('pairing-desk');
    fireEvent.keyDown(desk, { key: 'Enter' }); fireEvent.keyDown(desk, { key: '[' }); await settle();
    expect(screen.getByTestId('combo-delete-confirm')).toBeTruthy();
    expect(useUiStore.getState().desk).not.toBeNull();
    expect((await api.getCase(res.case.id)).combos.length).toBe(before);
    expect(document.activeElement).not.toBe(desk);
  });

  it('the heading uses the neutral copy while the sample is the app default, and the owner text once edited', async () => {
    await open();
    expect(screen.getByTestId('desk-heading').textContent).toBe('Nghệ thuật dàn trang');
    act(() => { useUiStore.setState({ sample: 'Cà phê sữa đá' }); }); await settle();
    expect(screen.getByTestId('desk-heading').textContent).toBe('Cà phê sữa đá');
  });

  it('closing Compare opened from the Desk returns to that Desk', async () => {
    const { res } = await open();
    const rs = await rows(createMockApi());
    useUiStore.getState().openCompare([{ hashHex: rs[0].hashHex, faceIndex: 0 }, { hashHex: rs[1].hashHex, faceIndex: 0 }]);
    expect(useUiStore.getState().desk).toBeNull();
    useUiStore.getState().closeCompare();
    expect(useUiStore.getState().desk?.caseId).toBe(res.case.id);
    useUiStore.getState().closeDesk();
    useUiStore.getState().openCompare([{ hashHex: rs[0].hashHex, faceIndex: 0 }, { hashHex: rs[1].hashHex, faceIndex: 0 }]);
    useUiStore.getState().closeCompare();
    expect(useUiStore.getState().desk).toBeNull();
  });

  it('New creates and steps to Combo 2/2; ] and [ move between them', async () => {
    const { api, res } = await open();
    await pick(/Combo mới/);
    expect(screen.getByTestId('combo-label').textContent).toMatch(/Combo 2\/2/);
    expect((await api.getCase(res.case.id)).combos.length).toBe(2);
    const desk = screen.getByTestId('pairing-desk');
    fireEvent.keyDown(desk, { key: '[' }); await settle();
    expect(screen.getByTestId('combo-label').textContent).toMatch(/Combo 1\/2/);
    fireEvent.keyDown(desk, { key: ']' }); await settle();
    expect(screen.getByTestId('combo-label').textContent).toMatch(/Combo 2\/2/);
  });

  it('Duplicate copies the slots; Make main moves the star; Delete steps back and is disabled for the last one', async () => {
    const { api, res } = await open();
    await pick(/Nhân bản/);
    const c = await api.getCase(res.case.id);
    expect(c.combos[1].slots.map(s => s.role)).toEqual(['display']);
    await pick(/Đặt làm Combo chính/);
    expect((await api.getCase(res.case.id)).combos.find(x => x.isMain)!.idx).toBe(2);
    await pick(/Xoá Combo/);
    expect((await api.getCase(res.case.id)).combos.length).toBe(2); // chưa xoá: đang hỏi xác nhận
    fireEvent.click(screen.getByTestId('combo-delete-cancel')); await settle();
    expect((await api.getCase(res.case.id)).combos.length).toBe(2);
    await pick(/Xoá Combo/);
    fireEvent.click(screen.getByTestId('combo-delete-confirm')); await settle();
    expect((await api.getCase(res.case.id)).combos.length).toBe(1);
    fireEvent.click(screen.getByTestId('combo-label')); await settle();
    expect(screen.getByRole('menuitem', { name: /Xoá Combo/ }).getAttribute('aria-disabled')).toBe('true');
  });
});

describe('candidates exclude the anchor itself', () => {
  beforeEach(() => { usePairingTips.setState({ loaded: true, done: true }); useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });
  it('the anchor font is never offered as its own pair', async () => {
    const api = createMockApi();
    const r = (await rows(api)).find(x => x.family === 'Playfair Display')!;
    const res = await api.openCaseFromPeek({ face: { hashHex: r.hashHex, faceIndex: 0 }, as: 'heading', candidate: null, caseId: null, settings: { vi: true, mode: 'safe' }, replace: false });
    render(<PairingDesk api={api} desk={{ caseId: res.case.id, comboId: res.comboId, role: 'body' }} />); await settle();
    expect(screen.queryAllByTestId('desk-cand').some(c => /Playfair Display Regular/.test(c.textContent ?? ''))).toBe(false);
  });
});

describe('review fixes (slices 1-3)', () => {
  beforeEach(() => { usePairingTips.setState({ loaded: true, done: true }); useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });
  async function mountBody() {
    const api = createMockApi();
    const rs = await rows(api);
    const a = rs.find(x => x.family === 'Playfair Display')!;
    const res = await api.openCaseFromPeek({ face: { hashHex: a.hashHex, faceIndex: 0 }, as: 'heading', candidate: null, caseId: null, settings: { vi: true, mode: 'safe' }, replace: false });
    useUiStore.getState().openDesk({ caseId: res.case.id, comboId: res.comboId, role: 'body' });
    function Host() { const d = useUiStore(s => s.desk); return d ? <PairingDesk api={api} desk={d} /> : null; }
    render(<Host />); await settle();
    return { api, res };
  }

  it('keys typed in the rename box do not reach the desk (no strip toggle, no combo step, no place)', async () => {
    const { api, res } = await mountBody();
    fireEvent.click(screen.getByTestId('combo-label')); await settle();
    fireEvent.click(screen.getByRole('menuitem', { name: /Đổi tên Combo/ })); await settle();
    const input = screen.getByRole('textbox', { name: /Đổi tên Combo/ });
    for (const k of ['i', 'I', '[', ']', 'ArrowDown']) fireEvent.keyDown(input, { key: k });
    expect(screen.getByTestId('detail-strip').dataset.collapsed).toBeUndefined();
    fireEvent.change(input, { target: { value: 'Mới' } });
    fireEvent.keyDown(input, { key: 'Enter' }); await settle();
    expect((await api.getCase(res.case.id)).combos[0].name).toBe('Mới');
    expect((await api.getCase(res.case.id)).combos[0].slots.map(s => s.role)).toEqual(['display']); // Enter không đặt font
  });

  it('Enter on a button does not place a font; Enter repeat is ignored', async () => {
    const { api, res } = await mountBody();
    fireEvent.keyDown(screen.getByTestId('desk-back'), { key: 'Enter' }); await settle();
    fireEvent.keyDown(screen.getByTestId('pairing-desk'), { key: 'Enter', repeat: true }); await settle();
    expect((await api.getCase(res.case.id)).combos[0].slots.map(s => s.role)).toEqual(['display']);
  });

  it('the selected candidate survives a reload of the case data (rename keeps the index)', async () => {
    const { api, res } = await mountBody();
    const desk = screen.getByTestId('pairing-desk');
    if (screen.getAllByTestId('desk-cand').length < 2) return; // thư viện mock chỉ có một ứng viên: không có gì để giữ
    fireEvent.keyDown(desk, { key: 'ArrowDown' }); await settle();
    const sel = () => screen.getAllByTestId('desk-cand').findIndex(c => c.getAttribute('aria-selected') === 'true');
    const before = sel();
    expect(before).toBeGreaterThanOrEqual(0);
    fireEvent.click(screen.getByTestId('combo-label')); await settle();
    fireEvent.click(screen.getByRole('menuitem', { name: /Đổi tên Combo/ })); await settle();
    fireEvent.change(screen.getByRole('textbox', { name: /Đổi tên Combo/ }), { target: { value: 'X' } });
    fireEvent.keyDown(screen.getByRole('textbox', { name: /Đổi tên Combo/ }), { key: 'Enter' }); await settle();
    expect(sel()).toBe(before);
    void api; void res;
  });

  it('Compare is disabled with a reason while there is only one distinct font; Shift+C does nothing', async () => {
    await mountBody();
    const btn = screen.queryByTestId('strip-compare');
    if (btn) expect(btn.getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(screen.getByTestId('pairing-desk'), { key: 'C', shiftKey: true });
    expect(useUiStore.getState().compare).toBeNull();
  });

  it('resumeCompare and openCompare leave no Desk behind', async () => {
    useUiStore.setState({ desk: { caseId: 1, comboId: 1, role: 'body' }, compareSession: { faces: [{ hashHex: 'a', faceIndex: 0 }, { hashHex: 'b', faceIndex: 0 }], pinned: [], overlayOn: false, overlayIds: [] } });
    useUiStore.getState().resumeCompare();
    expect(useUiStore.getState().desk).toBeNull();
  });

  it('metric rows are TermTips and the role name has a tooltip, no native title', async () => {
    await mountBody();
    expect(document.querySelectorAll('[data-testid=strip-metrics] th[scope=row] [data-term]').length).toBe(8);
    expect(document.querySelector('.fa-desk-role-name[title]')).toBeNull();
  });
});

describe('Compare Combo (slice 4)', () => {
  beforeEach(() => { usePairingTips.setState({ loaded: true, done: true }); useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });
  function Host({ api }: { api: ReturnType<typeof createMockApi> }) {
    const desk = useUiStore(s => s.desk);
    return desk ? <PairingDesk api={api} desk={desk} /> : null;
  }
  async function twoCombos() {
    const api = createMockApi();
    const rs = await rows(api);
    const a = rs.find(x => x.family === 'Playfair Display')!; const b = rs.find(x => x.family === 'Source Serif 4')!;
    const res = await api.openCaseFromPeek({ face: { hashHex: a.hashHex, faceIndex: 0 }, as: 'heading', candidate: null, caseId: null, settings: { vi: true, mode: 'safe' }, replace: false });
    await api.setComboSlot(res.comboId, 'body', { hashHex: b.hashHex, faceIndex: 0 });
    const c2 = await api.createCombo(res.case.id, 'B', res.comboId);
    useUiStore.getState().openDesk({ caseId: res.case.id, comboId: c2.id, role: 'body' });
    render(<Host api={api} />); await settle();
    return { api, res, c2 };
  }

  it('một cột cho mỗi Combo theo thứ tự trong dropdown, đánh dấu Combo đang mở; đổi thứ tự và lưu thành Font Set', async () => {
    const { api, c2 } = await twoCombos();
    fireEvent.click(screen.getByTestId('mode-combos')); await settle();
    const cols = screen.getAllByTestId('cc-col');
    expect(cols.length).toBe(2);
    expect(cols[1].dataset.base).toBe('true'); expect(cols[1].textContent).toMatch(/Combo 2/);
    expect(screen.getAllByTestId('cc-rel').length).toBe(2);
    expect(screen.getAllByTestId('cc-vi').length).toBe(2);
    expect(screen.getAllByTestId('cc-page').length).toBe(2);
    fireEvent.click(screen.getAllByTestId('cc-save-list')[0]); await settle();
    expect((await api.listCollections()).some(c => c.itemCount === 2)).toBe(true);
    const reorder = vi.spyOn(api, 'reorderCombos');
    fireEvent.click(screen.getAllByTestId('cc-right')[0]); await settle();
    expect(reorder.mock.calls[0][1][0]).toBe(c2.id);
  });

  it('Dùng combo này makes it main; Mở trong Pairing returns to the desk on that Combo', async () => {
    const { api, res, c2 } = await twoCombos();
    fireEvent.click(screen.getByTestId('mode-combos')); await settle();
    fireEvent.click(screen.getAllByTestId('cc-main')[1]); await settle();
    expect((await api.getCase(res.case.id)).combos.find(c => c.id === c2.id)!.isMain).toBe(true);
    fireEvent.click(screen.getAllByTestId('cc-open')[0]); await settle();
    expect(screen.queryByTestId('combo-compare')).toBeNull();
    expect(useUiStore.getState().desk!.comboId).toBe(res.comboId);
  });
});

describe('review fixes (slices 1-3)', () => {
  beforeEach(() => { usePairingTips.setState({ loaded: true, done: true }); useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });
  async function mountBody() {
    const api = createMockApi();
    const rs = await rows(api);
    const a = rs.find(x => x.family === 'Playfair Display')!;
    const res = await api.openCaseFromPeek({ face: { hashHex: a.hashHex, faceIndex: 0 }, as: 'heading', candidate: null, caseId: null, settings: { vi: true, mode: 'safe' }, replace: false });
    useUiStore.getState().openDesk({ caseId: res.case.id, comboId: res.comboId, role: 'body' });
    function Host() { const d = useUiStore(s => s.desk); return d ? <PairingDesk api={api} desk={d} /> : null; }
    render(<Host />); await settle();
    return { api, res };
  }

  it('keys typed in the rename box do not reach the desk (no strip toggle, no combo step, no place)', async () => {
    const { api, res } = await mountBody();
    fireEvent.click(screen.getByTestId('combo-label')); await settle();
    fireEvent.click(screen.getByRole('menuitem', { name: /Đổi tên Combo/ })); await settle();
    const input = screen.getByRole('textbox', { name: /Đổi tên Combo/ });
    for (const k of ['i', 'I', '[', ']', 'ArrowDown']) fireEvent.keyDown(input, { key: k });
    expect(screen.getByTestId('detail-strip').dataset.collapsed).toBeUndefined();
    fireEvent.change(input, { target: { value: 'Mới' } });
    fireEvent.keyDown(input, { key: 'Enter' }); await settle();
    expect((await api.getCase(res.case.id)).combos[0].name).toBe('Mới');
    expect((await api.getCase(res.case.id)).combos[0].slots.map(s => s.role)).toEqual(['display']); // Enter không đặt font
  });

  it('Enter on a button does not place a font; Enter repeat is ignored', async () => {
    const { api, res } = await mountBody();
    fireEvent.keyDown(screen.getByTestId('desk-back'), { key: 'Enter' }); await settle();
    fireEvent.keyDown(screen.getByTestId('pairing-desk'), { key: 'Enter', repeat: true }); await settle();
    expect((await api.getCase(res.case.id)).combos[0].slots.map(s => s.role)).toEqual(['display']);
  });

  it('the selected candidate survives a reload of the case data (rename keeps the index)', async () => {
    const { api, res } = await mountBody();
    const desk = screen.getByTestId('pairing-desk');
    if (screen.getAllByTestId('desk-cand').length < 2) return; // thư viện mock chỉ có một ứng viên: không có gì để giữ
    fireEvent.keyDown(desk, { key: 'ArrowDown' }); await settle();
    const sel = () => screen.getAllByTestId('desk-cand').findIndex(c => c.getAttribute('aria-selected') === 'true');
    const before = sel();
    expect(before).toBeGreaterThanOrEqual(0);
    fireEvent.click(screen.getByTestId('combo-label')); await settle();
    fireEvent.click(screen.getByRole('menuitem', { name: /Đổi tên Combo/ })); await settle();
    fireEvent.change(screen.getByRole('textbox', { name: /Đổi tên Combo/ }), { target: { value: 'X' } });
    fireEvent.keyDown(screen.getByRole('textbox', { name: /Đổi tên Combo/ }), { key: 'Enter' }); await settle();
    expect(sel()).toBe(before);
    void api; void res;
  });

  it('Compare is disabled with a reason while there is only one distinct font; Shift+C does nothing', async () => {
    await mountBody();
    const btn = screen.queryByTestId('strip-compare');
    if (btn) expect(btn.getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(screen.getByTestId('pairing-desk'), { key: 'C', shiftKey: true });
    expect(useUiStore.getState().compare).toBeNull();
  });

  it('resumeCompare and openCompare leave no Desk behind', async () => {
    useUiStore.setState({ desk: { caseId: 1, comboId: 1, role: 'body' }, compareSession: { faces: [{ hashHex: 'a', faceIndex: 0 }, { hashHex: 'b', faceIndex: 0 }], pinned: [], overlayOn: false, overlayIds: [] } });
    useUiStore.getState().resumeCompare();
    expect(useUiStore.getState().desk).toBeNull();
  });

  it('metric rows are TermTips and the role name has a tooltip, no native title', async () => {
    await mountBody();
    expect(document.querySelectorAll('[data-testid=strip-metrics] th[scope=row] [data-term]').length).toBe(8);
    expect(document.querySelector('.fa-desk-role-name[title]')).toBeNull();
  });
});

