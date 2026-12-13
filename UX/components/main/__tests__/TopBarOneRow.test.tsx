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

/** jsdom không có layout: cấp bề rộng cho khung công cụ (`.fa-tools`: ô tìm + thanh lọc) và các nút. */
let bar = 1000;
function layout() {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('fa-tools') ? bar : 0; });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('fa-fg-btn') ? (this.closest('.fa-tools[data-compact]') && !this.dataset.pin ? 40 : 80) : this.classList.contains('fa-fg-label') ? 35 : this.classList.contains('fa-fg-cleartext') ? 70 : this.classList.contains('fa-fg-clear') ? (this.dataset.icon === 'true' ? 26 : 96) : 0;
  });
}
const mount = async () => { const r = render(<TopBar api={createMockApi()} />); await settle(); return r; };

describe('Top Bar một hàng', () => {
  beforeEach(() => { bar = 1000; localStorage.clear(); useUiStore.setState(initial, true); useFilterBar.setState({ group: null, pins: [], dropped: null }); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('thứ tự: tiêu đề, rồi cụm phải gồm ô tìm, nhóm lọc, vạch, View, lưới/danh sách', async () => {
    await mount();
    const order = ['.fa-ttl', '.fa-search', '.fa-fgroups', '.fa-tools-sep', '[data-testid=view-open]', '.fa-seg'].map(s => q(`header.fa-topbar ${s}`)!);
    expect(q('.fa-tools > .fa-search')).toBeTruthy();
    expect(q('.fa-tools > .fa-fgroups')).toBeTruthy();
    order.slice(1).forEach((el, i) => expect(order[i]!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
  });

  it('nút mắt và lưới/danh sách cùng một nhóm "Hiển thị" ở mép phải; lưới/danh sách vẫn là segmented', async () => {
    await mount();
    const group = q('header.fa-topbar > .fa-display')!;
    expect(group.getAttribute('role')).toBe('group');
    expect(group.getAttribute('aria-label')).toBe('Hiển thị');
    expect(group.querySelector('[data-testid=view-open]')).toBeTruthy();
    expect(group.querySelector('.fa-seg')?.querySelectorAll('button')).toHaveLength(2);
    expect(q('header.fa-topbar > .fa-tools-sep')!.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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

  it('nút nhóm lọc có icon và chữ, ô tìm trống có nhãn "Tìm"', async () => {
    await mount();
    for (const g of ['category', 'properties', 'language', 'more']) {
      expect(btn(g).querySelector('svg')).toBeTruthy();
      expect(btn(g).querySelector('.fa-fg-label')!.textContent).not.toBe('');
      expect(btn(g).getAttribute('aria-label')).toBeNull();
    }
    expect(q('.fa-search-label')!.textContent).toMatch(/^(Tìm|Search)$/);
  });

  it('hẹp thì nút nhóm chỉ còn icon (tên giữ ở aria-label), rộng lại thì chữ trở về', async () => {
    layout();
    bar = 300; // 6×80+5×6 = 510 không vừa; 6×40+30 = 270 vừa (5 nhóm + Google tags, nên cần hơn 260 cũ)
    const r = await mount();
    expect(q('.fa-tools')!.dataset.compact).toBe('true');
    expect(btn('category').closest('[data-out]')).toBeNull();
    expect(btn('category').getAttribute('aria-label')).toMatch(/Category|Phân loại|Loại/);
    bar = 1000;
    r.rerender(<TopBar api={createMockApi()} />);
    await settle();
    expect(q('.fa-tools')!.dataset.compact).toBeUndefined();
  });

  it('thiếu chỗ: Xoá tất cả thành ×, bộ lọc ghim vào "» n" và mở được từ đó', async () => {
    layout();
    useFilterBar.setState({ pins: ['format', 'styles'] });
    bar = 370;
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
    bar = 100;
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

  /** Bề rộng đo được trên app thật (VI, cửa sổ 1440px, panel chi tiết mở). */
  function realLayout() {
    const W: Record<string, number> = { category: 77, properties: 86, anatomy: 79, language: 81, google: 105, more: 59, 'pin:format': 75, 'pin:styles': 107 };
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('fa-tools') ? bar : 0; });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('fa-fg-btn')) return this.dataset.shrunk ? 26 : W[this.dataset.group!] ?? 0;
      // nhãn + 5px khe = phần dôi của nút đầy đủ so với dạng icon
      if (this.classList.contains('fa-fg-label')) return this.closest('[data-group="google"]') ? 74 : 35;
      if (this.classList.contains('fa-search')) return 30;
      return 0;
    });
  }

  it('1440px, panel chi tiết mở: Google tags thu còn icon nên chỉ dồn 1 bộ lọc ghim như trước khi có nút này', async () => {
    realLayout();
    useFilterBar.setState({ pins: ['format', 'styles'] });
    bar = 632;
    await mount();
    expect(btn('overflow').textContent).toBe('» 1');
    expect(btn('google').dataset.shrunk).toBe('true');
    expect(btn('google').getAttribute('aria-label')).toBe('Google tags');
    expect(btn('google').getAttribute('title')).toBe('Lọc theo tag Google Fonts');
    set({ gfTags: ['/Expressive/Calm'] });
    await settle();
    expect(btn('google').getAttribute('aria-label')).toBe('Google tags 1');
    expect(btn('google').querySelector('.fa-fg-n')!.textContent).toBe('1');
  });

  it('đủ chỗ thì Google tags giữ cả icon và chữ', async () => {
    realLayout();
    useFilterBar.setState({ pins: ['format', 'styles'] });
    bar = 900;
    await mount();
    expect(btn('google').dataset.shrunk).toBeUndefined();
    expect(btn('google').getAttribute('aria-label')).toBeNull();
  });

});
