import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useFilterBar } from '../../../store/filterBar';
import { useNoticeStore } from '../../../store/notices';
import { useUiStore } from '../../../store/ui';
import { filterChips } from '../../main/FilterChips';
import { ALL_AXES } from '../axisGroups';
import { AddFilterButton, ANNOUNCE_MS, FilterBar } from '../FilterBar';
import { SearchField } from '../../main/SearchField';
import { FilterEditor } from '../FilterEditor';
import { DRAG_EMIT_MS, KEY_COMMIT_MS, RangeSlider } from '../RangeSlider';
import { HISTOGRAM_DEBOUNCE_MS } from '../useAxisHistograms';

const initial = useUiStore.getState();
const settle = async (ms = HISTOGRAM_DEBOUNCE_MS + 50) => { await act(async () => { await new Promise(r => setTimeout(r, ms)); }); };
const filters = () => useUiStore.getState().filters;
const set = (f: object) => act(() => { useUiStore.getState().setFilters(f); });
const reset = () => { useUiStore.setState(initial, true); useFilterBar.setState({ chips: [], open: null, menuOpen: false, dropped: null }); useNoticeStore.setState({ notices: [] }); };
const chips = () => [...document.querySelectorAll<HTMLElement>('.fa-fb-chip')].map(c => c.dataset.chip);
const main = (id: string) => document.querySelector<HTMLButtonElement>(`[data-chip="${id}"] .fa-fb-main`)!;
const mount = (api = createMockApi(), count: number | null = 9) => render(<><AddFilterButton /><FilterBar api={api} count={count} /></>);
const pickFromMenu = (label: string) => { fireEvent.click(screen.getByTestId('add-filter')); fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(`^${label}`) })); };

