import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { formatDate, formatNumber, setLocale } from '../../../i18n';
import { setUrlOpener } from '../../../privacy';
import { gfPreview } from '../../../store/gfPreview';
import { useNoticeStore } from '../../../store/notices';
import { useOnlineStore } from '../../../store/online';
import { createNoticeStore as createNoticeStoreForTest } from '../../../store/notices';
import { createTaskHubStore, startTaskHub, useTaskHubStore } from '../../../store/taskHub';
import { tipOf } from '../../../test/tip';
import { AdobePage, adobeSearchUrl } from '../AdobePage';
import { GoogleFontsPage } from '../GoogleFontsPage';
import { Sidebar } from '../../sidebar/Sidebar';
import { TaskTray } from '../../sidebar/TaskTray';

type Api = ReturnType<typeof createMockApi>;
const names = () => screen.getAllByTestId('gf-card').map(c => c.dataset.family);

const N = () => formatNumber(1900);
async function mountGf(api: Api = createMockApi()) {
  await useOnlineStore.getState().load(api);
  render(<GoogleFontsPage api={api} />);
  await screen.findAllByTestId('gf-card');
  return api;
}

beforeEach(() => { gfPreview.reset(); useOnlineStore.setState({ status: null, supported: null, rev: 0 }); useNoticeStore.setState({ notices: [] }); });
afterEach(() => { cleanup(); setLocale('vi'); });

