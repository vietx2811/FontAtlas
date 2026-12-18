import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useFilterBar } from '../../../store/filterBar';
import { useNoticeStore } from '../../../store/notices';
import { useUiStore } from '../../../store/ui';
import { filterChips } from '../../main/FilterChips';
import { ALL_AXES } from '../axisGroups';
import { ANNOUNCE_MS, FilterGroups } from '../FilterGroups';
import { SearchField } from '../../main/SearchField';
import { FilterEditor } from '../FilterEditor';
import { DRAG_EMIT_MS, KEY_COMMIT_MS, RangeSlider } from '../RangeSlider';
import { HISTOGRAM_DEBOUNCE_MS } from '../useAxisHistograms';

const initial = useUiStore.getState();
const settle = async (ms = HISTOGRAM_DEBOUNCE_MS + 50) => { await act(async () => { await new Promise(r => setTimeout(r, ms)); }); };
const filters = () => useUiStore.getState().filters;
const set = (f: object) => act(() => { useUiStore.getState().setFilters(f); });
const reset = () => { localStorage.clear(); useUiStore.setState(initial, true); useFilterBar.setState({ group: null, pins: [], dropped: null }); useNoticeStore.setState({ notices: [] }); };
const mount = (api = createMockApi(), count: number | null = 9) => render(<FilterGroups api={api} count={count} />);
const group = (g: string) => document.querySelector<HTMLButtonElement>(`[data-group="${g}"]`)!;
const openGroup = async (g: string) => { fireEvent.click(group(g)); await settle(); };
const removeBtn = (id: string) => document.querySelector<HTMLButtonElement>(`[data-chip-remove="${id}"]`)!;

