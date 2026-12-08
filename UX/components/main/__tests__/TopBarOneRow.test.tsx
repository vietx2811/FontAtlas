import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useFilterBar } from '../../../store/filterBar';
import { useUiStore } from '../../../store/ui';
import { TopBar } from '../TopBar';

const initial = useUiStore.getState();
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const input = () => screen.getByRole('textbox', { name: /Tìm font|Search fonts/ });
const q = (s: string) => document.querySelector<HTMLElement>(s);
const btn = (g: string) => q(`[data-group="${g}"]`)!;
const set = (f: object) => act(() => { useUiStore.getState().setFilters(f); });

/** jsdom không có layout: cấp bề rộng cho thanh lọc (`.fa-fgroups`) và các nút. */
let bar = 1000;
function layout() {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('fa-fgroups') ? bar : 0; });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('fa-fg-btn') ? 80 : this.classList.contains('fa-fg-cleartext') ? 70 : this.classList.contains('fa-fg-clear') ? (this.dataset.icon === 'true' ? 26 : 96) : 0;
  });
}
const mount = async () => { const r = render(<TopBar api={createMockApi()} />); await settle(); return r; };

describe('Top Bar một hàng', () => {
  beforeEach(() => { bar = 1000; localStorage.clear(); useUiStore.setState(initial, true); useFilterBar.setState({ group: null, pins: [], dropped: null }); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('thứ tự: tiêu đề, nhóm lọc, ô tìm, View, lưới/danh sách', async () => {
    await mount();
    const order = ['.fa-ttl', '.fa-fgroups', '.fa-search', '[data-testid=view-open]', '.fa-seg'].map(s => q(`header.fa-topbar ${s}`)!);
    order.slice(1).forEach((el, i) => expect(order[i]!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
  });

  it('⌘F và ⌘K đưa con trỏ vào ô tìm; ⌥⌘F vẫn mở nhóm lọc; Esc ở ô trống thì rời ô', async () => {
    await mount();
    for (const key of ['f', 'k']) {
      fireEvent.keyDown(document, { key, metaKey: true, ctrlKey: true });
      expect(document.activeElement).toBe(input());
      fireEvent.keyDown(input(), { key: 'Escape' });
      expect(document.activeElement).not.toBe(input());
    }
    fireEvent.keyDown(document, { key: 'f', code: 'KeyF', metaKey: true, ctrlKey: true, altKey: true });
    expect(document.activeElement).not.toBe(input());
    expect(useFilterBar.getState().group).toBe('category');
  });

  it('ô tìm báo có chữ qua data-has (CSS chỉ thu thành icon khi trống và không focus)', async () => {
    await mount();
    const field = () => q('.fa-search')!;
    expect(field().dataset.has).toBe('false');
    fireEvent.change(input(), { target: { value: 'ro' } });
    expect(field().dataset.has).toBe('true');
  });

  it('ô trống mở/thu theo data-open: ⌘F mở kể cả khi sự kiện focus không bắn, Esc thu, đổi cửa sổ không thu', async () => {
    await mount();
    const field = () => q('.fa-search')!;
    expect(field().dataset.open).toBe('false');
    fireEvent.keyDown(document, { key: 'f', metaKey: true, ctrlKey: true });
    expect(field().dataset.open).toBe('true');
    fireEvent.blur(input()); // đổi app: ô vẫn là activeElement
    expect(field().dataset.open).toBe('true');
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(field().dataset.open).toBe('false');
  });

  it('thiếu chỗ: Xoá tất cả thành ×, bộ lọc ghim vào "» n" và mở được từ đó', async () => {
    layout();
    useFilterBar.setState({ pins: ['format', 'styles'] });
    bar = 470;
    await mount();
    set({ classes: ['serif'] });
    await settle();
    expect(q('.fa-fg-clear')!.dataset.icon).toBe('true');
    expect(btn('pin:styles').closest('[data-out]')).toBeTruthy();
    expect(btn('category').closest('[data-out]')).toBeNull();
    expect(btn('overflow').textContent).toContain('»');
    fireEvent.click(btn('overflow'));
    fireEvent.click(screen.getByTestId('overflow-pin:styles'));
    await settle();
    expect(useFilterBar.getState().group).toBe('pin:styles');
    expect(screen.getByTestId('group-popover').dataset.type).toBe('pin:styles');
  });

  it('thiếu hơn nữa: bốn nhóm gộp thành một nút ghi số bộ lọc đang bật', async () => {
    layout();
    bar = 200;
    await mount();
    set({ classes: ['serif'], italic: true });
    await settle();
    expect(btn('category').closest('[data-out]')).toBeTruthy();
    expect(btn('overflow').textContent).toMatch(/(Bộ lọc|Filters)2/);
    fireEvent.click(btn('overflow'));
    fireEvent.click(screen.getByTestId('overflow-language'));
    await settle();
    expect(screen.getByTestId('group-popover').dataset.type).toBe('language');
    expect(screen.queryByTestId('overflow-menu')).toBeNull();
  });
});
