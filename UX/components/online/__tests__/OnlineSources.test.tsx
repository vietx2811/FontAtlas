import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { formatDate, formatNumber, setLocale } from '../../../i18n';
import { setUrlOpener } from '../../../privacy';
import { useFilterBar } from '../../../store/filterBar';
import { useGfView } from '../../../store/gfView';
import { useUiStore } from '../../../store/ui';
import { useNoticeStore } from '../../../store/notices';
import { useOnlineStore } from '../../../store/online';
import { createNoticeStore as createNoticeStoreForTest } from '../../../store/notices';
import { createTaskHubStore, startTaskHub, useTaskHubStore } from '../../../store/taskHub';
import { tipOf } from '../../../test/tip';
import { AdobePage, adobeSearchUrl } from '../AdobePage';
import type { ActivationEvent } from '../../../api/types';
import { GoogleFontsPage } from '../GoogleFontsPage';
import { Sidebar } from '../../sidebar/Sidebar';
import { TaskTray } from '../../sidebar/TaskTray';

type Api = ReturnType<typeof createMockApi>;
const cards = () => screen.queryAllByTestId('family-card');
const names = () => cards().map(c => c.getAttribute('aria-label'));
const card = (f: string) => cards().find(c => c.getAttribute('aria-label') === f)!;
const stateOf = (f: string) => within(card(f)).getByTestId('gf-state').dataset.state;
const slot = (f: string) => card(f).closest('[data-testid="family-slot"]') as HTMLElement;

const N = () => formatNumber(1900);
async function mountGf(api: Api = createMockApi()) {
  await useOnlineStore.getState().load(api);
  useUiStore.getState().setView('gf');
  render(<GoogleFontsPage api={api} />);
  await screen.findAllByTestId('family-card');
  return api;
}
const search = (v: string) => fireEvent.change(screen.getByTestId('gf-search'), { target: { value: v } });
const openGroup = (g: string) => fireEvent.click(screen.getByTestId('filter-groups').querySelector(`[data-group="${g}"]`)!);
const menu = async (f: string, item: RegExp) => { fireEvent.contextMenu(slot(f)); fireEvent.click(await screen.findByRole('menuitem', { name: item })); };

beforeEach(() => { useGfView.setState(useGfView.getInitialState(), true); useUiStore.setState({ view: 'all', filters: {}, parkedFilters: {}, query: '', viOnly: false }); useFilterBar.setState({ group: null, pins: [], dropped: null }); useOnlineStore.setState({ status: null, supported: null, rev: 0 }); useNoticeStore.setState({ notices: [] }); });
afterEach(() => { cleanup(); setLocale('vi'); });

