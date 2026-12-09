import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../api/mock';
import { createInboxStore, watchInboxForSystem } from '../inbox';

const done = (key: string, title: string, sub?: string) => ({ key, group: 'done' as const, icon: 'check' as const, title, sub });

describe('thông báo hệ điều hành từ trung tâm thông báo', () => {
  beforeEach(() => localStorage.clear());

  it('mục mới thì gửi tiêu đề và mô tả; mục cũ nạp từ máy, đã đọc, xoá, đọc hết thì không', async () => {
    const seed = createInboxStore(); seed.getState().add(done('old', 'Cũ'));
    const inbox = createInboxStore(); // nạp lại mục cũ từ localStorage
    const api = createMockApi(); const notify = vi.spyOn(api, 'systemNotify').mockResolvedValue(true);
    const off = watchInboxForSystem(inbox, api);
    expect(notify).not.toHaveBeenCalled();
    inbox.getState().add(done('a', 'Quét xong', '+128 kiểu'));
    expect(notify).toHaveBeenCalledExactlyOnceWith('Quét xong', '+128 kiểu');
    inbox.getState().markAllRead();
    inbox.getState().remove(inbox.getState().items[0].id);
    inbox.getState().clearDone();
    expect(notify).toHaveBeenCalledTimes(1);
    off();
    inbox.getState().add(done('b', 'Sau khi tắt'));
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('cùng việc chạy lại thì báo lại; mục không có mô tả gửi chuỗi rỗng; lỗi hệ thống không ném ra ngoài', async () => {
    const inbox = createInboxStore();
    const api = createMockApi(); const notify = vi.spyOn(api, 'systemNotify').mockRejectedValue(new Error('bị chặn'));
    watchInboxForSystem(inbox, api);
    inbox.getState().add(done('a', 'Quét xong'));
    inbox.getState().add(done('a', 'Quét xong'));
    await Promise.resolve();
    expect(notify.mock.calls).toEqual([['Quét xong', ''], ['Quét xong', '']]);
  });
});
