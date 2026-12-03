import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import type { Api } from '../../../api';
import { useUiStore } from '../../../store/ui';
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
  fireEvent.click(screen.getByRole('button', { name: 'Theo họ' }));
  await settle();
  return api;
}

describe('Library: chế độ Theo họ', () => {
  beforeEach(() => useUiStore.setState(initial, true));

  it('mỗi họ một thẻ; bấm thẻ mở các face của họ; bỏ phạm vi họ thì về lại thẻ', async () => {
    const api = createMockApi();
    const total = (await api.queryFamilies({ sources: ['library'] })).total;
    await mount(api);
    expect(useUiStore.getState().layout).toBe('family');
    expect(cards().length).toBeGreaterThan(1);
    expect(cards().length).toBeLessThanOrEqual(total);
    const name = cards()[0].getAttribute('aria-label')!;
    fireEvent.click(cards()[0]);
    await settle();
    expect(useUiStore.getState().familyScope?.name).toBe(name);
    expect(screen.queryByTestId('family-grid')).toBeNull();
    expect(screen.getAllByRole('gridcell').length).toBeGreaterThan(0);
    act(() => useUiStore.getState().setView('all'));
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
});
