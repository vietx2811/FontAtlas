import { readFileSync } from 'node:fs';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTICE_TTL_MS, NoticeStack } from '../NoticeStack';
import { createNoticeStore } from '../../store/notices';

/** Sonner dựng và gỡ toast ở nhịp sau (setTimeout/rAF). */
// Chạy làm nhiều nhịp: gỡ toast là chuỗi rAF → effect → timer, mỗi mắt cần một lượt render.
const tick = (ms = 50) => { for (let i = 0; i < 4; i++) act(() => { vi.advanceTimersByTime(ms / 4); }); act(() => { vi.advanceTimersByTime(250); }); };
const toasts = () => [...document.querySelectorAll<HTMLElement>('[data-sonner-toast]')].filter(el => el.dataset.removed !== 'true');

describe('NoticeStack', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('thông báo info tự ẩn sau TTL kể từ lúc nó xuất hiện, dù có thông báo khác đến sau; lỗi ở lại', () => {
    const store = createNoticeStore();
    render(<NoticeStack store={store} />);
    act(() => { store.getState().push({ kind: 'info', text: 'một' }); store.getState().push({ kind: 'error', text: 'lỗi' }); });
    tick();
    act(() => { vi.advanceTimersByTime(NOTICE_TTL_MS - 1000); });
    act(() => { store.getState().push({ kind: 'info', text: 'hai' }); }); // không được làm lại đồng hồ của "một"
    tick(1500);
    expect(screen.queryByText('một')).toBeNull();
    expect(screen.getByText('hai')).toBeTruthy();
    expect(screen.getByText('lỗi')).toBeTruthy();
    tick(NOTICE_TTL_MS + 500);
    expect(screen.queryByText('hai')).toBeNull();
    expect(store.getState().notices.map(n => n.text)).toEqual(['lỗi']);
    expect(screen.getByText('lỗi')).toBeTruthy();
  });

  it('toast đứng giữa-dưới, theo biến vị trí của vùng nội dung (không che nút "Aa" ở góc phải)', () => {
    const store = createNoticeStore();
    render(<NoticeStack store={store} />);
    act(() => { store.getState().push({ kind: 'info', text: 'Đã hoàn tác' }); });
    tick();
    const box = document.querySelector('ol.fa-notices') as HTMLElement;
    expect([box.dataset.yPosition, box.dataset.xPosition]).toEqual(['bottom', 'center']);
    expect(box.style.getPropertyValue('--offset-bottom')).toBe('var(--toast-bottom, 16px)');
  });

  it('chi tiết phụ là dấu "!" có aria-label, không thêm chữ vào dòng chính', () => {
    const store = createNoticeStore();
    render(<NoticeStack store={store} />);
    act(() => { store.getState().push({ kind: 'info', text: 'Đã bật 3 font', detail: 'App gắn với Case vừa mở' }); });
    tick();
    expect(screen.getByRole('status').textContent).toBe('Đã bật 3 font!×');
    expect(screen.getByTestId('notice-detail').getAttribute('aria-label')).toBe('App gắn với Case vừa mở');
  });

  it('dấu "!" trong toast giữ tròn: chỉ phần chữ được giãn, dấu có cỡ cố định', () => {
    const store = createNoticeStore();
    render(<NoticeStack store={store} />);
    act(() => { store.getState().push({ kind: 'error', text: 'Chép không xong', detail: 'đường dẫn' }); });
    tick();
    expect(screen.getByText('Chép không xong').className).toBe('fa-toast-text');
    const css = readFileSync('components/sidebar/sidebar.css', 'utf8');
    expect(css).not.toMatch(/\.fa-toast span\b/); // từng kéo dấu "!" thành viên dẹt rộng gần cả toast
    expect(css).toMatch(/\.fa-toast \.fa-note \{[^}]*flex: none;[^}]*width: 16px;[^}]*height: 16px/);
  });

  it('khung hình ngừng chạy (cửa sổ ẩn) rồi chạy lại: không dồn toast, chỉ dựng những cái còn trong store', () => {
    const store = createNoticeStore();
    render(<NoticeStack store={store} />);
    act(() => { store.getState().push({ kind: 'error', text: 'trước khi ẩn' }); });
    tick();
    const queue = new Map<number, FrameRequestCallback>(); let id = 0;
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { queue.set(++id, cb); return id; });
    const caf = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(i => { queue.delete(i); });
    for (let i = 0; i < 34; i++) {
      let n = 0;
      act(() => { n = store.getState().push({ kind: 'info', text: `ẩn ${i}` }); });
      tick();
      act(() => { store.getState().dismiss(n); });
      tick();
    }
    act(() => { store.getState().push({ kind: 'info', text: 'còn lại' }); });
    tick();
    expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(1); // chỉ cái đã dựng từ trước
    raf.mockRestore(); caf.mockRestore();
    for (let round = 0; round < 4 && queue.size; round++) { const run = [...queue.values()]; queue.clear(); act(() => { run.forEach(cb => cb(0)); }); tick(); }
    expect(toasts().map(e => e.querySelector('.fa-toast-text')!.textContent).sort()).toEqual(['còn lại', 'trước khi ẩn']);
    expect(document.querySelectorAll('[data-sonner-toast]').length).toBeLessThanOrEqual(2);
  });

  it('thông báo cùng key thay cái cũ; dismissKey gỡ cả nhóm', () => {
    const store = createNoticeStore();
    store.getState().push({ kind: 'info', text: 'a', key: 'k' });
    store.getState().push({ kind: 'info', text: 'b', key: 'k' });
    expect(store.getState().notices.map(n => n.text)).toEqual(['b']);
    store.getState().dismissKey('k');
    expect(store.getState().notices).toEqual([]);
  });

  it('cùng key (một việc): cập nhật tại chỗ, không thêm toast; đồng hồ tính lại từ lúc cập nhật; thành lỗi thì ở lại', () => {
    const store = createNoticeStore();
    render(<NoticeStack store={store} />);
    act(() => { store.getState().push({ kind: 'info', key: 'job', text: 'Đang tải 1/3' }); });
    tick();
    const node = toasts()[0]!;
    tick(NOTICE_TTL_MS - 1000);
    act(() => { store.getState().push({ kind: 'info', key: 'job', text: 'Đang tải 2/3' }); });
    tick();
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]).toBe(node);
    expect(node.textContent).toContain('2/3');
    tick(NOTICE_TTL_MS - 1000);
    expect(screen.getByText('Đang tải 2/3')).toBeTruthy();
    act(() => { store.getState().push({ kind: 'error', key: 'job', text: 'Tải hỏng' }); });
    tick(NOTICE_TTL_MS * 3);
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]).toBe(node);
    expect(screen.getByRole('alert').textContent).toContain('Tải hỏng');
  });

  it('xếp chồng tối đa 3; nút đóng gỡ khỏi store; vùng thông báo đọc lịch sự, có tên', () => {
    const store = createNoticeStore();
    render(<NoticeStack store={store} />);
    act(() => { for (const text of ['a', 'b', 'c', 'd']) store.getState().push({ kind: 'error', text }); });
    tick();
    expect(toasts().filter(el => el.dataset.visible === 'true')).toHaveLength(3);
    expect(toasts().every(el => el.dataset.expanded === 'false')).toBe(true);
    const region = document.querySelector('section[aria-live]')!;
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.getAttribute('aria-label')).toMatch(/Thông báo|Notifications/);
    act(() => { screen.getByText('d').parentElement!.querySelector<HTMLButtonElement>(':scope > button:last-child')!.click(); });
    tick(500);
    expect(store.getState().notices.map(n => n.text)).toEqual(['a', 'b', 'c']);
    expect(screen.queryByText('d')).toBeNull();
  });

  it('nút hành động chạy rồi đóng', () => {
    const store = createNoticeStore();
    const run = vi.fn();
    render(<NoticeStack store={store} />);
    act(() => { store.getState().push({ kind: 'info', text: 'Đã gỡ', action: { label: 'Hoàn tác', run } }); });
    tick();
    act(() => { screen.getByText('Hoàn tác').click(); });
    tick(500);
    expect(run).toHaveBeenCalledTimes(1);
    expect(store.getState().notices).toEqual([]);
    expect(screen.queryByText('Đã gỡ')).toBeNull();
  });
});
