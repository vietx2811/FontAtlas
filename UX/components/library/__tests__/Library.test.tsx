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
    // Library nằm TRÊN Dự án, trong khối riêng (có đường kẻ mảnh ngăn)
    const projects = screen.getByRole('button', { name: /^Font Lists$/ });
    expect(screen.getByTestId('library-top').contains(lib)).toBe(true);
    expect(lib.compareDocumentPosition(projects) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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

  it('đĩa sắp đầy: việc dừng, toast nói rõ còn dưới 1 GB trống; font chưa chép trở lại "chưa vào Library"', async () => {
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

describe('Kéo thả / thêm thư mục khi có Library', () => {
  const dropFolder = async (api: ReturnType<typeof createMockApi>, path = '/Users/me/NewFonts') => {
    render(<Sidebar api={api} pickFolder={async () => path} />);
    await screen.findByRole('button', { name: /^Library/ });
    fireEvent.click(screen.getByRole('button', { name: /Thêm font/ }));
    return screen.findByTestId('drop-watch');
  };

  it('thêm thư mục hỏi: "Theo dõi" là mặc định (có focus, Enter), "Chép vào Library" không tạo thư mục theo dõi', async () => {
    const api = createMockApi({ library: { stepMs: 5 } });
    const copy = vi.spyOn(api, 'libraryCopyFolder'); const add = vi.spyOn(api, 'addSource');
    const watch = await dropFolder(api);
    expect(document.activeElement).toBe(watch);
    expect(screen.getByTestId('drop-copy').textContent).toContain('Chép vào Library');
    fireEvent.click(screen.getByTestId('drop-copy'));
    await waitFor(() => expect(copy).toHaveBeenCalledWith('/Users/me/NewFonts'));
    expect(add).not.toHaveBeenCalled();
    expect((await api.listSources()).some(s => s.path === '/Users/me/NewFonts')).toBe(false);
  });

  it('chọn "Theo dõi" thêm thư mục như trước (nguồn mới, chuyển sang xem nó)', async () => {
    const api = createMockApi();
    await dropFolder(api);
    fireEvent.click(screen.getByTestId('drop-watch'));
    await waitFor(() => expect(useUiStore.getState().view).toMatch(/^src:/));
    expect((await api.listSources()).some(s => s.path === '/Users/me/NewFonts')).toBe(true);
  });

  it('Huỷ không làm gì; bản chạy chưa có Library thì thêm thẳng không hỏi', async () => {
    const api = createMockApi();
    const add = vi.spyOn(api, 'addSource');
    await dropFolder(api);
    fireEvent.click(screen.getByTestId('drop-cancel'));
    expect(add).not.toHaveBeenCalled();
    cleanup();
    const legacy = createMockApi({ library: { unsupported: true } });
    render(<Sidebar api={legacy} pickFolder={async () => '/Users/me/Other'} />);
    await screen.findByRole('button', { name: /Thêm font/ });
    fireEvent.click(screen.getByRole('button', { name: /Thêm font/ }));
    await waitFor(() => expect(screen.queryByTestId('drop-watch')).toBeNull());
    await waitFor(() => expect(useUiStore.getState().view).toMatch(/^src:/));
  });

  it('thả file font rời: chép vào Library; file trùng hash chỉ báo "đã có trong Library"', async () => {
    const api = createMockApi({ library: { stepMs: 5 } });
    const spy = vi.spyOn(api, 'libraryImportFiles');
    const r = await api.libraryImportFiles(['/x/A.ttf', '/x/dup-B.otf']);
    expect(r).toMatchObject({ queued: 1, alreadyInLibrary: 1 });
    expect(r.taskId).toMatch(/^libimp-/);
    void spy;
  });
});

describe('Cài đặt → Library', () => {
  async function mountSettings(api = createMockApi(), pickFolder?: () => Promise<string | null>) {
    const { LibrarySettings } = await import('../../settings/LibrarySettings');
    const sources = (await api.listSources()).filter(s => s.kind !== 'library');
    render(<LibrarySettings api={api} sources={sources} pickFolder={pickFolder} />);
    await screen.findByTestId('library-settings');
    return api;
  }

  it('vị trí + thống kê; hai dòng SỰ THẬT (không có công tắc) cho font bật/yêu thích; tự đồng bộ từng thư mục theo dõi', async () => {
    const api = await mountSettings();
    expect(screen.getByTestId('lib-path').textContent).toContain('Library');
    expect(screen.getByTestId('lib-stats').textContent).toMatch(/font · .*MB/);
    const facts = screen.getByTestId('lib-facts');
    expect(facts.textContent).toContain('Font bạn bật được chép vào Library tự động');
    expect(facts.querySelectorAll('[role=switch], input, button')).toHaveLength(0);
    expect(await tipOf(facts.querySelector('span')!)).toContain('không phải tuỳ chọn');
    const rows = screen.getAllByTestId('lib-auto-row');
    expect(rows).toHaveLength(3);
    const sw = screen.getByTestId('lib-auto-1');
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    await waitFor(() => expect(screen.getByTestId('lib-auto-1').getAttribute('aria-checked')).toBe('true'));
    expect((await api.listSources()).find(s => s.id === 1)!.autoSync).toBe(true);
  });

  it('tự đồng bộ lỗi: công tắc về giá trị cũ và báo', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'sourceSetAutoSync').mockRejectedValueOnce(new Error('x'));
    await mountSettings(api);
    fireEvent.click(screen.getByTestId('lib-auto-2'));
    await screen.findByTestId('lib-auto-error');
    expect(screen.getByTestId('lib-auto-2').getAttribute('aria-checked')).toBe('false');
  });

  it('Chuyển…: kiểm vị trí (cảnh báo iCloud/Drive/Dropbox/OneDrive, không ghi được → chặn), rồi việc ở khay, bản cũ chỉ vào Thùng rác sau khi kiểm', async () => {
    const api = createMockApi({ library: { stepMs: 5 } });
    const move = vi.spyOn(api, 'libraryMove');
    let picked = '/Users/me/Library/Mobile Documents/com~apple~CloudDocs/Fonts';
    await mountSettings(api, async () => picked);
    fireEvent.click(screen.getByTestId('lib-move'));
    expect(screen.getByTestId('lib-move-ok').hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByTestId('lib-move-pick'));
    expect((await screen.findByTestId('lib-move-cloud')).textContent).toContain('iCloud Drive');
    picked = '/readonly/place';
    fireEvent.click(screen.getByTestId('lib-move-pick'));
    await screen.findByTestId('lib-move-ro');
    expect(screen.getByTestId('lib-move-ok').hasAttribute('disabled')).toBe(true);
    picked = '/Volumes/Disk/Library';
    fireEvent.click(screen.getByTestId('lib-move-pick'));
    await waitFor(() => expect(screen.getByTestId('lib-move-free')).toBeTruthy());
    fireEvent.click(screen.getByTestId('lib-move-ok'));
    await waitFor(() => expect(move).toHaveBeenCalledWith('/Volumes/Disk/Library'));
    await waitFor(() => expect(screen.queryByTestId('lib-move-new')).toBeNull());
    await wait(60);
    expect((await api.libraryStatus()).path).toBe('/Volumes/Disk/Library');
  });

  it('thư mục tải Google nằm trong Library: chỉ đọc, không có nút Đổi…', async () => {
    const { OnlineSettings } = await import('../../settings/OnlineSettings');
    const api = createMockApi();
    await useOnlineStore.getState().load(api);
    render(<OnlineSettings api={api} />);
    await screen.findByTestId('online-dir-inlib');
    expect(screen.queryByTestId('online-dir-change')).toBeNull();
    expect(await tipOf(screen.getByTestId('online-dir-inlib'))).toContain('Font Google tải về nằm trong Library');
    cleanup();
    const old = createMockApi({ library: { unsupported: true } });
    await useOnlineStore.getState().load(old);
    render(<OnlineSettings api={old} />);
    await screen.findByTestId('online-dir');
    expect(screen.queryByTestId('online-dir-inlib')).toBeNull();
    expect(screen.queryByTestId('online-dir-change')).toBeNull(); // không còn nút đổi thư mục ở đâu cả
  });

  it('bản chạy chưa có Library: không hiện mục; English đủ chuỗi', async () => {
    const { LibrarySettings } = await import('../../settings/LibrarySettings');
    const old = createMockApi({ library: { unsupported: true } });
    render(<LibrarySettings api={old} sources={[]} />);
    await wait(30);
    expect(screen.queryByTestId('library-settings')).toBeNull();
    cleanup(); setLocale('en');
    await mountSettings();
    expect(screen.getByTestId('lib-facts').textContent).toContain('Fonts you activate are copied into the Library automatically');
    expect(screen.getByTestId('lib-stats').textContent).toMatch(/fonts · /);
  });
});

describe('Library: hàng đợi chép (hợp đồng M2 của 02)', () => {
  it('status có hàng đợi; đĩa đầy/lỗi hiện cảnh báo + Tiếp tục (library_queue_resume), không còn cảnh báo sau khi chạy tiếp', async () => {
    const { LibrarySettings } = await import('../../settings/LibrarySettings');
    const api = createMockApi({ library: { stepMs: 5, diskLowAfter: 1 } });
    await api.librarySync(2);
    await wait(200);
    expect((await api.libraryStatus()).queue.diskLow).toBe(true);
    render(<LibrarySettings api={api} sources={await api.listSources()} />);
    expect((await screen.findByTestId('lib-queue-warn')).textContent).toContain('Còn dưới 1 GB trống');
    fireEvent.click(screen.getByTestId('lib-queue-resume'));
    await waitFor(() => expect(screen.queryByTestId('lib-queue-warn')).toBeNull());
    expect((await api.libraryStatus()).queue.diskLow).toBe(false);
  });

  it('library_queue_add: lô > 2 GB chưa xếp gì và đòi xác nhận (needsConfirmBytes), gọi lại confirmed=true mới xếp', async () => {
    const api = createMockApi({ library: { confirmAboveBytes: 1000 } });
    const rows = (await api.queryFaces({ sourceIds: [1], limit: 1000, offset: 0 } as never)).items.filter(r => r.libraryState === 'none');
    const faces = rows.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex }));
    const first = await api.libraryQueueAdd(faces as never, false);
    expect(first.queued).toBe(0);
    expect(first.needsConfirmBytes).toBeGreaterThan(1000);
    const second = await api.libraryQueueAdd(faces as never, true);
    expect(second.queued).toBe(rows.length);
    expect(second.needsConfirmBytes).toBeNull();
  });
});

