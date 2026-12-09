import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInboxStore, INBOX_MAX, watchErrorNotices } from '../inbox';
import { createNoticeStore } from '../notices';

const done = (key: string, title = key) => ({ key, group: 'done' as const, icon: 'check' as const, title });

describe('trung tâm thông báo', () => {
  beforeEach(() => localStorage.clear());

  it('mục mới đứng đầu và chưa đọc; cùng khoá thì thay chỗ, chưa đọc lại', () => {
    const s = createInboxStore();
    s.getState().add(done('a', 'một'));
    s.getState().add(done('b'));
    s.getState().markAllRead();
    s.getState().add(done('a', 'hai'));
    const items = s.getState().items;
    expect(items.map(x => x.title)).toEqual(['hai', 'b']);
    expect(items.map(x => x.read)).toEqual([false, true]);
  });

  it(`giữ tối đa ${INBOX_MAX} mục, bỏ mục cũ nhất`, () => {
    const s = createInboxStore();
    for (let i = 0; i < INBOX_MAX + 5; i++) s.getState().add(done(`k${i}`));
    expect(s.getState().items).toHaveLength(INBOX_MAX);
    expect(s.getState().items.at(-1)!.key).toBe('k5');
  });

  it('lưu cục bộ và đọc lại; nút hành động không lưu được nên không còn sau khi mở lại', () => {
    const a = createInboxStore();
    a.getState().add({ ...done('x'), action: { label: 'Xem', run: () => undefined } });
    const b = createInboxStore();
    expect(b.getState().items.map(i => i.key)).toEqual(['x']);
    expect(b.getState().items[0].action).toBeUndefined();
  });

  it('dữ liệu lưu hỏng thì bắt đầu rỗng', () => {
    localStorage.setItem('fa.inbox', '{không phải json');
    expect(createInboxStore().getState().items).toEqual([]);
  });

  it('xoá mục đã xong giữ lại mục cần xử lý; xoá từng mục', () => {
    const s = createInboxStore();
    s.getState().add({ key: 'e', group: 'action', icon: 'info', title: 'lỗi' });
    s.getState().add(done('d'));
    s.getState().clearDone();
    expect(s.getState().items.map(x => x.key)).toEqual(['e']);
    s.getState().remove(s.getState().items[0].id);
    expect(s.getState().items).toEqual([]);
  });

  it('toast lỗi đi vào nhóm cần xử lý kèm nút và chi tiết; toast thường thì không; đóng toast vẫn còn trong trung tâm', () => {
    const inbox = createInboxStore();
    const notices = createNoticeStore();
    const run = vi.fn();
    const off = watchErrorNotices(notices, inbox);
    notices.getState().push({ kind: 'info', text: 'đã bật' });
    const id = notices.getState().push({ kind: 'error', text: 'không bật được', detail: 'trùng tên', action: { label: 'Xem', run } });
    notices.getState().dismiss(id);
    expect(inbox.getState().items).toHaveLength(1);
    expect(inbox.getState().items[0]).toMatchObject({ group: 'action', title: 'không bật được', sub: 'trùng tên', read: false });
    inbox.getState().items[0].action!.run();
    expect(run).toHaveBeenCalledOnce();
    off();
  });
});
