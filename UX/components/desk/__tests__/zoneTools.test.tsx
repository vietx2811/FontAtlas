import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useNoticeStore } from '../../../store/notices';
import { usePairingTips } from '../../../store/pairingTips';
import { useUiStore } from '../../../store/ui';
import { PairingDesk } from '../PairingDesk';

const initial = useUiStore.getState();
const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

const mount = async () => {
  const api = createMockApi();
  const face = (await api.queryFaces({ limit: 200 })).items.find(r => r.family === 'Be Vietnam Pro' && r.subfamily === 'Regular')!;
  const res = await api.openCaseFromPeek({ face: { hashHex: face.hashHex, faceIndex: face.faceIndex }, as: 'body', candidate: null, caseId: null, settings: { vi: true, mode: 'safe' }, replace: false });
  render(<PairingDesk api={api} desk={{ caseId: res.case.id, comboId: res.comboId, role: 'heading' }} />); await settle();
  const zone = () => screen.getAllByTestId('desk-prev-role').find(li => li.dataset.role === 'body')!;
  const slot = async () => (await api.getCase(res.case.id)).combos.find(c => c.id === res.comboId)!.slots.find(s => s.role === 'body')!;
  return { api, zone, slot };
};

describe('canvas: nhãn nổi trên khối chữ', () => {
  beforeEach(() => { usePairingTips.setState({ loaded: true, done: true }); useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });
  afterEach(cleanup);

  it('vai và tên font nằm trong nhãn nổi; bấm vào khối chữ là chọn vai đó', async () => {
    const { zone } = await mount();
    expect(zone().querySelector('.fa-zone-tag [data-testid=desk-role]')).toBeTruthy();
    expect(zone().dataset.selected).not.toBe('true');
    fireEvent.focusIn(within(zone()).getByTestId('desk-body')); await settle();
    expect(useUiStore.getState().desk?.role).toBe('body');
  });

  it('đổi font ngay tại khối bằng menu kiểu chữ, có Hoàn tác', async () => {
    const { zone, slot } = await mount();
    const before = (await slot()).key;
    fireEvent.click(within(zone()).getByTestId('zone-font')); await settle();
    const bold = screen.getAllByRole('menuitem').find(b => b.textContent?.trim() === 'Bold')!;
    fireEvent.click(bold); await settle();
    expect((await slot()).key).not.toEqual(before);
    const n = useNoticeStore.getState().notices.at(-1)!;
    expect(n.action?.label).toBe('Hoàn tác');
    await act(async () => { n.action!.run(); }); await settle();
    expect((await slot()).key).toEqual(before);
  });

  it('cỡ chữ của vai: gõ rồi Enter là lưu cùng slot, ngoài khoảng thì kẹp lại', async () => {
    const { zone, slot } = await mount();
    const input = within(zone()).getByTestId('zone-size') as HTMLInputElement;
    expect(input.value).toBe('18');
    fireEvent.change(input, { target: { value: '999' } }); fireEvent.keyDown(input, { key: 'Enter' }); await settle();
    expect((await slot()).style).toMatchObject({ size: 200 });
    expect(within(zone()).getByTestId('desk-body').style.fontSize).toBe('200px');
  });

  it('số đo chỉ hiện khi bấm ⓘ, Esc đóng', async () => {
    const { zone } = await mount();
    expect(within(zone()).queryByTestId('zone-metrics')).toBeNull();
    fireEvent.click(within(zone()).getByTestId('zone-info')); await settle();
    expect(within(zone()).getByTestId('zone-metrics')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' }); await settle();
    expect(within(zone()).queryByTestId('zone-metrics')).toBeNull();
  });
});
