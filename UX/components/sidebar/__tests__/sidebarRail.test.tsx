import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useNoticeStore } from '../../../store/notices';
import { useUiStore } from '../../../store/ui';
import { useSidebarStore } from '../../../store/sidebar';
import { useFaceDragStore } from '../../../store/faceDrag';
import { Sidebar } from '../Sidebar';
import { tipOf } from '../../../test/tip';

const initialUi = useUiStore.getState();
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
async function mount(props: Partial<React.ComponentProps<typeof Sidebar>> = {}) {
  const api = createMockApi();
  await api.createCollection('Menu mùa hè', null);
  await api.createCollection('Tạp chí Tết', '#c00');
  await api.createTag('serif');
  const r = render(<Sidebar api={api} pickFolder={async () => null} {...props} />);
  await settle();
  return { api, ...r };
}
const rail = (name: string) => within(screen.getByTestId('side-rail')).getByRole('button', { name });
const pane = (id: string) => document.querySelector<HTMLElement>(`[data-pane="${id}"]`)!;
const activePanes = () => [...document.querySelectorAll('[data-pane][data-active="true"]')].map(e => e.getAttribute('data-pane'));
const collapse = () => act(() => { useUiStore.getState().toggleSidebar(); });
const panel = () => screen.getByTestId('side-panel');

