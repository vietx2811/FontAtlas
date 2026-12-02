import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { formatNumber, setLocale } from '../../../i18n';
import { gfPreview } from '../../../store/gfPreview';
import { useNoticeStore } from '../../../store/notices';
import { useOnlineStore } from '../../../store/online';
import { createTaskHubStore, startTaskHub, useTaskHubStore } from '../../../store/taskHub';
import { tipOf } from '../../../test/tip';
import { AdobePage } from '../AdobePage';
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
    const spy = vi.spyOn(api, 'gfPreview');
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
    await waitFor(() => expect(card().dataset.state).toBe('remote'));
    const n = useNoticeStore.getState().notices.find(x => x.key === 'gf-rm:Alba Condensed')!;
    expect(n.action?.label).toBe('Hoàn tác');
    await act(async () => { n.action!.run(); });
    await waitFor(() => expect(card().dataset.state).toBe('downloaded'));
    expect((await api.onlineStatus()).downloaded).toBe(1);
  });

  it('ngoại tuyến: dấu "Ngoại tuyến" có tooltip, vẫn liệt kê danh mục đã lưu', async () => {
    await mountGf(createMockApi({ online: { offline: true } }));
    expect(await tipOf(screen.getByTestId('gf-offline'))).toContain('Không lấy được danh mục mới');
    expect(screen.getAllByTestId('gf-card').length).toBeGreaterThan(0);
  });

  it('danh mục hỏng/ chưa có thì báo lỗi kèm Thử lại', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'gfList').mockRejectedValueOnce(new Error('x'));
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
    const open = vi.spyOn(api, 'openAdobeSearch');
    render(<AdobePage api={api} />);
    const rows = await screen.findAllByTestId('adobe-row');
    expect(rows.map(r => r.dataset.family)).toEqual(['Acumin Pro', 'Proxima Nova']);
    const btn = within(rows[0]!).getByTestId('adobe-activate');
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    expect(await tipOf(btn)).toContain('Creative Cloud');
    expect(await tipOf(screen.getByTestId('adobe-managed'))).toContain('không sao chép');
    fireEvent.click(screen.getByTestId('adobe-find'));
    expect(open).toHaveBeenCalledWith('');
  });
});

describe('Thanh bên: Nguồn trực tuyến / Thư mục máy', () => {
  it('hai nhóm; Google Fonts hiện số họ, mở được; tắt nguồn trực tuyến thì mờ với tooltip', async () => {
    const api = createMockApi({ online: { update: ['Alba Condensed 3'] } });
    render(<Sidebar api={api} />);
    expect(await screen.findByRole('button', { name: /^Nguồn trực tuyến/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Thư mục máy/ })).toBeTruthy();
    const gf = await screen.findByRole('button', { name: /^Google Fonts/ });
    expect(gf.getAttribute('aria-label')).toContain(N());
    expect(screen.getByTestId('gf-updates').textContent).toBe('1');
    await act(async () => { await useOnlineStore.getState().setEnabled(api, false); });
    await waitFor(() => expect(screen.getByRole('button', { name: /^Google Fonts/ }).getAttribute('data-unavailable')).toBe('true'));
    expect(await tipOf(screen.getByRole('button', { name: /^Google Fonts/ }))).toContain('Nguồn trực tuyến đang tắt');
  });

  it('bản chạy chưa có lệnh Nguồn trực tuyến: ẩn nhóm, "Nguồn" như cũ', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'onlineStatus').mockRejectedValue(Object.assign(new Error('x'), { code: 'unsupported' }));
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
    await api.gfDownload('Open Sans');
    fireEvent.click(await screen.findByTestId('task-button'));
    await waitFor(() => expect(screen.getByTestId('task-row').textContent).toContain('Tải Open Sans'));
    await waitFor(() => expect(screen.getByTestId('task-num').textContent).toMatch(/^\d+\/2$/));
    stop();
    void useTaskHubStore;
  });
});