describe('Chép vào Library từ menu thẻ / thanh chọn', () => {
  it('mục menu chỉ có khi backend hỗ trợ (copyToLibrary) VÀ có font chưa vào Library', async () => {
    const { buildFaceMenu } = await import('../../faces/faceMenuModel');
    const api = createMockApi();
    const items = (await api.queryFaces({ sourceIds: [1], limit: 1000, offset: 0 } as never)).items;
    const none = items.find(r => r.libraryState === 'none')!; const inLib = items.find(r => r.libraryState === 'in')!;
    const base = { openDetail() {}, viewFamily() {}, findSimilar() {}, pairWith() {}, setFavorite() {}, addToProject() {}, newProject() {}, tag() {}, newTag() {}, setActive() {}, reveal() {}, copyNames() {}, removeFromProject() {} };
    const ctx = (a: object) => ({ view: 'all' as const, isFavorite: () => false, isActive: () => false, collections: [], tags: [], actions: { ...base, ...a } as never });
    const ids = (rows: typeof items, a: object) => buildFaceMenu(rows, ctx(a)).map(e => (e as { id?: string }).id);
    expect(ids([none], {})).not.toContain('to-library');
    const spy = vi.fn();
    expect(ids([inLib], { copyToLibrary: spy })).not.toContain('to-library');
    expect(ids([none], { copyToLibrary: spy })).toContain('to-library');
    expect(ids([inLib, none], { copyToLibrary: spy })).toContain('to-library');
  });

  async function harness(api: ReturnType<typeof createMockApi>) {
    const { FaceActionsProvider, useFaceActions } = await import('../../faces/FaceActions');
    const rows = (await api.queryFaces({ sourceIds: [1], limit: 1000, offset: 0 } as never)).items.filter(r => r.libraryState === 'none');
    function Btn() { const a = useFaceActions()!; return <button type="button" data-testid="go" onClick={() => void a.copyToLibrary(rows)}>go</button>; }
    const { useNoticeStore } = await import('../../../store/notices');
    useNoticeStore.setState({ notices: [] });
    render(<FaceActionsProvider api={api}><Btn /></FaceActionsProvider>);
    return { rows, notices: () => useNoticeStore.getState().notices };
  }

  it('xếp hàng chép: toast số font đã xếp; font chuyển sang đang chép', async () => {
    const api = createMockApi();
    const { rows, notices } = await harness(api);
    fireEvent.click(screen.getByTestId('go'));
    await waitFor(() => expect(notices().some(n => n.text.startsWith(`Đã xếp ${rows.length} font chép vào Library`))).toBe(true));
    const after = await api.queryFaces({ sourceIds: [1], limit: 1000, offset: 0 } as never);
    expect(after.items.filter(r => r.libraryState === 'none')).toHaveLength(0);
  });

  it('lô lớn: hộp xác nhận MỘT lần (nói dung lượng), chưa xếp gì cho tới khi đồng ý; Huỷ thì không xếp', async () => {
    const api = createMockApi({ library: { confirmAboveBytes: 1000 } });
    const add = vi.spyOn(api, 'libraryQueueAdd');
    const { rows } = await harness(api);
    fireEvent.click(screen.getByTestId('go'));
    expect(await screen.findByTestId('copy-confirm-body')).toBeTruthy();
    expect(add).toHaveBeenCalledTimes(1);
    expect(add.mock.calls[0]![1]).toBe(false);
    fireEvent.click(screen.getByText('Huỷ'));
    expect(screen.queryByTestId('copy-confirm-body')).toBeNull();
    expect((await api.queryFaces({ sourceIds: [1], limit: 1000, offset: 0 } as never)).items.filter(r => r.libraryState === 'none')).toHaveLength(rows.length);
    fireEvent.click(screen.getByTestId('go'));
    fireEvent.click(await screen.findByTestId('copy-confirm-ok'));
    await waitFor(() => expect(add).toHaveBeenLastCalledWith(expect.anything(), true));
    expect(add).toHaveBeenCalledTimes(3);
  });

  it('không còn font nào cần chép: báo "đã có trong Library", không gọi backend', async () => {
    const api = createMockApi();
    const add = vi.spyOn(api, 'libraryQueueAdd');
    const { notices } = await harness(api);
    fireEvent.click(screen.getByTestId('go'));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId('go')); // lần hai: các font trong `rows` vẫn là bản cũ 'none' nhưng mock đã chuyển; vẫn không được lỗi
    await wait(50);
    expect(notices().every(n => n.kind !== 'error')).toBe(true);
  });
});