describe('Google Fonts (Nguồn trực tuyến)', () => {
  it('liệt kê cả kho nhưng chỉ dựng hàng đang hiện; xem trước chỉ xin cho thẻ đang dựng, tối đa 4 cùng lúc', async () => {
    const api = createMockApi();
    const spy = vi.spyOn(api, 'gfPreviewFetch');
    await mountGf(api);
    expect(screen.getByTestId('gf-count').textContent).toBe(`${N()} họ`);
    expect(screen.getAllByTestId('gf-card').length).toBeLessThan(60);
    await waitFor(() => expect(spy.mock.calls.length).toBeGreaterThan(0));
    expect(spy.mock.calls.length).toBeLessThanOrEqual(screen.getAllByTestId('gf-card').length);
    expect(gfPreview.peak()).toBeLessThanOrEqual(4);
  });

  it('bộ lọc Class / Axes / Tiếng Việt / trạng thái và tìm kiếm thu hẹp danh sách; bỏ lọc thì đủ lại', async () => {
    await mountGf();
    fireEvent.click(screen.getByTestId('gf-cat-monospace'));
    await waitFor(() => expect(Number(screen.getByTestId('gf-count').textContent!.split(' ')[0]!.replace(/\D/g, ''))).toBeLessThan(1900));
    fireEvent.click(screen.getByTestId('gf-axis-wght'));
    fireEvent.click(screen.getByTestId('gf-vi-filter'));
    fireEvent.change(screen.getByTestId('gf-search'), { target: { value: 'fira' } });
    await waitFor(() => expect(names()).toEqual(['Fira Code']));
    expect(screen.getByTestId('gf-count').textContent).toBe(`1 / ${N()} họ`);
    fireEvent.change(screen.getByTestId('gf-search'), { target: { value: 'zzzz' } });
    await screen.findByTestId('gf-empty');
    fireEvent.click(screen.getByText('Xoá bộ lọc'));
    await waitFor(() => expect(screen.getByTestId('gf-count').textContent).toBe(`${N()} họ`));
  });

  it('lọc nhiều Class cùng lúc và sắp xếp Tên / Mới thêm', async () => {
    const api = await mountGf();
    const spy = vi.spyOn(api, 'gfCatalogSearch');
    fireEvent.click(screen.getByTestId('gf-cat-serif'));
    fireEvent.click(screen.getByTestId('gf-cat-monospace'));
    fireEvent.change(screen.getByTestId('gf-sort'), { target: { value: 'dateAdded' } });
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ category: ['serif', 'monospace'], sort: 'dateAdded' })));
    const first = await api.gfCatalogSearch({ offset: 0, limit: 1, sort: 'dateAdded' });
    const byName = await api.gfCatalogSearch({ offset: 0, limit: 1, sort: 'name' });
    expect(first.items[0]!.family).not.toBe(byName.items[0]!.family);
  });

  it('mỗi thẻ có icon trạng thái + tooltip; nút chính đổi theo trạng thái', async () => {
    await mountGf(createMockApi({ online: { downloaded: ['Alba Condensed'], active: ['Alba Condensed 2'], update: ['Alba Condensed 3'] } }));
    const card = (f: string) => screen.getAllByTestId('gf-card').find(c => c.dataset.family === f)!;
    expect(card('Alba Condensed 2').dataset.state).toBe('active');
    expect(within(card('Alba Condensed 2')).getByTestId('gf-deactivate')).toBeTruthy();
    expect(within(card('Alba Condensed 3')).getByTestId('gf-update')).toBeTruthy();
    expect(within(card('Alba Condensed')).getByTestId('gf-activate')).toBeTruthy();
    expect(within(card('Alba Condensed 4')).getByTestId('gf-activate')).toBeTruthy();
    expect(await tipOf(within(card('Alba Condensed 3')).getByTestId('gf-state'))).toContain('Có bản mới');
    expect(await tipOf(within(card('Alba Condensed 4')).getByTestId('gf-state'))).toContain('Chưa tải');
  });

  it('Bật một họ chưa tải: việc tải hiện ở khay Tác vụ, xong thì thẻ thành Đang bật', async () => {
    const api = createMockApi({ online: { stepMs: 5 } });
    const hub = createTaskHubStore();
    const stop = await startTaskHub(api, hub);
    await mountGf(api);
    const card = () => screen.getAllByTestId('gf-card').find(c => c.dataset.family === 'Alba Condensed 4')!;
    fireEvent.click(within(card()).getByTestId('gf-activate'));
    await waitFor(() => expect(within(card()).getByTestId('gf-job')).toBeTruthy());
    await waitFor(() => expect(card().dataset.state).toBe('active'), { timeout: 2000 });
    stop();
  });

  it('Gỡ bản tải: hỏi xác nhận, file vào Thùng rác, thông báo có Hoàn tác trả lại trạng thái', async () => {
    const api = await mountGf(createMockApi({ online: { downloaded: ['Alba Condensed'] } }));
    const card = () => screen.getAllByTestId('gf-card').find(c => c.dataset.family === 'Alba Condensed')!;
    fireEvent.click(within(card()).getByTestId('gf-more'));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Gỡ bản tải/ }));
    fireEvent.click(await screen.findByTestId('gf-rm-confirm'));
    await waitFor(() => expect(card().dataset.state).toBe('notDownloaded'));
    const n = useNoticeStore.getState().notices.find(x => x.key === 'gf-rm:Alba Condensed')!;
    expect(n.action?.label).toBe('Hoàn tác');
    await act(async () => { n.action!.run(); });
    await waitFor(() => expect(card().dataset.state).toBe('downloaded'));
    expect((await api.gfManagedFolder()).sizeBytes).toBeGreaterThan(0);
  });

  it('gỡ bản tải họ ĐANG BẬT: hộp nói rõ tắt rồi vào Thùng rác; Hoàn tác trả lại file và bật lại', async () => {
    const mockApi = createMockApi({ online: { active: ['Alba Condensed 2'], stepMs: 5 } });
    const stop = await startTaskHub(mockApi, createTaskHubStore());
    const api = await mountGf(mockApi);
    const card = () => screen.getAllByTestId('gf-card').find(c => c.dataset.family === 'Alba Condensed 2')!;
    fireEvent.click(within(card()).getByTestId('gf-more'));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Gỡ bản tải/ }));
    expect(screen.getByTestId('gf-rm-body').textContent).toContain('sẽ bị tắt rồi file chuyển vào Thùng rác');
    fireEvent.click(screen.getByTestId('gf-rm-confirm'));
    await waitFor(() => expect(card().dataset.state).toBe('notDownloaded'));
    const n = useNoticeStore.getState().notices.find(x => x.key === 'gf-rm:Alba Condensed 2')!;
    await act(async () => { n.action!.run(); });
    await waitFor(() => expect(card().dataset.state).toBe('active'), { timeout: 2000 });
    void api; stop();
  });

  it('ngoại tuyến: dấu "Ngoại tuyến" có tooltip, vẫn liệt kê danh mục đã lưu', async () => {
    await mountGf(createMockApi({ online: { offline: true } }));
    expect(await tipOf(screen.getByTestId('gf-offline'))).toContain('Không lấy được danh mục mới');
    expect(screen.getAllByTestId('gf-card').length).toBeGreaterThan(0);
  });

  it('danh mục hỏng/ chưa có thì báo lỗi kèm Thử lại', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'gfCatalogSearch').mockRejectedValueOnce(new Error('x'));
    await useOnlineStore.getState().load(api);
    render(<GoogleFontsPage api={api} />);
    await screen.findByText('Không mở được Google Fonts');
    fireEvent.click(screen.getByText('Thử lại'));
    await screen.findAllByTestId('gf-card');
  });

  it('bản English: chuỗi, thuật ngữ và tooltip đều có', async () => {
    setLocale('en');
    await mountGf();
    expect(screen.getByTestId('gf-count').textContent).toBe(`${N()} families`);
    expect(screen.getByTestId('gf-search').getAttribute('placeholder')).toBe('Search Google Fonts');
    expect(await tipOf(screen.getByTestId('gf-vi-filter'))).toContain('vietnamese subset');
  });
});