describe('Google Fonts: cùng thẻ và lưới của Library', () => {
  it('lưới theo họ chỉ hỏi nguồn google theo trang và chỉ dựng hàng đang hiện; xem trước chỉ xin style đang hiện của thẻ đang dựng', async () => {
    const api = createMockApi();
    const query = vi.spyOn(api, 'queryFamilies');
    const prev = vi.spyOn(api, 'previewFamilyStyle');
    await mountGf(api);
    expect(screen.getByTestId('gf-count').textContent).toBe(N());
    expect(query).toHaveBeenCalledWith(expect.objectContaining({ sources: ['google'], offset: 0, limit: 100 }));
    expect(cards().length).toBeLessThan(60);
    await waitFor(() => expect(prev.mock.calls.length).toBeGreaterThan(0));
    expect(prev.mock.calls.length).toBeLessThanOrEqual(cards().length);
    expect(screen.getByTestId('view-open')).toBeTruthy();
  });

  it('dùng đúng thanh lọc của Library: 5 nhóm (có Google tags, bỏ Anatomy), ô class đếm theo danh mục, tìm + xoá bộ lọc', async () => {
    const api = createMockApi();
    const query = vi.spyOn(api, 'queryFamilies');
    await mountGf(api);
    expect([...screen.getByTestId('filter-groups').querySelectorAll('[data-group]')].map(x => x.getAttribute('data-group'))).toEqual(['category', 'properties', 'language', 'google', 'more']);
    openGroup('category');
    fireEvent.click(await screen.findByTestId('class-facet-mono'));
    expect(await tipOf(screen.getByTestId('gf-class-note'))).toContain('chưa đo');
    await waitFor(() => expect(query).toHaveBeenLastCalledWith(expect.objectContaining({ sources: ['google'], measured: expect.objectContaining({ classes: ['mono'] }) })));
    // Chỉ số, không kèm chữ: header hẹp từng đẩy số đếm xuống hai dòng và cắt tên trang.
    await waitFor(() => expect(screen.getByTestId('gf-count').textContent).toMatch(new RegExp(`^[\\d.,]+ / ${N().replace('.', '\\.')}$`)));
    search('zzzz');
    await screen.findByTestId('gf-empty');
    fireEvent.click(screen.getByText('Xoá bộ lọc'));
    await waitFor(() => expect(screen.getByTestId('gf-count').textContent).toBe(N()));
    expect(useUiStore.getState().filters).toEqual({});
  });

  it('mục cần đo hình chữ không hiện; lọc điều danh mục không biết thì đếm số họ bị loại', async () => {
    await mountGf();
    openGroup('properties');
    // Thanh đo Contrast bị ẩn ở danh mục thì mục vẫn phải có tên riêng.
    await waitFor(() => expect(document.querySelector('[data-section=contrast] h4')?.textContent).toBe('Contrast'));
    const pop = await screen.findByTestId('group-popover');
    expect(pop.querySelector('[data-section="weight_class"]')).toBeTruthy();
    expect(pop.querySelector('[data-section="x_height_em"]')).toBeNull();
    expect(pop.querySelector('[data-section="anatomy"]')).toBeNull();
    expect(pop.querySelector('[data-axis-add]')).toBeNull();
    expect(within(pop).queryByTestId('slant-back')).toBeNull();
    expect(screen.queryByTestId('gf-excluded')).toBeNull();
    act(() => { useUiStore.getState().setFilters({ traits: ['pixel'] }); });
    const mark = (await screen.findByTestId('gf-excluded')).querySelector('.fa-note') as HTMLElement;
    expect(await tipOf(mark)).toContain('cần đo');
  });

  it('bộ lọc của Google Fonts và Library tách riêng', () => {
    const ui = useUiStore.getState();
    ui.setFilters({ classes: ['serif'] });
    ui.setView('gf');
    expect(useUiStore.getState().filters).toEqual({});
    useUiStore.getState().setFilters({ classes: ['mono'] });
    useUiStore.getState().setView('all');
    expect(useUiStore.getState().filters).toEqual({ classes: ['serif'] });
    useUiStore.getState().setView('gf');
    expect(useUiStore.getState().filters).toEqual({ classes: ['mono'] });
    useUiStore.getState().setTag('7');
    expect(useUiStore.getState()).toMatchObject({ view: 'all', filters: { classes: ['serif'], tagIds: [7] } });
  });

  it('View: sắp xếp Tên / Mới thêm / Số kiểu, không có mục gộp theo họ', async () => {
    const api = createMockApi();
    const query = vi.spyOn(api, 'queryFamilies');
    await mountGf(api);
    fireEvent.click(screen.getByTestId('view-open'));
    expect(screen.queryByTestId('view-group')).toBeNull();
    expect(screen.getByTestId('view-density-compact')).toBeTruthy();
    fireEvent.change(screen.getByTestId('view-sort-by'), { target: { value: 'dateAdded' } });
    await waitFor(() => expect(query).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'dateAdded', descending: true })));
  });

  it('trạng thái là icon + tooltip trên thẻ, không có nút chữ; bản mới của họ đang bật có dấu riêng', async () => {
    await mountGf(createMockApi({ online: { downloaded: ['Alba Condensed'], activeUpdate: ['Alba Condensed 2'], update: ['Alba Condensed 3'] } }));
    expect(stateOf('Alba Condensed')).toBe('downloaded');
    expect(stateOf('Alba Condensed 2')).toBe('active');
    expect(within(card('Alba Condensed 2')).getByTestId('gf-has-update')).toBeTruthy();
    expect(stateOf('Alba Condensed 3')).toBe('updateAvailable');
    expect(stateOf('Alba Condensed 4')).toBe('notDownloaded');
    expect(within(card('Alba Condensed')).queryByTestId('family-source')).toBeNull();
    expect(await tipOf(within(card('Alba Condensed 4')).getByTestId('gf-state'))).toContain('Chưa tải');
  });

  it('chấm trên thẻ họ chưa tải = tải rồi bật; tiến độ hiện trên thẻ, xong thì thành Đang bật', async () => {
    const api = createMockApi({ online: { stepMs: 20 } });
    const stop = await startTaskHub(api, useTaskHubStore);
    await mountGf(api);
    fireEvent.click(within(card('Alba Condensed 4')).getByTestId('family-active'));
    await waitFor(() => expect(within(card('Alba Condensed 4')).getByTestId('gf-job')).toBeTruthy());
    await waitFor(() => expect(stateOf('Alba Condensed 4')).toBe('active'), { timeout: 3000 });
    stop();
  });

  it('menu chuột phải: Chỉ tải về / Cập nhật theo trạng thái', async () => {
    const api = createMockApi({ online: { update: ['Alba Condensed 3'], stepMs: 5 } });
    await mountGf(api);
    const dl = vi.spyOn(api, 'gfDownload');
    const up = vi.spyOn(api, 'gfUpdate');
    await menu('Alba Condensed 4', /Chỉ tải về/);
    expect(dl).toHaveBeenCalledWith('Alba Condensed 4', false);
    await menu('Alba Condensed 3', /Cập nhật/);
    expect(up).toHaveBeenCalledWith('Alba Condensed 3');
  });

  it('gỡ bản tải: hỏi xác nhận, thông báo có Hoàn tác trả lại trạng thái', async () => {
    const api = await mountGf(createMockApi({ online: { downloaded: ['Alba Condensed'] } }));
    await menu('Alba Condensed', /Gỡ bản tải/);
    fireEvent.click(await screen.findByTestId('gf-rm-confirm'));
    await waitFor(() => expect(stateOf('Alba Condensed')).toBe('notDownloaded'));
    const n = useNoticeStore.getState().notices.find(x => x.key === 'gf-rm:Alba Condensed')!;
    expect(n.action?.label).toBe('Hoàn tác');
    await act(async () => { n.action!.run(); });
    await waitFor(() => expect(stateOf('Alba Condensed')).toBe('downloaded'));
    expect((await api.gfManagedFolder()).sizeBytes).toBeGreaterThan(0);
  });

  it('gỡ bản tải họ ĐANG BẬT: hộp nói rõ, tắt trước; Hoàn tác trả lại file và bật lại', async () => {
    const api = createMockApi({ online: { active: ['Alba Condensed 2'], stepMs: 5 } });
    const stop = await startTaskHub(api, createTaskHubStore());
    await mountGf(api);
    const dea = vi.spyOn(api, 'gfDeactivate');
    await menu('Alba Condensed 2', /Gỡ bản tải/);
    expect(screen.getByTestId('gf-rm-body').textContent).toContain('sẽ bị tắt rồi file chuyển vào Thùng rác');
    fireEvent.click(screen.getByTestId('gf-rm-confirm'));
    await waitFor(() => expect(stateOf('Alba Condensed 2')).toBe('notDownloaded'));
    expect(dea).toHaveBeenCalledWith('Alba Condensed 2');
    const n = useNoticeStore.getState().notices.find(x => x.key === 'gf-rm:Alba Condensed 2')!;
    await act(async () => { n.action!.run(); });
    await waitFor(() => expect(stateOf('Alba Condensed 2')).toBe('active'), { timeout: 2000 });
    stop();
  });

  it('bấm thẻ mở khung xem nhanh: mọi kiểu + nút theo trạng thái; Esc đóng', async () => {
    const api = createMockApi({ online: { activeUpdate: ['Alba Condensed 2'] } });
    await mountGf(api);
    fireEvent.click(card('Alba Condensed 2'));
    const panel = await screen.findByTestId('gf-quick');
    expect(within(panel).getByRole('heading').textContent).toBe('Alba Condensed 2');
    expect(within(panel).getAllByTestId('gf-quick-style').length).toBeGreaterThan(0);
    expect(within(panel).getByTestId('gf-deactivate')).toBeTruthy();
    expect(within(panel).getByTestId('gf-update')).toBeTruthy();
    expect(within(panel).getByTestId('gf-remove')).toBeTruthy();
    expect(within(panel).queryByTestId('gf-activate')).toBeNull();
    fireEvent.keyDown(panel, { key: 'Escape' });
    expect(screen.queryByTestId('gf-quick')).toBeNull();
    fireEvent.click(card('Alba Condensed 4'));
    const other = await screen.findByTestId('gf-quick');
    expect(within(other).getByTestId('gf-activate')).toBeTruthy();
    expect(within(other).getByTestId('gf-download')).toBeTruthy();
    expect(within(other).queryByTestId('gf-remove')).toBeNull();
  });

  it('chọn nhiều thẻ GF: khung tóm tắt thay xem nhanh, việc chỉ áp một phần ghi "áp cho n/m"', async () => {
    await mountGf(createMockApi({ online: { activeUpdate: ['Alba Condensed 2'] } }));
    fireEvent.click(card('Alba Condensed 2'));
    await screen.findByTestId('gf-quick');
    fireEvent.click(card('Alba Condensed 4'), { metaKey: true });
    const peek = await screen.findByTestId('selection-peek');
    expect(screen.queryByTestId('gf-quick')).toBeNull();
    expect(within(peek).getByTestId('peek-count').textContent).toBe('2 family');
    expect(within(peek).getByTestId('group-gf-download').textContent).toContain('áp cho 1/2');
    expect(screen.getByTestId('family-selbar')).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByTestId('selection-peek')).toBeNull();
  });

  it('ngoại tuyến: dấu "Ngoại tuyến" có tooltip, vẫn liệt kê danh mục đã lưu', async () => {
    await mountGf(createMockApi({ online: { offline: true } }));
    expect(await tipOf(screen.getByTestId('gf-offline'))).toContain('Không lấy được danh mục mới');
    expect(cards().length).toBeGreaterThan(0);
  });

  it('truy vấn hỏng thì báo lỗi kèm Thử lại', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'queryFamilies').mockRejectedValueOnce(new Error('x'));
    await useOnlineStore.getState().load(api);
    render(<GoogleFontsPage api={api} />);
    await screen.findByText('Không mở được Google Fonts');
    fireEvent.click(screen.getByText('Thử lại'));
    await screen.findAllByTestId('family-card');
  });

  it('bản English: chuỗi và tooltip đều có', async () => {
    setLocale('en');
    await mountGf();
    expect(screen.getByTestId('gf-search').getAttribute('placeholder')).toBe('Search Google Fonts');
    openGroup('category');
    expect(await tipOf(await screen.findByTestId('gf-class-note'))).toContain('not measured');
  });
});

