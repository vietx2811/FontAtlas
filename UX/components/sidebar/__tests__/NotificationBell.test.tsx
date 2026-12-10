import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInboxStore } from '../../../store/inbox';
import { ago, NotificationBell, tone } from '../NotificationBell';

beforeEach(() => localStorage.clear());

describe('chuông thông báo', () => {
  it('rỗng: không có số; mở ra nói không có gì cần xử lý', () => {
    render(<NotificationBell store={createInboxStore()} />);
    expect(screen.queryByTestId('notif-count')).toBeNull();
    fireEvent.click(screen.getByTestId('notif-button'));
    expect(screen.getByTestId('notif-popover').textContent).toContain('Không có gì cần xử lý');
  });

  it('số là mục chưa đọc; hai nhóm; bấm hành động thì chạy, đánh dấu đã đọc và đóng', () => {
    const store = createInboxStore();
    const run = vi.fn();
    store.getState().add({ key: 'd', group: 'done', icon: 'folder', title: 'Quét xong', sub: '+128 kiểu' });
    store.getState().add({ key: 'e', group: 'action', icon: 'info', title: 'Không bật được', action: { label: 'Xem', run } });
    render(<NotificationBell store={store} />);
    expect(screen.getByTestId('notif-count').textContent).toBe('2');
    fireEvent.click(screen.getByTestId('notif-button'));
    const pop = screen.getByTestId('notif-popover');
    expect(pop.textContent).toContain('Cần xử lý · 1');
    expect(pop.textContent).toContain('Đã xong');
    expect(pop.textContent).toContain('+128 kiểu');
    fireEvent.click(screen.getByRole('button', { name: 'Xem' }));
    expect(run).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('notif-popover')).toBeNull();
    expect(screen.getByTestId('notif-count').textContent).toBe('1');
  });

  it('đã đọc hết, xoá mục đã xong, bỏ một mục; Escape đóng và trả focus về chuông', () => {
    const store = createInboxStore();
    store.getState().add({ key: 'd', group: 'done', icon: 'folder', title: 'Quét xong' });
    store.getState().add({ key: 'e', group: 'action', icon: 'info', title: 'Lỗi X' });
    render(<NotificationBell store={store} />);
    fireEvent.click(screen.getByTestId('notif-button'));
    fireEvent.click(screen.getByRole('button', { name: 'Đã đọc hết' }));
    expect(screen.queryByTestId('notif-count')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Xoá mục đã xong' }));
    expect(screen.getByTestId('notif-popover').textContent).not.toContain('Quét xong');
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ thông báo: Lỗi X' }));
    expect(store.getState().items).toEqual([]);
    act(() => { fireEvent.keyDown(document, { key: 'Escape' }); });
    expect(screen.queryByTestId('notif-popover')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('notif-button'));
  });

  it('thời gian gọn', () => {
    const now = Date.UTC(2026, 11, 9, 12);
    expect(ago(now - 20_000, now)).toBe('vừa xong');
    expect(ago(now - 14 * 60_000, now)).toBe('14 phút');
    expect(ago(now - 3 * 3_600_000, now)).toBe('3 giờ');
    expect(ago(now - 2 * 86_400_000, now)).toBe('2 ngày');
  });

  it('màu icon theo nghĩa: cập nhật, cần xử lý, xong, trùng', () => {
    expect(tone({ group: 'action', icon: 'up' })).toBe('accent');
    expect(tone({ group: 'action', icon: 'info' })).toBe('warn');
    expect(tone({ group: 'done', icon: 'folder' })).toBe('ok');
    expect(tone({ group: 'done', icon: 'copy' })).toBe('muted');
  });

  it('nhóm của mục nằm trên hàng để CSS phân nút nền (cần xử lý) và nút chữ (đã xong); mục đã đọc không có chấm', () => {
    const store = createInboxStore();
    store.getState().add({ key: 'd', group: 'done', icon: 'folder', title: 'Quét xong', action: { label: 'Xem', run: () => undefined } });
    store.getState().add({ key: 'e', group: 'action', icon: 'info', title: 'Lỗi' });
    render(<NotificationBell store={store} />);
    fireEvent.click(screen.getByTestId('notif-button'));
    expect(screen.getAllByTestId('notif-row').map(r => r.getAttribute('data-group'))).toEqual(['action', 'done']);
    fireEvent.click(screen.getByRole('button', { name: 'Đã đọc hết' }));
    for (const r of screen.getAllByTestId('notif-row')) {
      expect(r.hasAttribute('data-unread')).toBe(false);
      expect(r.querySelector('.fa-nc-dot')).toBeNull();
    }
  });

  it('menu chuột phải: Đã đọc hết (xám khi không có gì chưa đọc) và Xoá hết thông báo', () => {
    const store = createInboxStore();
    render(<NotificationBell store={store} />);
    fireEvent.contextMenu(screen.getByTestId('notif-button'));
    expect(screen.getByRole('menuitem', { name: 'Đã đọc hết' }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('menuitem', { name: 'Xoá hết thông báo' }).getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    store.getState().add({ key: 'a', group: 'done', icon: 'folder', title: 'Một' });
    store.getState().add({ key: 'b', group: 'action', icon: 'info', title: 'Hai' });
    fireEvent.contextMenu(screen.getByTestId('notif-button'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Đã đọc hết' }));
    expect(store.getState().items.every(x => x.read)).toBe(true);
    fireEvent.contextMenu(screen.getByTestId('notif-button'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Xoá hết thông báo' }));
    expect(store.getState().items).toEqual([]);
  });
});