describe('Adobe Fonts (chỉ đọc)', () => {
  it('liệt kê họ Creative Cloud đã bật; nút Bật bị khoá với tooltip; có link mở fonts.adobe.com', async () => {
    const api = createMockApi();
    const open = vi.fn(async (_u: string) => true);
    setUrlOpener(open);
    render(<AdobePage api={api} />);
    const rows = await screen.findAllByTestId('adobe-row');
    expect(rows.map(r => r.dataset.family)).toEqual(['Acumin Pro', 'Proxima Nova']);
    const btn = within(rows[0]!).getByTestId('adobe-activate');
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    expect(await tipOf(btn)).toContain('Creative Cloud');
    expect(await tipOf(screen.getByTestId('adobe-managed'))).toContain('không sao chép');
    fireEvent.click(screen.getByTestId('adobe-find'));
    expect(open).toHaveBeenCalledWith('https://fonts.adobe.com/search?query=');
    expect(adobeSearchUrl('Proxima Nova')).toBe('https://fonts.adobe.com/search?query=Proxima%20Nova');
  });
});

describe('Thanh bên: Library / Nguồn trực tuyến / Thư mục theo dõi', () => {
  it('hai nhóm; Google Fonts hiện số họ, mở được; tắt nguồn trực tuyến thì mờ với tooltip', async () => {
    const api = createMockApi({ online: { update: ['Alba Condensed 3'] } });
    render(<Sidebar api={api} />);
    expect(await screen.findByRole('button', { name: /^Nguồn trực tuyến/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Thư mục theo dõi/ })).toBeTruthy();
    const gf = await screen.findByRole('button', { name: /^Google Fonts/ });
    expect(gf.getAttribute('aria-label')).toContain(N());
    expect(screen.getByTestId('gf-updates').textContent).toBe('1');
    await act(async () => { await useOnlineStore.getState().setEnabled(api, false); });
    await waitFor(() => expect(screen.getByRole('button', { name: /^Google Fonts/ }).getAttribute('data-unavailable')).toBe('true'));
    expect(await tipOf(screen.getByRole('button', { name: /^Google Fonts/ }))).toContain('Nguồn trực tuyến đang tắt');
  });

  it('mở app hỏi danh mục mới đúng một lần (refresh(false)); ngoại tuyến thì bỏ qua êm', async () => {
    const api = createMockApi({ online: { offline: true } });
    const spy = vi.spyOn(api, 'gfCatalogRefresh');
    render(<Sidebar api={api} />);
    await waitFor(() => expect(spy).toHaveBeenCalledWith(false));
    await screen.findByRole('button', { name: /^Google Fonts/ });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('bản chạy chưa có lệnh Nguồn trực tuyến: ẩn nhóm, "Nguồn" như cũ', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'gfCatalogStatus').mockRejectedValue(Object.assign(new Error('x'), { code: 'unsupported' }));
    render(<Sidebar api={api} />);
    await screen.findByRole('button', { name: /^Nguồn/ });
    await waitFor(() => expect(useOnlineStore.getState().supported).not.toBe(null));
    expect(screen.queryByRole('button', { name: /^Nguồn trực tuyến/ })).toBeNull();
  });
});

