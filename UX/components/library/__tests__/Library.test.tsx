import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { formatNumber, setLocale } from '../../../i18n';
import { createNoticeStore } from '../../../store/notices';
import { useOnlineStore } from '../../../store/online';
import { createTaskHubStore, startTaskHub } from '../../../store/taskHub';
import { useUiStore } from '../../../store/ui';
import { tipOf } from '../../../test/tip';
import { Sidebar } from '../../sidebar/Sidebar';
import { TaskTray } from '../../sidebar/TaskTray';
import { LibMark } from '../LibMark';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
beforeEach(() => { useOnlineStore.setState({ status: null, supported: null, rev: 0 }); });
afterEach(() => { cleanup(); setLocale('vi'); });

describe('Sidebar: Library / Nguồn trực tuyến / Thư mục theo dõi', () => {
  it('Library là hàng đứng trên cùng, có số font; thư mục theo dõi nằm dưới nhóm có tooltip; Library không ở trong danh sách theo dõi', async () => {
    const api = createMockApi();
    render(<Sidebar api={api} />);
    const lib = await screen.findByRole('button', { name: /^Library/ });
    const online = await screen.findByRole('button', { name: /^Nguồn trực tuyến/ });
    const watched = screen.getByRole('button', { name: /^Thư mục theo dõi/ });
    expect(lib.compareDocumentPosition(online) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(online.compareDocumentPosition(watched) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await tipOf(watched)).toContain('không bao giờ đổi hay xoá');
    const libCount = Number(lib.getAttribute('aria-label')!.replace(/\D/g, ''));
    expect(libCount).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /^Library/ })).toHaveLength(1);
    fireEvent.click(lib);
    expect(useUiStore.getState().view).toBe('src:9');
  });

  it('hàng thư mục theo dõi: icon + số "n chưa vào Library" (tooltip), chỉ khi n > 0; nút Đồng bộ', async () => {
    const api = createMockApi();
    render(<Sidebar api={api} />);
    const marks = await screen.findAllByTestId('src-notin');
    expect(marks.length).toBeGreaterThan(0);
    expect(await tipOf(marks[0]!)).toContain('chưa có bản Library');
    const prev = await api.librarySyncPreview(1);
    expect(screen.getAllByTestId('src-notin').some(m => m.textContent === String(prev.toCopy))).toBe(true);
    expect(screen.getAllByTestId('src-sync').length).toBeGreaterThan(0);
  });

  it('Đồng bộ: xem trước (số font, dung lượng, đã có) rồi mới chạy việc nền; không gì thay đổi trước khi xác nhận', async () => {
    const api = createMockApi({ library: { stepMs: 5 } });
    const sync = vi.spyOn(api, 'librarySync');
    render(<Sidebar api={api} />);
    const btn = (await screen.findAllByTestId('src-sync'))[0]!;
    fireEvent.click(btn);
    const counts = await screen.findByTestId('sync-counts');
    const p = await api.librarySyncPreview(1);
    expect(counts.textContent).toContain(`${formatNumber(p.toCopy)} font sẽ chép`);
    expect(counts.textContent).toContain(`${formatNumber(p.alreadyThere)} đã có trong Library`);
    expect(sync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('sync-ok'));
    await waitFor(() => expect(sync).toHaveBeenCalledWith(1));
    await waitFor(() => expect(screen.queryByTestId('sync-counts')).toBeNull());
  });

  it('bản chạy chưa có Library: không có hàng Library, nhóm vẫn gọi là Thư mục theo dõi nếu có Nguồn trực tuyến; không có nút Đồng bộ', async () => {
    const api = createMockApi({ library: { unsupported: true } });
    render(<Sidebar api={api} />);
    await screen.findByRole('button', { name: /^Nguồn trực tuyến/ });
    expect(screen.queryByRole('button', { name: /^Library/ })).toBeNull();
    expect(screen.queryByTestId('src-notin')).toBeNull();
    expect(screen.queryByTestId('src-sync')).toBeNull();
  });

  it('bản English: Watched Folders và Library đủ chuỗi', async () => {
    setLocale('en');
    render(<Sidebar api={createMockApi()} />);
    expect(await screen.findByRole('button', { name: /^Watched Folders/ })).toBeTruthy();
    expect((await screen.findAllByTestId('src-notin'))[0]!.getAttribute('aria-label')).toMatch(/not in Library$/);
  });
});