describe('sidebar rail + panel', () => {
  beforeEach(() => { useUiStore.setState(initialUi, true); useSidebarStore.setState(useSidebarStore.getInitialState(), true); useNoticeStore.setState({ notices: [] }); });

  it('shows one pane at a time and the rail switches it without changing the main view', async () => {
    await mount();
    expect(activePanes()).toEqual(['library']);
    for (const [name, id] of [['Sets', 'sets'], ['Pairing', 'pairing'], ['Nguồn', 'sources'], ['Font', 'library']]) {
      fireEvent.click(rail(name));
      expect(activePanes()).toEqual([id]);
      expect(rail(name).getAttribute('aria-current')).toBe('true');
    }
    expect(useUiStore.getState().view).toBe('all');
  });

  it('rail icons carry no visible text; the tooltip names them with ⌘1–4', async () => {
    await mount();
    expect(rail('Sets').textContent).toBe('');
    expect(await tipOf(rail('Sets'))).toMatch(/Sets.*⌘2/);
  });

  it('⌘1–4 switch panes', async () => {
    await mount();
    fireEvent.keyDown(window, { key: '3', metaKey: true });
    expect(activePanes()).toEqual(['pairing']);
    fireEvent.keyDown(window, { key: '1', ctrlKey: true });
    expect(activePanes()).toEqual(['library']);
  });

  it('follows the main view when something else changes it', async () => {
    await mount();
    act(() => useUiStore.getState().setView('col:1'));
    expect(activePanes()).toEqual(['sets']);
    act(() => useUiStore.getState().setView('src:2'));
    expect(activePanes()).toEqual(['sources']);
  });

  it('keeps every existing row in its pane', async () => {
    await mount();
    expect(within(pane('library')).getByRole('button', { name: /^Tất cả/ })).toBeTruthy();
    expect(pane('library').querySelector('[data-testid=library-top]')).toBeTruthy();
    expect(pane('library').querySelector('.fa-tag')).toBeTruthy();
    expect(pane('sets').querySelector('[data-nav-id=fontlists]')).toBeTruthy();
    expect(pane('sets').querySelector('[data-drop-col]')).toBeTruthy();
    expect(pane('pairing').querySelector('[data-nav-id=studio]')).toBeTruthy();
    expect(pane('sources').querySelector('[data-nav-id=gf]')).toBeTruthy();
    expect(within(pane('sources')).getByRole('button', { name: /^Dự án khách/ })).toBeTruthy();
  });

  it('"Add font" sits at the top of the rail', async () => {
    const pickFolder = vi.fn(async () => null);
    await mount({ pickFolder });
    fireEvent.click(rail('Thêm font'));
    expect(pickFolder).toHaveBeenCalled();
  });

  it('collapsed: a rail item opens a floating panel; same item, Esc or an outside press closes it', async () => {
    await mount();
    collapse();
    expect(panel().getAttribute('data-fly')).toBe('false');
    expect(panel().getAttribute('data-shown')).toBe('false');
    fireEvent.click(rail('Sets'));
    expect([panel().getAttribute('data-fly'), panel().getAttribute('data-shown')]).toEqual(['true', 'true']);
    expect(activePanes()).toEqual(['sets']);
    fireEvent.click(rail('Sets'));
    expect(panel().getAttribute('data-fly')).toBe('false');
    fireEvent.click(rail('Sets'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(panel().getAttribute('data-fly')).toBe('false');
    fireEvent.click(rail('Sets'));
    fireEvent.pointerDown(within(panel()).getAllByRole('button')[0]);
    expect(panel().getAttribute('data-fly')).toBe('true'); // bấm trong bảng: không đóng
    fireEvent.pointerDown(document.body);
    expect(panel().getAttribute('data-fly')).toBe('false');
  });

  it('expanding the sidebar drops the floating state', async () => {
    await mount();
    collapse();
    fireEvent.click(rail('Sets'));
    collapse();
    expect([panel().getAttribute('data-fly'), panel().getAttribute('data-shown')]).toEqual(['false', 'true']);
  });

  it('the collapse button lives at the bottom of the rail', async () => {
    await mount();
    fireEvent.click(rail('Thu gọn thanh bên'));
    expect(useUiStore.getState().sidebarCollapsed).toBe(true);
    expect(rail('Mở rộng thanh bên')).toBeTruthy();
  });

  it('set search ignores accents, marks the match, opens a set and clears with Esc', async () => {
    const { api } = await mount();
    await act(async () => { await api.createCollection('Thiệp cưới', null); useUiStore.getState().bumpLibrary(true); });
    await settle();
    fireEvent.click(rail('Sets'));
    const box = screen.getByRole('searchbox', { name: 'Tìm set' });
    fireEvent.change(box, { target: { value: 'cuoi' } });
    const results = screen.getByTestId('set-results');
    expect(results.querySelector('mark')!.textContent).toBe('cưới');
    fireEvent.click(within(results).getByRole('button', { name: /^Thiệp cưới/ }));
    expect(useUiStore.getState().view).toMatch(/^col:/);
    fireEvent.change(box, { target: { value: 'zzzz' } });
    expect(screen.getByTestId('set-results').textContent).toContain('Không thấy set nào');
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByTestId('set-results')).toBeNull();
  });

  it('pinning moves a set to "Đã ghim" and it stays listed once', async () => {
    await mount();
    fireEvent.click(rail('Sets'));
    const first = pane('sets').querySelector<HTMLElement>('[data-drop-col]')!;
    const id = first.getAttribute('data-drop-col')!;
    fireEvent.click(within(first).getByRole('button', { name: /^Ghim/ }));
    expect(screen.getByTestId('sets-pinned').querySelector(`[data-drop-col="${id}"]`)).toBeTruthy();
    expect(pane('sets').querySelectorAll(`[data-drop-col="${id}"]`)).toHaveLength(1);
  });

  it('opening a set lists it under "Đang dùng"', async () => {
    await mount();
    const id = pane('sets').querySelector('[data-drop-col]')!.getAttribute('data-drop-col')!;
    act(() => useUiStore.getState().setView(`col:${id}`));
    await settle();
    expect(screen.getByTestId('sets-inuse').querySelector(`[data-drop-col="${id}"]`)).toBeTruthy();
  });

  it('dragging fonts onto a rail icon opens that pane so they can be dropped', async () => {
    await mount();
    const target = rail('Sets');
    const orig = document.elementFromPoint;
    document.elementFromPoint = () => target;
    act(() => useFaceDragStore.setState({ drag: { rows: [], x: 5, y: 5, over: null, moveFrom: null, move: false } }));
    expect(activePanes()).toEqual(['sets']);
    act(() => useFaceDragStore.setState({ drag: null }));
    document.elementFromPoint = orig;
  });

  it('a rail dot marks a running scan', async () => {
    await mount();
    const { useScanStore } = await import('../../../store/scan');
    const before = useScanStore.getState().scanning;
    act(() => useScanStore.setState({ scanning: true }));
    expect(rail('Nguồn').querySelector('[data-dot=run]')).toBeTruthy();
    act(() => useScanStore.setState({ scanning: before }));
  });

  it('an unplugged drive is marked with a grey "!" on its row', async () => {
    await mount();
    expect(within(pane('sources')).getByRole('button', { name: /^Ổ ngoài/ }).querySelector('.fa-gone')!.textContent).toBe('!');
    expect(within(pane('sources')).getByRole('button', { name: /^Dự án khách/ }).querySelector('.fa-gone')).toBeNull();
  });
});