describe('filter group bar', () => {
  beforeEach(reset);
  afterEach(() => { vi.restoreAllMocks(); });

  it('has no chip row: the group button counts, and Clear all shows only while filtering', () => {
    mount();
    expect(screen.queryByTestId('filter-clear-all')).toBeNull();
    set({ classes: ['serif'], weightClass: [400, 700] });
    expect(document.querySelector('[data-chip]')).toBeNull();
    expect(group('category').querySelector('.fa-fg-n')?.textContent).toBe('1');
    fireEvent.click(screen.getByTestId('filter-clear-all'));
    expect(filters()).toEqual({});
    expect(screen.queryByTestId('filter-clear-all')).toBeNull();
  });

  it('a group popover lists what it is filtering and removes one item at a time, with Undo', async () => {
    mount();
    set({ italic: true, license: ['ofl'], tagIds: [1], favoritesOnly: true });
    await openGroup('google'); // một nút "Tags": tag của bạn nằm cùng nhóm với tag có sẵn
    expect([...document.querySelectorAll<HTMLElement>('[data-chip-remove]')].map(b => b.dataset.chipRemove)).toEqual(['tag:1']);
    fireEvent.click(removeBtn('tag:1'));
    expect(filters().tagIds).toBeUndefined();
    act(() => { useNoticeStore.getState().notices[0].action!.run(); });
    expect(filters().tagIds).toEqual([1]);
    await openGroup('more');
    const ids = [...document.querySelectorAll<HTMLElement>('[data-chip-remove]')].map(b => b.dataset.chipRemove);
    expect(ids).toEqual(expect.arrayContaining(['license:ofl', 'favorites']));
    expect(ids).not.toContain('italic'); // thuộc Properties
    expect(ids).not.toContain('tag:1'); // thuộc Tags
    fireEvent.click(removeBtn('license:ofl'));
    expect(filters().license).toBeUndefined();
    act(() => { useNoticeStore.getState().notices[0].action!.run(); });
    expect(filters().license).toEqual(['ofl']);
  });

  it('removing a range with a key step still pending never writes its value back', async () => {
    mount();
    set({ weightClass: [400, 700] });
    await openGroup('properties');
    fireEvent.keyDown(document.querySelector<HTMLElement>('[data-section="weight_class"] [data-testid=rs-lo]')!, { key: 'ArrowRight' });
    fireEvent.click(removeBtn('weightClass'));
    await settle(KEY_COMMIT_MS + 60);
    expect(filters().weightClass).toBeUndefined();
  });

  it('only the newest undo toast stays, so Undo restores the last removal (even with the same wording)', () => {
    mount();
    set({ italic: true });
    fireEvent.click(screen.getByTestId('filter-clear-all'));
    set({ license: ['ofl'] });
    fireEvent.click(screen.getByTestId('filter-clear-all'));
    const notices = useNoticeStore.getState().notices;
    expect(notices).toHaveLength(1);
    act(() => { notices[0].action!.run(); });
    expect(filters()).toEqual({ license: ['ofl'] });
  });

  it('Esc is left to a text field that still has text (search, language search); elsewhere it closes the popover', async () => {
    render(<><SearchField /><FilterGroups api={createMockApi()} count={1} /></>);
    await openGroup('language');
    await settle(250);
    const langSearch = screen.getByTestId('group-popover').querySelector<HTMLInputElement>('.fa-lang-search')!;
    fireEvent.change(langSearch, { target: { value: 'fr' } });
    fireEvent.keyDown(langSearch, { key: 'Escape' });
    expect(screen.queryByTestId('group-popover')).not.toBeNull();
    const box = screen.getByLabelText('Tìm font') as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'ab' } });
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(box.value).toBe('');
    expect(screen.queryByTestId('group-popover')).not.toBeNull();
    fireEvent.change(langSearch, { target: { value: '' } });
    fireEvent.keyDown(langSearch, { key: 'Escape' });
    expect(screen.queryByTestId('group-popover')).toBeNull();
  });

  it('the popover background is a token from index.css', () => {
    const css = readFileSync(join(__dirname, '../filterBar.css'), 'utf8');
    const token = /\.fa-fb-pop \{[^}]*background:\s*var\((--[a-z0-9-]+)\)/.exec(css)?.[1];
    expect(readFileSync(join(__dirname, '../../../index.css'), 'utf8')).toMatch(new RegExp(`\\s${token}:`));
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

  it('a measured axis shows no placeholder range before the library range arrives', async () => {
    const api = createMockApi();
    render(<FilterEditor api={api} type="stem" />);
    expect(document.querySelector('input')).toBeNull();
    expect(screen.getByRole('status').getAttribute('aria-label')).toMatch(/khoảng của thư viện/);
    await settle();
    expect(document.querySelectorAll('input[type=range], [data-testid=axis-edit]').length).toBeGreaterThan(0);
  });

  it('the match count is announced only while filtering and only after it stops changing', async () => {
    const api = createMockApi();
    const view = mount(api, 9);
    await settle(ANNOUNCE_MS + 60);
    expect(screen.getByTestId('fbar-announce').textContent).toBe('');
    set({ italic: true });
    await settle(ANNOUNCE_MS + 60);
    expect(screen.getByTestId('fbar-announce').textContent).toBe('9 font khớp');
    for (const n of [7, 5, 3]) view.rerender(<FilterGroups api={api} count={n} />);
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

  it('Weight keeps technical terms out of the labels, hops 100 per arrow key; wght toggles varAxisMatch', async () => {
    await axis('weight_class');
    expect(document.querySelector('.fa-axrow-head')?.textContent).not.toMatch(/OS\/2|wght/);
    expect(screen.getByTestId('varmatch-wght').textContent).toBe('VAR');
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
    expect(document.querySelector('.fa-axrow-head')?.textContent).not.toMatch(/measured/);
    fireEvent.click(screen.getByTestId('axis-edit'));
    const [lo, hi] = document.querySelectorAll<HTMLInputElement>('input[type=text]');
    const a = Number(lo.value.replace(',', '.')); const b = Number(hi.value.replace(',', '.'));
    fireEvent.change(lo, { target: { value: String((a + b) / 2).replace('.', ',') } }); fireEvent.keyDown(lo, { key: 'Enter' });
    expect(filters().rawAxisRanges?.[0].axis).toBe('stem');
    fireEvent.change(lo, { target: { value: String(a).replace('.', ',') } }); fireEvent.keyDown(lo, { key: 'Enter' });
    expect(filters().rawAxisRanges ?? []).toEqual([]);
  });

  it.each([['x_height_em', 'X-height', /^\d+% – \d+%$/], ['contrast', 'Contrast', /^1:[\d.,]+ – 1:[\d.,]+$/], ['slant_deg', 'Slant', /° – .*°$/]])('%s: plain name, readable units, no number boxes', async (id, name, words) => {
    await axis(id);
    expect(document.querySelector('.fa-axis-name')?.textContent).toBe(name);
    expect(document.querySelector('.fa-axrow-words')?.textContent).toMatch(words);
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
  });

  it('an end left at the display edge (p1–p99) is stored as the TRUE extreme', async () => {
    const api = createMockApi();
    const real = await api.axisHistogram();
    vi.spyOn(api, 'axisHistogram').mockResolvedValue(real.map(h => (h.axis === 'stem' ? { ...h, lo: 0.1, hi: 0.2 } : h)));
    vi.spyOn(api, 'axisStats').mockResolvedValue([{ axis: 'stem', unit: 'ratio', count: 13, min: 0.0504, max: 0.3009, p1: 0.1, p99: 0.2, p33: 0.13, p50: 0.15, p67: 0.17 }]);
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
    const names = [...document.querySelectorAll('.fa-fg-tname, .fa-sub-opts label')].map(l => l.textContent!.replace(/\d+$/, '').trim());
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
    expect(filters().certainOnly).toBe(true); // MỘT công tắc: bật cả hai cờ
    set({ classes: ['display'], confidentOnly: true, certainOnly: true }); await settle();
    fireEvent.click(screen.getByTestId('adv-hybrid')); await settle();
    expect(filters().includeSecondary).toBe(true);
    const q = spy.mock.calls.at(-1)![0] as Record<string, unknown>;
    expect(q).toMatchObject({ includeSecondary: true, confidentOnly: true });
    expect((spy.mock.calls.at(-1)![0] as Record<string, unknown>).certainOnly).toBe(true); // gửi xuống backend
    expect(q.classes).toBeUndefined();
    expect(filterChips(filters(), [], 'all')).toHaveLength(3); // display + hybrid + certain-only (một chip)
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
