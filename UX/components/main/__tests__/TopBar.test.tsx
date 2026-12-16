import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useUiStore } from '../../../store/ui';
import { SEARCH_DEBOUNCE_MS, SearchField } from '../SearchField';
import { TopBar } from '../TopBar';
import { Library } from '../Library';
import { tipOf } from '../../../test/tip';

const initial = useUiStore.getState();
const search = () => screen.getByRole('textbox', { name: 'Tìm font' }) as HTMLInputElement;

describe('SearchField', () => {
  beforeEach(() => { useUiStore.setState(initial, true); vi.useFakeTimers(); });
  afterEach(() => vi.useRealTimers());

  it('debounces typing by one short wait before updating the query', () => {
    expect(SEARCH_DEBOUNCE_MS).toBe(150);
    render(<SearchField />);
    fireEvent.change(search(), { target: { value: 'pho' } });
    act(() => { vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1); });
    expect(useUiStore.getState().query).toBe('');
    act(() => { vi.advanceTimersByTime(2); });
    expect(useUiStore.getState().query).toBe('pho');
  });

  it('only the last keystroke in a burst reaches the store', () => {
    render(<SearchField />);
    for (const v of ['r', 'ro', 'rob']) { fireEvent.change(search(), { target: { value: v } }); act(() => { vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 8); }); }
    act(() => { vi.advanceTimersByTime(200); });
    expect(useUiStore.getState().query).toBe('rob');
  });

  it('chữ quay lại đúng như cũ trước khi hết chờ thì không đặt lại truy vấn', () => {
    render(<SearchField />);
    const scope = { name: 'Roboto' } as never;
    act(() => useUiStore.setState({ familyScope: scope }));
    fireEvent.change(search(), { target: { value: 'x' } });
    fireEvent.change(search(), { target: { value: '' } });
    act(() => { vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 1); });
    expect(useUiStore.getState().familyScope).toBe(scope); // setQuery sẽ xoá phạm vi họ
  });

  it('⌘K and Ctrl+K focus and select the field from anywhere', () => {
    render(<SearchField />);
    fireEvent.change(search(), { target: { value: 'abc' } });
    fireEvent.keyDown(document.body, { key: 'k', metaKey: true });
    expect(document.activeElement).toBe(search());
    (document.activeElement as HTMLInputElement).blur();
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    expect(document.activeElement).toBe(search());
  });

  it('Esc clears immediately while focused, the clear button too', () => {
    render(<SearchField />);
    act(() => useUiStore.getState().setQuery('abc'));
    expect(search().value).toBe('abc'); // đồng bộ từ store
    search().focus();
    fireEvent.keyDown(search(), { key: 'Escape' });
    expect(search().value).toBe('');
    expect(useUiStore.getState().query).toBe('');
    fireEvent.change(search(), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xoá tìm kiếm' }));
    expect(search().value).toBe('');
    expect(useUiStore.getState().query).toBe('');
  });

  it('shows the clear button only while there is text, otherwise the ⌘F hint', () => {
    render(<SearchField />);
    expect(screen.queryByRole('button', { name: 'Xoá tìm kiếm' })).toBeNull();
    expect(screen.getByText('⌘F')).toBeTruthy();
    fireEvent.change(search(), { target: { value: 'a' } });
    expect(screen.getByRole('button', { name: 'Xoá tìm kiếm' })).toBeTruthy();
    expect(screen.queryByText('⌘F')).toBeNull();
  });
});

describe('TopBar', () => {
  beforeEach(() => useUiStore.setState(initial, true));
  const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

  it('search is for fonts only: short placeholder', () => {
    render(<SearchField />);
    expect(screen.getByPlaceholderText('Tìm font')).toBeTruthy();
  });

  it('focusing the search field warms the family card cache', async () => {
    const api = createMockApi();
    const warm = vi.spyOn(api, 'queryFamilies');
    render(<TopBar api={api} />);
    await settle();
    warm.mockClear();
    fireEvent.focus(search());
    expect(warm).toHaveBeenCalledWith({ sources: ['library'], limit: 1 });
  });

  it('has no Vietnamese header toggle (it lives under Language); layout control writes to the store', async () => {
    render(<TopBar api={createMockApi()} />);
    await settle();
    expect(screen.queryByRole('button', { name: /Ặ vi/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Danh sách' }));
    expect(useUiStore.getState().layout).toBe('list');
    expect(screen.getByRole('button', { name: 'Lưới' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('shows a Library › family breadcrumb whose back button leaves the family and keeps the filters', async () => {
    const api = createMockApi();
    const styles = await api.getFamilyStyles('Be Vietnam Pro');
    useUiStore.getState().setFilters({ italic: true }); useUiStore.getState().setViOnly(true);
    useUiStore.getState().openFamily({ name: 'Be Vietnam Pro', faces: styles.map(s => s.face) });
    render(<TopBar api={api} />); await settle();
    const chip = screen.getByRole('button', { name: 'Bỏ phạm vi family Be Vietnam Pro' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Be Vietnam Pro');
    expect(chip.textContent).toBe('Thư viện');
    expect(await tipOf(chip)).toBe('9/18 kiểu · có lọc — bấm để bỏ phạm vi family');
    fireEvent.click(chip);
    expect(useUiStore.getState().familyScope).toBeNull();
    expect(useUiStore.getState().filters).toEqual({ italic: true, vi: 'full' });
    expect(useUiStore.getState().viOnly).toBe(true);
  });

  it('shows the view title with a count that follows the filters', async () => {
    const api = createMockApi();
    render(<TopBar api={api} />);
    await settle();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Tất cả');
    const total = Number(screen.getByTestId('view-count').textContent);
    expect(total).toBeGreaterThan(10);
    act(() => useUiStore.getState().setViOnly(true)); await settle();
    expect(Number(screen.getByTestId('view-count').textContent)).toBeLessThan(total);
    act(() => useUiStore.getState().setView('src:2')); await settle();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Dự án khách');
    act(() => useUiStore.getState().setView('active')); await settle();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Đang bật');
    expect(screen.getByTestId('view-count').textContent).toBe('0'); // chưa có font nào đang bật
  });
});

describe('TopBar: tổng số lấy từ lưới', () => {
  beforeEach(() => useUiStore.setState(initial, true));

  it('đang hiện lưới face: đổi chữ tìm không gọi thêm queryFaces chỉ để đếm', async () => {
    const api = createMockApi();
    const spy = vi.spyOn(api, 'queryFaces');
    render(<><TopBar api={api} /><Library api={api} width={1300} height={800} /></>);
    const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
    await settle();
    const all = screen.getByTestId('view-count').textContent;
    spy.mockClear();
    act(() => useUiStore.getState().setQuery('Roboto')); await settle();
    expect(spy.mock.calls.filter(c => c[0].limit === 1)).toHaveLength(0);
    const hit = (await api.queryFaces({ text: 'Roboto' })).total;
    expect(screen.getByTestId('view-count').textContent).toBe(String(hit));
    expect(String(hit)).not.toBe(all);
  });
});