describe('Khay Tác vụ', () => {
  it('việc tải Google Fonts hiện đúng tên họ và tiến độ n/N', async () => {
    const api = createMockApi({ online: { stepMs: 30, families: 1900 } });
    const hub = createTaskHubStore();
    const stop = await startTaskHub(api, hub);
    render(<TaskTray api={api} store={hub} />);
    await api.gfDownload('Open Sans', true);
    fireEvent.click(await screen.findByTestId('task-button'));
    await waitFor(() => expect(screen.getByTestId('task-row').textContent).toContain('Tải «Open Sans» từ Google Fonts'));
    await waitFor(() => expect(screen.getByTestId('task-num').textContent).toMatch(/^\d+\/2$/));
    stop();
    void useTaskHubStore;
  });
});

describe('Khay Tác vụ: tự tải do file thiết kế cần', () => {
  it('xong thì hiện "Đã tải từ Google Fonts" kèm Hoàn tác = tắt font (file giữ)', async () => {
    const api = createMockApi({ online: { stepMs: 5 } });
    const hub = createTaskHubStore();
    const stop = await startTaskHub(api, hub);
    render(<TaskTray api={api} store={hub} />);
    await api.gfDownload('Open Sans', true, true);
    fireEvent.click(await screen.findByTestId('task-button'));
    const undo = await screen.findByTestId('task-undo', undefined, { timeout: 2000 });
    expect(screen.getByTestId('task-row').textContent).toContain('Đã tải từ Google Fonts: Open Sans');
    expect(await tipOf(undo)).toContain('file đã tải vẫn giữ');
    expect((await api.gfCatalogSearch({ offset: 0, limit: 1, query: 'Open Sans' })).items[0]?.state).toBe('active');
    fireEvent.click(undo);
    await waitFor(async () => expect((await api.gfCatalogSearch({ offset: 0, limit: 1, query: 'Open Sans' })).items[0]?.state).toBe('downloaded'));
    stop();
  });
});