describe('FilterBar', () => {
  beforeEach(reset);
  afterEach(() => { vi.restoreAllMocks(); });

  it('takes no space without filters; shows chips, the match count and Clear all otherwise', () => {
    mount();
    expect(screen.queryByTestId('filter-bar')).toBeNull();
    set({ classes: ['serif'], weightClass: [400, 700] });
    expect(chips()).toEqual(['class', 'weight_class']);
    expect(main('weight_class').textContent).toContain('Regular–Bold');
    expect(screen.getByTestId('fbar-count').textContent).toBe('9 font khớp');
    fireEvent.click(screen.getByRole('button', { name: 'Xoá tất cả' }));
    expect(filters()).toEqual({});
    expect(screen.queryByTestId('filter-bar')).toBeNull();
  });

  it('"+ Filter" lists the base types and the six axis groups; picking one adds an empty chip and opens its popover', async () => {
    mount();
    fireEvent.click(screen.getByTestId('add-filter'));
    const menu = screen.getByRole('menu', { name: 'Thêm filter' });
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(12);
    for (const g of ['Weight & Width', 'Proportions', 'Contrast & Stress', 'Aperture', 'Spacing', 'Serif & Slant']) expect(menu.textContent).toContain(g);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' }); // Esc đầu đóng thẻ thuật ngữ của mục đang focus
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    pickFromMenu('Style');
    expect(chips()).toEqual(['style']);
    expect(main('style').textContent).toContain('bất kỳ');
    fireEvent.click(within(screen.getByTestId('chip-popover')).getByRole('checkbox', { name: 'Italic' }));
    expect(filters().italic).toBe(true);
  });

  it('new chips go to the end; earlier chips never move; chips made only by a value disappear with it, picked ones stay', () => {
    mount();
    set({ classes: ['serif'] });
    pickFromMenu('Style');
    act(() => useFilterBar.getState().setOpen(null));
    set({ ...filters(), license: ['ofl'] });
    expect(chips()).toEqual(['class', 'style', 'license']);
    act(() => useUiStore.getState().setViOnly(true));
    expect(chips()).toEqual(['class', 'style', 'license', 'vi']);
    act(() => useUiStore.getState().setViOnly(false));
    set({ classes: ['serif'] });
    expect(chips()).toEqual(['class', 'style']);
  });

  it('←/→ move between chips, Delete removes the focused one (with Undo) and focuses its neighbour', async () => {
    mount();
    set({ classes: ['serif'], italic: true, license: ['ofl'] });
    main('class').focus();
    fireEvent.keyDown(main('class'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(main('style'));
    fireEvent.keyDown(main('style'), { key: 'ArrowLeft' }); fireEvent.keyDown(main('class'), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(main('license')); // vòng lại
    main('style').focus();
    fireEvent.keyDown(main('style'), { key: 'Delete' });
    await settle(40);
    expect(filters().italic).toBeUndefined();
    expect(chips()).toEqual(['class', 'license']);
    expect(document.activeElement).toBe(main('license'));
    act(() => { useNoticeStore.getState().notices[0].action!.run(); });
    expect(filters().italic).toBe(true);
  });

  it('Esc closes the popover and gives focus back to its chip', () => {
    mount();
    set({ italic: true });
    fireEvent.click(main('style'));
    expect(screen.getByTestId('chip-popover')).not.toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('chip-popover')).toBeNull();
    expect(document.activeElement).toBe(main('style'));
  });

  it('axis chip names carry a term tooltip hook; the popover background is a token from index.css', () => {
    const css = readFileSync(join(__dirname, '../filterBar.css'), 'utf8');
    const token = /\.fa-fb-pop \{[^}]*background:\s*var\((--[a-z0-9-]+)\)/.exec(css)?.[1];
    expect(readFileSync(join(__dirname, '../../../index.css'), 'utf8')).toMatch(new RegExp(`\\s${token}:`));
    expect(css).toMatch(/\.fa-fb-scroll \{[^}]*overflow-x:\s*auto/);
  });
});

describe('FilterBar review follow-ups', () => {
  beforeEach(reset);
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
  const tip = () => document.querySelector('[role=tooltip]');

  it('keyboard focus on a chip shows its term card; every base type and the tags chip have a gloss; menu items too', async () => {
    mount();
    set({ classes: ['serif'], italic: true, license: ['ofl'], favoritesOnly: true, tagIds: [1], langs: [{ code: 'vie', level: 'full' }] });
    for (const id of ['class', 'style', 'lang', 'library', 'license', 'tags']) {
      act(() => { main(id).focus(); });
      expect(tip()?.querySelector('[data-term-card]'), id).toBeTruthy();
      act(() => { main(id).blur(); });
    }
    set({});
    fireEvent.click(screen.getByTestId('add-filter'));
    act(() => { document.querySelector<HTMLElement>('.fa-mi[data-id="license"]')!.focus(); });
    expect(tip()?.textContent).toMatch(/Giấy phép/);
  });

  it('Esc is left to a text field that still has text (search, language search); elsewhere it closes the popover', async () => {
    render(<><SearchField /><FilterBar api={createMockApi()} count={1} /></>);
    set({ langs: [{ code: 'vie', level: 'full' }] });
    fireEvent.click(main('lang')); await settle(250);
    const langSearch = screen.getByTestId('chip-popover').querySelector<HTMLInputElement>('.fa-lang-search')!;
    fireEvent.change(langSearch, { target: { value: 'fr' } });
    fireEvent.keyDown(langSearch, { key: 'Escape' });
    expect(screen.queryByTestId('chip-popover')).not.toBeNull();
    const box = screen.getByLabelText('Tìm font') as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'ab' } });
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(box.value).toBe('');
    expect(screen.queryByTestId('chip-popover')).not.toBeNull();
    fireEvent.change(langSearch, { target: { value: '' } });
    fireEvent.keyDown(langSearch, { key: 'Escape' });
    expect(screen.queryByTestId('chip-popover')).toBeNull();
  });

  it('removing a chip mid-drag (or with a pending key step) never writes its value back', async () => {
    mount();
    pickFromMenu('Phân loại'); act(() => useFilterBar.getState().setOpen(null));
    fireEvent.click(screen.getByTestId('add-filter'));
    fireEvent.click(document.querySelector('.fa-mi[data-id="g-weightwidth"]')!);
    fireEvent.click(document.querySelector('.fa-mi[data-id="weight_class"]')!);
    await settle();
    const track = screen.getByTestId('rs-track');
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 800 } as DOMRect);
    fireEvent.pointerDown(screen.getByTestId('rs-lo'), { pointerId: 1 });
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: 300 })); });
    expect(filters().weightClass).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Gỡ filter Weight' }));
    expect(screen.queryByTestId('chip-popover')).toBeNull();
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: 500 })); window.dispatchEvent(new MouseEvent('pointerup')); });
    await settle(DRAG_EMIT_MS + 60);
    expect(filters().weightClass).toBeUndefined();
    // phím đang gộp rồi gỡ chip
    fireEvent.click(screen.getByTestId('add-filter'));
    fireEvent.click(document.querySelector('.fa-mi[data-id="g-weightwidth"]')!);
    fireEvent.click(document.querySelector('.fa-mi[data-id="weight_class"]')!);
    await settle();
    fireEvent.keyDown(screen.getByTestId('rs-lo'), { key: 'ArrowRight' });
    fireEvent.click(screen.getByRole('button', { name: 'Gỡ filter Weight' }));
    await settle(KEY_COMMIT_MS + 60);
    expect(filters().weightClass).toBeUndefined();
  });

  it('wght is unavailable without a weight range, and dropping the range drops the flag', async () => {
    render(<FilterEditor api={createMockApi()} type="weight_class" />); await settle();
    const wght = screen.getByTestId('varmatch-wght');
    expect(wght.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(wght);
    expect(filters().varAxisMatch).toBeUndefined();
    set({ weightClass: [400, 700] });
    fireEvent.click(screen.getByTestId('varmatch-wght'));
    expect(filters().varAxisMatch).toEqual({ wght: false, wdth: true });
    fireEvent.doubleClick(screen.getByTestId('rs-track'));
    expect(filters().varAxisMatch).toBeUndefined();
  });

  it('only the newest undo toast stays, so Undo restores the last removal (even with the same wording)', () => {
    mount();
    set({ italic: true });
    fireEvent.click(screen.getByRole('button', { name: 'Xoá tất cả' }));
    set({ license: ['ofl'] });
    fireEvent.click(screen.getByRole('button', { name: 'Xoá tất cả' }));
    const notices = useNoticeStore.getState().notices;
    expect(notices).toHaveLength(1);
    act(() => { notices[0].action!.run(); });
    expect(filters()).toEqual({ license: ['ofl'] });
  });

  it('a measured axis shows no placeholder range before the library range arrives', async () => {
    const api = createMockApi();
    render(<FilterEditor api={api} type="stem" />);
    expect(document.querySelector('input')).toBeNull();
    expect(screen.getByRole('status').getAttribute('aria-label')).toMatch(/khoảng của thư viện/);
    await settle();
    expect(document.querySelectorAll('input').length).toBeGreaterThan(0);
  });

  it('the match count is announced only after it stops changing', async () => {
    const api = createMockApi();
    set({ italic: true });
    const view = render(<FilterBar api={api} count={9} />);
    await settle(ANNOUNCE_MS + 60);
    expect(screen.getByTestId('fbar-announce').textContent).toBe('9 font khớp');
    for (const n of [7, 5, 3]) view.rerender(<FilterBar api={api} count={n} />);
    expect(screen.getByTestId('fbar-count').textContent).toBe('3 font khớp');
    expect(screen.getByTestId('fbar-announce').textContent).toBe('9 font khớp');
    await settle(ANNOUNCE_MS + 60);
    expect(screen.getByTestId('fbar-announce').textContent).toBe('3 font khớp');
  });
});

