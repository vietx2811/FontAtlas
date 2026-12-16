import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import type { Api } from '../../../api';
import { useUiStore } from '../../../store/ui';
import { useFamilySelection } from '../../../store/familySelection';
import { useSelectionStore } from '../../../store/selection';
import { FaceActionsProvider } from '../../faces/FaceActions';
import { Library } from '../Library';

const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const initial = useUiStore.getState();

/** Lọc rồi truy vấn họ lỗi: không được giữ thẻ của truy vấn trước như thể bộ lọc đã chạy; hết mờ, báo lỗi nhỏ + thử lại. */
describe('FamilyGrid: truy vấn đổi bộ lọc bị lỗi', () => {
  beforeEach(() => { useUiStore.setState(initial, true); useFamilySelection.getState().clear(); useSelectionStore.getState().clear(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });

  it('bỏ thẻ cũ, hết mờ, hiện lỗi kèm nút thử lại; thử lại thành công thì có thẻ', async () => {
    const base = createMockApi();
    let fail = false;
    const api: Api = { ...base, queryFamilies: q => (fail ? Promise.reject(new Error('boom')) : base.queryFamilies(q)) };
    render(<FaceActionsProvider api={api}><Library api={api} width={1300} height={800} /></FaceActionsProvider>);
    await settle();
    act(() => useUiStore.getState().setGroupByFamily(true)); await settle();
    expect(screen.getAllByTestId('family-card').length).toBeGreaterThan(0);

    fail = true;
    act(() => useUiStore.getState().setFilters({ italic: true })); await settle();
    await act(async () => { await new Promise(r => setTimeout(r, 200)); });
    expect(screen.queryAllByTestId('family-card')).toHaveLength(0); // không giữ thẻ cũ như thể lọc đã chạy
    expect(screen.getByTestId('family-grid').getAttribute('data-pending')).toBeNull(); // hết mờ
    expect(screen.getByTestId('grid-error')).toBeTruthy();

    fail = false;
    fireEvent.click(screen.getByTestId('grid-error-retry')); await settle();
    expect(screen.queryByTestId('grid-error')).toBeNull();
    expect(screen.getAllByTestId('family-card').length).toBeGreaterThan(0);
  });

  it('họ chưa đo bị bộ lọc đo loại: icon + số ở Library (không chữ dài); không có thì không hiện', async () => {
    const base = createMockApi();
    let excluded = 7;
    const api: Api = { ...base, queryFamilies: async q => ({ ...(await base.queryFamilies(q)), excludedUnmeasured: excluded }) };
    render(<FaceActionsProvider api={api}><Library api={api} width={1300} height={800} /></FaceActionsProvider>);
    await settle();
    act(() => useUiStore.getState().setGroupByFamily(true)); await settle();
    expect(screen.getByTestId('lib-excluded').textContent).toContain('7');
    excluded = 0;
    act(() => useUiStore.getState().setFilters({ italic: true })); await settle();
    expect(screen.queryByTestId('lib-excluded')).toBeNull();
  });
});