describe('Adobe Fonts (chỉ đọc)', () => {
  it('liệt kê họ Creative Cloud đã bật; nút Bật bị khoá với tooltip; có link mở fonts.adobe.com', async () => {
    const api = createMockApi();
    const open = vi.fn(async (_u: string) => true);
    setUrlOpener(open);
    render(<AdobePage api={api} />);
    const rows = await screen.findAllByTestId('adobe-row');
    expect(rows.map(r => r.dataset.family)).toEqual(['Acumin Pro', 'Proxima Nova', 'Sample Serif']);
    const btn = within(rows[0]!).getByTestId('adobe-activate');
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    expect(await tipOf(btn)).toContain('Creative Cloud');
    expect(await tipOf(screen.getByTestId('adobe-managed'))).toContain('không sao chép');
    fireEvent.click(screen.getByTestId('adobe-find'));
    expect(open).toHaveBeenCalledWith('https://fonts.adobe.com/search?query=');
    expect(adobeSearchUrl('Proxima Nova')).toBe('https://fonts.adobe.com/search?query=Proxima%20Nova');
  });
});

describe('Adobe Fonts: làm mới', () => {
  const fam = (family: string) => ({ family, availability: 'installed' as const, appsOnlyStyles: [] as string[], styles: [{ postScriptName: `${family}-Regular`, style: 'Regular' }] });

  it('mở trang là gọi refresh; font bật sau đó hiện khi có sự kiện adobeChanged; nút làm mới đọc lại; ghi chú phạm vi', async () => {
    const api = createMockApi();
    let cc = [fam('Acumin')];
    let emit: (e: ActivationEvent) => void = () => {};
    api.activationSubscribe = async l => { emit = l; return () => {}; };
    const list = vi.fn(async () => ({ families: cc, scanning: false }));
    api.adobeFamilies = list;
    const refresh = vi.fn(async () => ({ families: cc, scanning: false }));
    api.adobeFontsRefresh = refresh;
    render(<AdobePage api={api} />);
    expect((await screen.findAllByTestId('adobe-row')).map(r => r.dataset.family)).toEqual(['Acumin']);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(list).not.toHaveBeenCalled(); // mở trang chỉ gọi refresh
    expect(screen.getByTestId('adobe-scope').textContent).toContain('Install family');
    cc = [fam('Acumin'), fam('Apotek')];
    act(() => emit({ type: 'adobeChanged' }));
    await waitFor(() => expect(screen.getAllByTestId('adobe-row')).toHaveLength(2));
    await waitFor(() => expect(screen.queryByTestId('adobe-scanning')).toBeNull());
    fireEvent.click(screen.getByTestId('adobe-refresh'));
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('mở trang khi chưa đọc xong: hiện "Đang đọc", không báo rỗng; hỏi lại tới khi xong dù không có sự kiện', async () => {
    const api = createMockApi();
    let state = { families: [] as ReturnType<typeof fam>[], scanning: true };
    api.adobeFontsRefresh = vi.fn(async () => state);
    const list = vi.fn(async () => state);
    api.adobeFamilies = list;
    render(<AdobePage api={api} />);
    expect(await screen.findByTestId('adobe-scanning')).toBeTruthy();
    expect(screen.queryByTestId('adobe-empty')).toBeNull();
    await waitFor(() => expect(list).toHaveBeenCalled(), { timeout: 3000 });
    state = { families: [fam('Acumin')], scanning: false };
    await waitFor(() => expect(screen.getAllByTestId('adobe-row')).toHaveLength(1), { timeout: 3000 });
    expect(screen.queryByTestId('adobe-scanning')).toBeNull();
  });
});

describe('Adobe Fonts: chỉ trong app Adobe', () => {
  it('đếm theo họ; họ chưa cài có dấu "!" + nút mở Creative Cloud, không có nút bật; số kiểu nằm ở tooltip', async () => {
    const api = createMockApi();
    const open = vi.fn(async () => {});
    api.adobeOpenCreativeCloud = open;
    render(<AdobePage api={api} />);
    const rows = await screen.findAllByTestId('adobe-row');
    expect(screen.getByTestId('adobe-count').textContent).toBe('2 đã cài · 1 chỉ trong app Adobe');
    const only = within(rows[2]!);
    expect(rows[2]!.dataset.availability).toBe('adobeAppsOnly');
    expect(only.queryByTestId('adobe-activate')).toBeNull();
    expect(only.getByTestId('adobe-apps-only').getAttribute('aria-label')).toContain('Chỉ trong app Adobe');
    expect(within(rows[0]!).queryByTestId('adobe-apps-only')).toBeNull();
    expect(within(rows[0]!).getByLabelText('3 kiểu')).toBeTruthy();
    expect(await tipOf(within(rows[0]!).getByLabelText('3 kiểu'))).toContain('2 kiểu đã cài · 1 kiểu chỉ trong app Adobe');
    fireEvent.click(only.getByTestId('adobe-install-cc'));
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('Adobe Fonts: mở Creative Cloud', () => {
  it('nút gọi lệnh mở; lỗi thì báo', async () => {
    const api = createMockApi();
    const open = vi.fn(async () => {});
    api.adobeOpenCreativeCloud = open;
    render(<AdobePage api={api} />);
    fireEvent.click(await screen.findByTestId('adobe-open-cc'));
    expect(open).toHaveBeenCalledTimes(1);
    open.mockRejectedValueOnce(new Error('x'));
    fireEvent.click(screen.getByTestId('adobe-open-cc'));
    expect(await screen.findByTestId('adobe-cc-failed')).toBeTruthy();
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

});

describe('Review fixes (Lead)', () => {
  it('lỗi có câu riêng: active, bad_token, not_downloaded; hoàn tác lần hai báo bad_token dễ hiểu', async () => {
    const { errText } = await import('../gfText');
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

describe('Google Fonts: nút sao', () => {
  it('yêu thích họ chưa tải → tải về Library (không bật) để có mặt trong Yêu thích; bỏ sao không tải gì', async () => {
    const api = createMockApi();
    const dl = vi.spyOn(api, 'gfDownload');
    await mountGf(api);
    expect(stateOf('Alba Condensed 4')).toBe('notDownloaded');
    const star = () => within(card('Alba Condensed 4')).getByTestId('family-favorite');
    fireEvent.click(star());
    expect(star().getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => expect(dl).toHaveBeenCalledWith('Alba Condensed 4', false));
    expect(useNoticeStore.getState().notices.some(n => n.text.includes('Alba Condensed 4'))).toBe(true);
    dl.mockClear();
    fireEvent.click(star());
    await waitFor(() => expect(star().getAttribute('aria-pressed')).toBe('false'));
    expect(dl).not.toHaveBeenCalled();
  });
});