describe('Settings → Nguồn trực tuyến', () => {
  it('có mục trong nav (chỉ khi bản chạy hỗ trợ); công tắc tắt/bật gọi onlineSetEnabled và lỗi thì giữ giá trị cũ', async () => {
    const { Settings } = await import('../../settings/Settings');
    const api = createMockApi();
    render(<Settings api={api} onClose={() => {}} onRerunOnboarding={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nguồn trực tuyến' }));
    const sw = await screen.findByTestId('online-switch');
    expect(sw.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('online-stats').textContent).toContain('0 MB');
    fireEvent.click(sw);
    await waitFor(() => expect(screen.getByTestId('online-switch').getAttribute('aria-checked')).toBe('false'));
    expect((await api.gfCatalogStatus()).enabled).toBe(false);
    vi.spyOn(api, 'setSettings').mockRejectedValueOnce(new Error('x'));
    fireEvent.click(screen.getByTestId('online-switch'));
    await screen.findByTestId('online-save-error');
    expect(screen.getByTestId('online-switch').getAttribute('aria-checked')).toBe('false');
  });

  it('đổi thư mục: chọn thư mục, chuyển họ đã tải (hoặc không), báo số họ; thư mục không ghi được thì báo và giữ hộp', async () => {
    const { OnlineSettings } = await import('../../settings/OnlineSettings');
    const api = createMockApi({ online: { downloaded: ['Lato', 'Lora'], stepMs: 5 } });
    await useOnlineStore.getState().load(api);
    const stop = await startTaskHub(api, createTaskHubStore());
    const pick = vi.fn(async () => '/Volumes/Disk/GoogleFonts');
    render(<OnlineSettings api={api} pickFolder={pick} />);
    fireEvent.click(screen.getByTestId('online-dir-change'));
    expect(screen.getByTestId('online-dir-ok').hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByTestId('online-dir-pick'));
    await waitFor(() => expect(screen.getByTestId('online-dir-new').textContent).toBe('/Volumes/Disk/GoogleFonts'));
    expect((screen.getByTestId('online-move') as HTMLInputElement).checked).toBe(true);
    const spy = vi.spyOn(api, 'gfManagedFolderChange');
    fireEvent.click(screen.getByTestId('online-dir-ok'));
    await waitFor(() => expect(screen.queryByTestId('online-dir-new')).toBeNull());
    expect(spy).toHaveBeenCalledWith('/Volumes/Disk/GoogleFonts', true);
    await waitFor(() => expect(screen.getByTestId('online-dir').textContent).toBe('/Volumes/Disk/GoogleFonts'), { timeout: 2000 });

    const ro = createMockApi({ online: { dirReadOnly: true } });
    await useOnlineStore.getState().load(ro);
    cleanup();
    render(<OnlineSettings api={ro} pickFolder={pick} />);
    fireEvent.click(screen.getByTestId('online-dir-change'));
    fireEvent.click(screen.getByTestId('online-dir-pick'));
    await waitFor(() => expect(screen.getByTestId('online-dir-ok').hasAttribute('disabled')).toBe(false));
    fireEvent.click(screen.getByTestId('online-dir-ok'));
    expect((await screen.findByTestId('online-dir-error')).textContent).toBe('Thư mục này không ghi được. Chọn thư mục khác.');
    stop();
    expect(screen.getByTestId('online-dir-new')).toBeTruthy();
  });
});

describe('Review fixes (Lead)', () => {
  it('họ ĐANG BẬT mà có bản mới: thẻ có cả nút Tắt lẫn Cập nhật; gỡ bản tải vẫn tắt trước', async () => {
    const mockApi = createMockApi({ online: { activeUpdate: ['Alba Condensed 2'], stepMs: 5 } });
    const api = await mountGf(mockApi);
    const card = () => screen.getAllByTestId('gf-card').find(c => c.dataset.family === 'Alba Condensed 2')!;
    expect(within(card()).getByTestId('gf-deactivate')).toBeTruthy();
    expect(within(card()).getByTestId('gf-update')).toBeTruthy();
    const dea = vi.spyOn(api, 'gfDeactivate');
    fireEvent.click(within(card()).getByTestId('gf-more'));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Gỡ bản tải/ }));
    fireEvent.click(screen.getByTestId('gf-rm-confirm'));
    await waitFor(() => expect(card().dataset.state).toBe('notDownloaded'));
    expect(dea).toHaveBeenCalledWith('Alba Condensed 2');
  });

  it('lỗi có câu riêng: active, bad_token, not_downloaded; hoàn tác lần hai báo bad_token dễ hiểu', async () => {
    const { errText } = await import('../GoogleFontsPage');
    expect(errText('active')).toContain('tắt font trước khi gỡ');
    expect(errText('not_downloaded')).toContain('chưa được tải');
    const api = createMockApi({ online: { downloaded: ['Alba Condensed'] } });
    const rm = await api.gfRemoveDownload('Alba Condensed');
    await api.gfUndoRemove(rm.undoToken);
    const e = await api.gfUndoRemove(rm.undoToken).catch(x => x);
    expect(e).toMatchObject({ code: 'bad_token' });
    expect(errText('bad_token')).toContain('Không hoàn tác được nữa');
    setLocale('en');
    expect(errText('bad_token')).toContain('Cannot undo any more');
  });

  it('đổi thư mục lỗi sau khi đóng hộp: khay/toast báo bằng câu on.err.moveDir (không dùng lỗi tải)', async () => {
    const { OnlineSettings } = await import('../../settings/OnlineSettings');
    const api = createMockApi({ online: { downloaded: ['Lato'], stepMs: 5, moveFail: true } });
    await useOnlineStore.getState().load(api);
    const notices = createNoticeStoreForTest();
    const stop = await startTaskHub(api, createTaskHubStore(), notices);
    render(<OnlineSettings api={api} pickFolder={async () => '/Volumes/X/gf'} />);
    fireEvent.click(screen.getByTestId('online-dir-change'));
    fireEvent.click(screen.getByTestId('online-dir-pick'));
    await waitFor(() => expect(screen.getByTestId('online-dir-ok').hasAttribute('disabled')).toBe(false));
    fireEvent.click(screen.getByTestId('online-dir-ok'));
    await waitFor(() => expect(notices.getState().notices.some(n => n.detail === 'Không chuyển được thư mục tải về; font vẫn ở thư mục cũ')).toBe(true), { timeout: 2000 });
    stop();
  });

  it('gfManagedFolder lỗi: hiện lỗi, KHÔNG đoán thư mục, chặn đổi thư mục', async () => {
    const { OnlineSettings } = await import('../../settings/OnlineSettings');
    const api = createMockApi({ online: { folderError: true } });
    await useOnlineStore.getState().load(api);
    render(<OnlineSettings api={api} />);
    expect(screen.getByTestId('online-folder-error')).toBeTruthy();
    expect(screen.getByTestId('online-dir-change').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByTestId('online-dir-change'));
    expect(screen.queryByTestId('online-dir-pick')).toBeNull();
  });

  it('kích thước và ngày theo ngôn ngữ app', async () => {
    const { OnlineSettings } = await import('../../settings/OnlineSettings');
    setLocale('en');
    const api = createMockApi({ online: { downloaded: ['Lato'] } });
    await useOnlineStore.getState().load(api);
    render(<OnlineSettings api={api} />);
    expect(screen.getByTestId('online-stats').textContent).toBe(`0 MB · 0 with updates · Catalogue of 1,900 families · updated ${formatDate(1764662400000)}`);
    expect(formatDate(1764662400000)).toMatch(/^Dec \d, 2025$/);
  });

  it('ngoại tuyến và chưa có danh mục: biểu ngữ riêng (không phải "Không mở được…"), vi + en', async () => {
    const api = createMockApi({ online: { offline: true, noCache: true } });
    await useOnlineStore.getState().load(api);
    render(<GoogleFontsPage api={api} />);
    await waitFor(() => expect(screen.getByTestId('gf-offline').textContent).toContain('Chưa có danh mục, cần kết nối mạng một lần.'));
    expect(screen.queryByText('Không mở được Google Fonts')).toBeNull();
    cleanup(); setLocale('en');
    render(<GoogleFontsPage api={api} />);
    await waitFor(() => expect(screen.getByTestId('gf-offline').textContent).toContain('No catalogue yet: connect to the internet once.'));
  });
});