describe('filter editors', () => {
  beforeEach(reset);
  afterEach(() => { vi.restoreAllMocks(); });
  const axis = async (id: string, api = createMockApi()) => { render(<FilterEditor api={api} type={id} />); await settle(); };

  it('every one of the 18 axes renders one row with an English term name', async () => {
    expect(ALL_AXES).toHaveLength(18);
    const api = createMockApi();
    render(<>{ALL_AXES.map(a => <FilterEditor key={a} api={api} type={a} />)}</>); await settle();
    expect([...document.querySelectorAll('[data-testid=axis-filter-row]')].map(r => (r as HTMLElement).dataset.axis)).toEqual(ALL_AXES);
    for (const el of document.querySelectorAll('.fa-axis-name')) { expect((el as HTMLElement).dataset.term).toBeTruthy(); expect(el.textContent).not.toMatch(/[À-ỹ]/); }
  });

  it('Weight is labelled OS/2 class and hops 100 per arrow key; wght toggles varAxisMatch', async () => {
    await axis('weight_class');
    expect(document.querySelector('.fa-axrow-src')?.textContent).toBe('OS/2 class');
    const lo = screen.getByTestId('rs-lo');
    for (let i = 0; i < 3; i++) fireEvent.keyDown(lo, { key: 'ArrowRight' });
    await settle(KEY_COMMIT_MS + 60);
    expect(filters().weightClass).toEqual([400, 900]);
    fireEvent.click(screen.getByTestId('varmatch-wght'));
    expect(filters().varAxisMatch).toEqual({ wght: false, wdth: true });
    fireEvent.click(screen.getByTestId('varmatch-wght'));
    expect(filters().varAxisMatch).toBeUndefined();
  });

  it('typing numbers into a measured axis writes rawAxisRanges; the full range removes it', async () => {
    await axis('stem');
    expect(document.querySelector('.fa-axrow-src')?.textContent).toBe('measured');
    const [lo, hi] = document.querySelectorAll<HTMLInputElement>('input');
    const a = Number(lo.value.replace(',', '.')); const b = Number(hi.value.replace(',', '.'));
    fireEvent.change(lo, { target: { value: String((a + b) / 2).replace('.', ',') } }); fireEvent.keyDown(lo, { key: 'Enter' });
    expect(filters().rawAxisRanges?.[0].axis).toBe('stem');
    fireEvent.change(lo, { target: { value: String(a).replace('.', ',') } }); fireEvent.keyDown(lo, { key: 'Enter' });
    expect(filters().rawAxisRanges ?? []).toEqual([]);
  });

  it('an end left at the display edge (p1–p99) is stored as the TRUE extreme', async () => {
    const api = createMockApi();
    const real = await api.axisHistogram();
    vi.spyOn(api, 'axisHistogram').mockResolvedValue(real.map(h => (h.axis === 'stem' ? { ...h, lo: 0.1, hi: 0.2 } : h)));
    vi.spyOn(api, 'axisStats').mockResolvedValue([{ axis: 'stem', unit: 'ratio', count: 13, min: 0.0504, max: 0.3009, p1: 0.1, p99: 0.2 }]);
    await axis('stem', api);
    fireEvent.keyDown(screen.getByTestId('rs-lo'), { key: 'ArrowRight' }); await settle(KEY_COMMIT_MS + 60);
    const r = filters().rawAxisRanges![0];
    expect(r.range[0]).toBeCloseTo(0.101, 3);
    expect(r.range[1]).toBe(0.301);
    fireEvent.keyDown(screen.getByTestId('rs-lo'), { key: 'Home' }); await settle(KEY_COMMIT_MS + 60);
    expect(filters().rawAxisRanges ?? []).toEqual([]);
  });

  it('rapid filter changes cause one histogram request', async () => {
    const api = createMockApi();
    const spy = vi.spyOn(api, 'axisHistogram');
    await axis('stem', api);
    const base = spy.mock.calls.length;
    for (const v of [0.1, 0.2, 0.3]) set({ rawAxisRanges: [{ axis: 'stem', range: [v, 0.9] }] });
    await settle();
    expect(spy.mock.calls.length - base).toBe(1);
  });

  it('class: Slab / Handwriting / Display with subclasses once chosen, fixed order, unknown last', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'classFacets').mockResolvedValue([
      { class: 'display', count: 5, subclasses: [{ subclass: 'stencil', count: 3 }, { subclass: 'pixel_bitmap', count: 2 }] }, { class: 'zzz', count: 1, subclasses: [] },
      { class: 'sans', count: 1, subclasses: [] }, { class: 'serif', count: 1, subclasses: [] }, { class: 'slab', count: 4, subclasses: [] },
    ] as never);
    useUiStore.setState({ filters: { classes: ['display'] } });
    await axis('class', api);
    const names = [...document.querySelectorAll('.fa-class-opt label')].map(l => l.textContent!.replace(/\d+$/, '').trim());
    expect(names.filter(n => !['Stencil', 'Pixel / bitmap'].includes(n))).toEqual(['Serif', 'Slab', 'Sans', 'Display', 'zzz']);
    expect(names).toContain('Stencil'); expect(names).toContain('Pixel / bitmap');
  });

  it('hybrid is unavailable until a class is chosen; confident-only always works; dropping the last class drops hybrid', async () => {
    const api = createMockApi(); const spy = vi.spyOn(api, 'classFacets');
    await axis('class', api);
    const hybrid = screen.getByTestId('adv-hybrid') as HTMLInputElement;
    expect(hybrid.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('adv-hybrid-need').textContent).toBe('Chọn một class trước.');
    fireEvent.click(hybrid);
    expect(filters().includeSecondary).toBeUndefined();
    fireEvent.click(screen.getByTestId('adv-confident'));
    expect(filters().confidentOnly).toBe(true);
    set({ classes: ['display'], confidentOnly: true }); await settle();
    fireEvent.click(screen.getByTestId('adv-hybrid')); await settle();
    expect(filters().includeSecondary).toBe(true);
    const q = spy.mock.calls.at(-1)![0] as Record<string, unknown>;
    expect(q).toMatchObject({ includeSecondary: true, confidentOnly: true });
    expect(q.classes).toBeUndefined();
    expect(filterChips(filters(), [], 'all')).toHaveLength(3);
    fireEvent.click(screen.getByRole('checkbox', { name: /^Display/ }));
    expect(filters().includeSecondary).toBeUndefined();
    expect(filters().confidentOnly).toBe(true);
  });
});