describe('Lưới: lọc Library và dấu trên thẻ', () => {
  it('xem Library = font đã/đang chép; xem thư mục theo dõi = tất cả font của nó; trạng thái nằm trên từng face', async () => {
    const api = createMockApi();
    const lib = await api.queryFaces({ sourceIds: [9], limit: 1000, offset: 0 } as never);
    const all = await api.queryFaces({ limit: 1000, offset: 0 } as never);
    expect(lib.total).toBeLessThan(all.total);
    expect(lib.items.every(r => r.libraryState === 'in' || r.libraryState === 'copying')).toBe(true);
    const s1 = await api.queryFaces({ sourceIds: [1], limit: 1000, offset: 0 } as never);
    expect(s1.items.some(r => r.libraryState === 'none')).toBe(true);
  });

  it('dấu chỉ hiện khi CHƯA vào Library hoặc ĐANG chép; đã vào thì không có dấu; bật/yêu thích mà chưa có bản thì "!" đỏ', async () => {
    const { rerender } = render(<LibMark state="in" pinned={false} />);
    expect(screen.queryByTestId('lib-none')).toBeNull(); expect(screen.queryByTestId('lib-copying')).toBeNull();
    rerender(<LibMark state={undefined} pinned />);
    expect(screen.queryByTestId('lib-failed')).toBeNull();
    rerender(<LibMark state="none" pinned={false} />);
    expect(await tipOf(screen.getByTestId('lib-none'))).toContain('Chưa vào Library');
    rerender(<LibMark state="copying" pinned={false} />);
    expect(await tipOf(screen.getByTestId('lib-copying'))).toContain('Font vẫn dùng được ngay');
    rerender(<LibMark state="none" pinned />);
    expect(screen.queryByTestId('lib-none')).toBeNull();
    expect(await tipOf(screen.getByTestId('lib-failed'))).toContain('Chưa chép được vào Library');
  });

  it('đồng bộ: font chuyển none → copying (hiện ngay) → in khi chép xong; số "chưa vào Library" giảm về 0', async () => {
    const api = createMockApi({ library: { stepMs: 5 } });
    const before = (await api.listSources()).find(s => s.id === 1)!.notInLibrary!;
    expect(before).toBeGreaterThan(0);
    await api.librarySync(1);
    const mid = await api.queryFaces({ sourceIds: [1], limit: 1000, offset: 0 } as never);
    expect(mid.items.some(r => r.libraryState === 'copying')).toBe(true);
    await wait(400);
    const end = await api.queryFaces({ sourceIds: [1], limit: 1000, offset: 0 } as never);
    expect(end.items.every(r => r.libraryState === 'in')).toBe(true);
    expect((await api.listSources()).find(s => s.id === 1)!.notInLibrary).toBe(0);
  });
});

describe('Khay Tác vụ: chép nền vào Library', () => {
  async function tray(api: ReturnType<typeof createMockApi>, notices = createNoticeStore()) {
    const hub = createTaskHubStore();
    const stop = await startTaskHub(api, hub, notices);
    render(<TaskTray api={api} store={hub} />);
    return { stop, notices };
  }

  it('một dòng: số dung lượng x/y MB; Tạm dừng → "Tạm dừng" + Tiếp tục → chạy lại; Huỷ', async () => {
    const api = createMockApi({ library: { stepMs: 40 } });
    const { stop } = await tray(api);
    await api.librarySync(2);
    fireEvent.click(await screen.findByTestId('task-button'));
    await waitFor(() => expect(screen.getByTestId('task-row').dataset.kind).toBe('libraryCopy'));
    await waitFor(() => expect(screen.getByTestId('task-num').textContent).toMatch(/\/.* MB$/));
    fireEvent.click(await screen.findByTestId('task-pause'));
    await waitFor(() => expect(screen.getByTestId('task-row').dataset.state).toBe('paused'));
    expect(screen.getByTestId('task-num').textContent).toBe('Tạm dừng');
    const frozen = (await api.taskList()).tasks[0]!.done;
    await wait(200);
    expect((await api.taskList()).tasks[0]!.done).toBe(frozen);
    fireEvent.click(screen.getByTestId('task-resume'));
    await waitFor(() => expect(screen.getByTestId('task-row').dataset.state).toBe('running'));
    stop();
  });

  it('đĩa sắp đầy: việc dừng, toast nói rõ "Còn dưới 1 GB trống"; font chưa chép trở lại "chưa vào Library"', async () => {
    const api = createMockApi({ library: { stepMs: 5, diskLowAfter: 2 } });
    const { stop, notices } = await tray(api);
    await api.librarySync(2);
    await waitFor(() => expect(notices.getState().notices.some(n => n.text.startsWith('Còn dưới 1 GB trống: đã dừng chép'))).toBe(true), { timeout: 2000 });
    const rows = await api.queryFaces({ sourceIds: [2], limit: 1000, offset: 0 } as never);
    expect(rows.items.some(r => r.libraryState === 'none')).toBe(true);
    expect(rows.items.some(r => r.libraryState === 'copying')).toBe(false);
    stop();
  });

  it('tạm dừng chỉ hiện cho việc có cờ pausable (việc tải Google không có)', async () => {
    const api = createMockApi({ online: { stepMs: 40 } });
    const { stop } = await tray(api);
    await api.gfDownload('Open Sans', false);
    fireEvent.click(await screen.findByTestId('task-button'));
    await screen.findByTestId('task-row');
    expect(screen.queryByTestId('task-pause')).toBeNull();
    stop();
  });
});
void act;