describe('Thanh chọn: nút "Chép vào Library" (selbar-library)', () => {
  async function bar(api: ReturnType<typeof createMockApi>, pick: (items: Awaited<ReturnType<typeof api.queryFaces>>['items']) => Array<{ libraryState?: 'in' | 'copying' | 'none'; missing: boolean }>) {
    const { FaceActionsProvider } = await import('../../faces/FaceActions');
    const { SelectionBar } = await import('../../main/SelectionBar');
    const items = (await api.queryFaces({ limit: 1000, offset: 0 } as never)).items;
    const rows = pick(items) as typeof items;
    render(<FaceActionsProvider api={api}><SelectionBar rows={rows} /></FaceActionsProvider>);
    return rows;
  }

  it('hiện khi trong các font chọn có font chưa vào Library; ẩn khi tất cả đã vào / đang chép / mất file / backend chưa có Library', async () => {
    const api = createMockApi();
    await bar(api, it => [it.find(r => r.libraryState === 'none')!, it.find(r => r.libraryState === 'in')!]);
    const btn = screen.getByTestId('selbar-library');
    expect(btn.textContent).toContain('Chép vào Library');
    expect(await tipOf(btn)).toContain('Thư viện của Font Atlas');
    cleanup();
    await bar(api, it => it.filter(r => r.libraryState === 'in').slice(0, 2));
    expect(screen.queryByTestId('selbar-library')).toBeNull();
    cleanup();
    await bar(api, it => it.filter(r => r.libraryState === 'none').slice(0, 2).map(r => ({ ...r, missing: true })));
    expect(screen.queryByTestId('selbar-library')).toBeNull();
    cleanup();
    await bar(api, it => it.slice(0, 2).map(r => ({ ...r, libraryState: undefined })));
    expect(screen.queryByTestId('selbar-library')).toBeNull();
  });

  it('chỉ gửi font "none" còn file (font đã vào Library không bị gửi); toast báo số đã xếp', async () => {
    const api = createMockApi();
    const add = vi.spyOn(api, 'libraryQueueAdd');
    const rows = await bar(api, it => [...it.filter(r => r.libraryState === 'none').slice(0, 3), ...it.filter(r => r.libraryState === 'in').slice(0, 2)]);
    const noneHashes = rows.filter(r => r.libraryState === 'none').map(r => r.hashHex);
    const { useNoticeStore } = await import('../../../store/notices');
    useNoticeStore.setState({ notices: [] });
    fireEvent.click(screen.getByTestId('selbar-library'));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    expect((add.mock.calls[0]![0] as Array<{ hashHex: string }>).map(f => f.hashHex)).toEqual(noneHashes);
    expect(add.mock.calls[0]![1]).toBe(false);
    await waitFor(() => expect(useNoticeStore.getState().notices.some(n => n.text.startsWith('Đã xếp 3 font chép vào Library'))).toBe(true));
  });

  it('lô > 2 GB: bấm nút mở hộp xác nhận, chỉ xếp sau khi đồng ý (confirmed=true)', async () => {
    const api = createMockApi({ library: { confirmAboveBytes: 1000 } });
    const add = vi.spyOn(api, 'libraryQueueAdd');
    await bar(api, it => it.filter(r => r.libraryState === 'none').slice(0, 2));
    fireEvent.click(screen.getByTestId('selbar-library'));
    expect(await screen.findByTestId('copy-confirm-body')).toBeTruthy();
    expect(add).toHaveBeenCalledTimes(1);
    expect(add.mock.calls[0]![1]).toBe(false);
    fireEvent.click(screen.getByTestId('copy-confirm-ok'));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(2));
    expect(add.mock.calls[1]![1]).toBe(true);
  });
});