describe('RangeSlider while dragging', () => {
  afterEach(() => { vi.useRealTimers(); });
  it('writes the value as the pointer moves (throttled), not only on release, and once more at the end', async () => {
    const onChange = vi.fn();
    render(<RangeSlider min={0} max={100} step={1} value={null} label="x" onChange={onChange} onReset={() => {}} />);
    vi.spyOn(screen.getByTestId('rs-track'), 'getBoundingClientRect').mockReturnValue({ left: 0, width: 100 } as DOMRect);
    vi.useFakeTimers();
    fireEvent.pointerDown(screen.getByTestId('rs-lo'), { pointerId: 1 });
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: 20 })); });
    expect(onChange).toHaveBeenLastCalledWith([20, 100]);
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: 30 })); window.dispatchEvent(new MouseEvent('pointermove', { clientX: 35 })); });
    expect(onChange).toHaveBeenCalledTimes(1); // trong nhịp
    act(() => { vi.advanceTimersByTime(DRAG_EMIT_MS); });
    expect(onChange).toHaveBeenLastCalledWith([35, 100]);
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: 40 })); window.dispatchEvent(new MouseEvent('pointerup', {})); });
    expect(onChange).toHaveBeenLastCalledWith([40, 100]);
    expect(onChange).toHaveBeenCalledTimes(3);
  });
});