describe('Panel chi tiết: vị trí Library', () => {
  it('dòng Library gọn (Đã có / Chưa có bản chép); mở rộng liệt kê Library · đường dẫn và Gốc', async () => {
    const { FontInfoCard } = await import('../../detail/FontInfoCard');
    const api = createMockApi();
    const items = (await api.queryFaces({ sourceIds: [1], limit: 1000, offset: 0 } as never)).items;
    const inLib = await api.getFace(items.find(r => r.libraryState === 'in')!, 'vi' as never);
    const none = await api.getFace(items.find(r => r.libraryState === 'none')!, 'vi' as never);
    const { rerender } = render(<FontInfoCard detail={inLib} expanded={false} onToggle={() => {}} onReveal={() => {}} />);
    expect(screen.getByText('Đã có bản chép')).toBeTruthy();
    expect(screen.queryByText('Gốc')).toBeNull();
    rerender(<FontInfoCard detail={inLib} expanded onToggle={() => {}} onReveal={() => {}} />);
    expect(screen.queryByText('Gốc')).toBeNull(); // đường dẫn gốc đã ở dòng Tệp
    expect(screen.getAllByText(/\/Library\//).length).toBeGreaterThan(0);
    rerender(<FontInfoCard detail={none} expanded={false} onToggle={() => {}} onReveal={() => {}} />);
    expect(screen.getByText('Chưa có bản chép')).toBeTruthy();
    const old = await createMockApi({ library: { unsupported: true } }).getFace(items[0]!, 'vi' as never);
    rerender(<FontInfoCard detail={old} expanded onToggle={() => {}} onReveal={() => {}} />);
    expect(screen.queryByText('Đã có bản chép')).toBeNull();
    expect(screen.queryByText('Chưa có bản chép')).toBeNull();
  });
});

describe('Duplicates: bản Library', () => {
  it('thẻ nhóm trùng đánh dấu bản Library (icon + tooltip) và nói rõ vì sao không ẩn/gỡ được bản Library', async () => {
    const { DuplicatesPage } = await import('../../duplicates/DuplicatesPage');
    const { blockedText } = await import('../../duplicates/dupText');
    const api = createMockApi();
    const orig = api.resolvePreview.bind(api);
    vi.spyOn(api, 'resolvePreview').mockImplementation(async (...a: Parameters<typeof orig>) => {
      const plan = await orig(...a);
      return { ...plan, items: plan.items.map((it, i) => (i === 0 ? { ...it, keeper: { ...it.keeper, inLibrary: true } } : it)) };
    });
    render(<DuplicatesPage api={api} />);
    await screen.findAllByTestId('dup-group');
    const mark = (await screen.findAllByTestId('dup-inlib'))[0]!;
    expect(mark.textContent).toContain('Library');
    expect(await tipOf(mark)).toContain('luôn được giữ làm bản chính');
    expect(blockedText('library_copy')).toBe('là bản Library: giữ làm bản chính, không ẩn hay gỡ');
    setLocale('en');
    expect(blockedText('library_copy')).toBe('is the Library copy: kept as the main one, never hidden or removed');
  });
});

describe('Nhận Organized Library làm Library', () => {
  it('chỉ hiện khi BE báo available; chuyển có Hoàn tác (organized_resort_undo); chuyển xong thẻ biến mất', async () => {
    const { LibrarySettings } = await import('../../settings/LibrarySettings');
    const { useNoticeStore } = await import('../../../store/notices');
    useNoticeStore.setState({ notices: [] });
    const none = createMockApi();
    render(<LibrarySettings api={none} sources={await none.listSources()} />);
    await screen.findByTestId('library-settings');
    await wait(30);
    expect(screen.queryByTestId('lib-adopt')).toBeNull();
    cleanup();
    const api = createMockApi({ library: { adopt: { files: 120, moves: 45 } } });
    const undo = vi.spyOn(api, 'organizedResortUndo').mockResolvedValue({ moved: 45, failed: [] } as never);
    render(<LibrarySettings api={api} sources={await api.listSources()} />);
    expect((await screen.findByTestId('lib-adopt-counts')).textContent).toBe('120 font · 45 sẽ được sắp lại vào Library/<Họ>/');
    fireEvent.click(screen.getByTestId('lib-adopt-ok'));
    await waitFor(() => expect(screen.queryByTestId('lib-adopt')).toBeNull());
    const n = useNoticeStore.getState().notices.find(x => x.text.startsWith('Đã chuyển 45 font vào Library'))!;
    expect(n.action?.label).toBe('Hoàn tác');
    await act(async () => { n.action!.run(); });
    await waitFor(() => expect(undo).toHaveBeenCalledWith(7));
    const bad = createMockApi({ library: { adopt: { files: 3, moves: 3, problem: 'library_not_empty' } } });
    cleanup();
    render(<LibrarySettings api={bad} sources={await bad.listSources()} />);
    await screen.findByTestId('library-settings');
    await wait(30);
    expect(screen.queryByTestId('lib-adopt')).toBeNull();
  });
});

describe('Hộp một lần: dùng Organized Library cũ làm Library', () => {
  async function host(api: ReturnType<typeof createMockApi>) {
    const { AdoptHost } = await import('../AdoptHost');
    render(<AdoptHost api={api} />);
  }
  it('hiện đúng một lần khi BE báo available (xem trước số file / số lần chuyển); Để sau ghi nhớ, mở lại không hỏi', async () => {
    const api = createMockApi({ library: { adopt: { files: 80, moves: 12 } } });
    await host(api);
    expect((await screen.findByTestId('adopt-counts')).textContent).toBe('80 font · 12 sẽ được sắp lại vào Library/<Họ>/');
    expect(screen.getByRole('dialog').textContent).toContain('Hoàn tác được');
    fireEvent.click(screen.getByTestId('adopt-later'));
    await waitFor(() => expect(screen.queryByTestId('adopt-counts')).toBeNull());
    expect(await api.getSetting('ui.library_adopt_ack')).toBe('1');
    cleanup();
    await host(api);
    await wait(60);
    expect(screen.queryByTestId('adopt-counts')).toBeNull();
  });

  it('Chuyển: gọi library_adopt_organized, toast có Hoàn tác (organized_resort_undo), rồi ghi nhớ đã hỏi', async () => {
    const { useNoticeStore } = await import('../../../store/notices');
    useNoticeStore.setState({ notices: [] });
    const api = createMockApi({ library: { adopt: { files: 5, moves: 5 } } });
    const undo = vi.spyOn(api, 'organizedResortUndo').mockResolvedValue({ moved: 5, failed: [] } as never);
    await host(api);
    fireEvent.click(await screen.findByTestId('adopt-ok'));
    await waitFor(() => expect(screen.queryByTestId('adopt-counts')).toBeNull());
    const n = useNoticeStore.getState().notices.find(x => x.text.startsWith('Đã chuyển 5 font vào Library'))!;
    expect(n.action?.label).toBe('Hoàn tác');
    await act(async () => { n.action!.run(); });
    await waitFor(() => expect(undo).toHaveBeenCalledWith(7));
    expect(await api.getSetting('ui.library_adopt_ack')).toBe('1');
  });

  it('không hỏi khi không có Organized Library để nhận, khi BE báo vướng (library_not_empty) hoặc chưa có Library', async () => {
    for (const o of [{}, { adopt: { files: 3, moves: 3, problem: 'library_not_empty' } }, { unsupported: true }]) {
      cleanup();
      await host(createMockApi({ library: o }));
      await wait(40);
      expect(screen.queryByTestId('adopt-counts')).toBeNull();
    }
  });
});

describe('U4/U5: sau adopt Organized cũ', () => {
  it('U4: thư mục theo dõi tên "Library" (Organized cũ) kèm tên thư mục cha — chỉ còn MỘT hàng "Library" trần', async () => {
    const api = createMockApi();
    const real = await api.listSources();
    vi.spyOn(api, 'listSources').mockResolvedValue([...real, { ...real[0]!, id: 777, kind: 'folder', name: 'Library', path: '/Volumes/Fonts/Organized/Library', faceCount: 12, notInLibrary: 0 }]);
    render(<Sidebar api={api} />);
    await screen.findByRole('button', { name: /^Library · Organized/ });
    expect(screen.getAllByRole('button', { name: /^Library(\s|$)/ }).filter(b => b.getAttribute('aria-label') === null || !/·/.test(b.textContent ?? ''))).toHaveLength(1);
    const dup = screen.getByRole('button', { name: /^Library · Organized/ });
    expect(await tipOf(dup)).toContain('/Volumes/Fonts/Organized/Library');
  });

  it('U5: Cài đặt → Library đọc lại library_status khi libraryRev đổi (adopt/chuyển xong)', async () => {
    const { LibrarySettings } = await import('../../settings/LibrarySettings');
    const api = createMockApi();
    const base = await api.libraryStatus();
    const spy = vi.spyOn(api, 'libraryStatus').mockResolvedValueOnce({ ...base, path: '/old/Organized', sizeBytes: 0 }).mockResolvedValue({ ...base, path: '/new/Library', sizeBytes: 5 * 1024 * 1024 });
    render(<LibrarySettings api={api} sources={await api.listSources()} />);
    expect((await screen.findByTestId('lib-path')).textContent).toBe('/old/Organized');
    await act(async () => { useUiStore.getState().bumpLibrary(true); await wait(20); });
    await waitFor(() => expect(screen.getByTestId('lib-path').textContent).toBe('/new/Library'));
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
