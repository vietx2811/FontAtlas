import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useFilterBar } from '../../../store/filterBar';
import { useNoticeStore } from '../../../store/notices';
import { useUiStore } from '../../../store/ui';
import { filterChips } from '../../main/FilterChips';
import { restrictsFaces } from '../../main/FamilyGrid';
import { FilterEditor } from '../FilterEditor';
import { FilterGroups } from '../FilterGroups';
import { HISTOGRAM_DEBOUNCE_MS } from '../useAxisHistograms';

const initial = useUiStore.getState();
const settle = async () => { await act(async () => { await new Promise(r => setTimeout(r, HISTOGRAM_DEBOUNCE_MS + 80)); }); };
const filters = () => useUiStore.getState().filters;
const set = (f: object) => act(() => { useUiStore.getState().setFilters(f); });
const btn = (g: string) => document.querySelector<HTMLButtonElement>(`[data-group="${g}"]`)!;
const pop = () => screen.queryByTestId('group-popover');
const open = async (g: string, api = createMockApi()) => { render(<FilterGroups api={api} count={null} />); fireEvent.click(btn(g)); await settle(); return api; };

describe('filter groups', () => {
  beforeEach(() => { localStorage.clear(); useUiStore.setState(initial, true); useFilterBar.setState({ group: null, pins: [], dropped: null }); useNoticeStore.setState({ notices: [] }); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('four group buttons; each counts only its own active filters', () => {
    render(<FilterGroups api={createMockApi()} count={null} />);
    expect(['category', 'properties', 'language', 'more'].map(g => btn(g).textContent)).toEqual(['Phân loại▾', 'Thuộc tính▾', 'Ngôn ngữ▾', 'Thêm▾']);
    set({ classes: ['serif'], weightClass: [400, 500], italic: true, traits: ['monoline', 'pixel'], langs: [{ code: 'vie', level: 'full' }], color: true, formats: ['otf'] });
    expect(['category', 'properties', 'language', 'more'].map(g => btn(g).textContent)).toEqual(['Phân loại1▾', 'Thuộc tính3▾', 'Ngôn ngữ1▾', 'Thêm3▾']);
    expect(btn('properties').dataset.set).toBe('true');
  });

  it('Esc closes the popover and returns focus; Reset clears only that group, with Undo', async () => {
    await open('category');
    set({ classes: ['serif'], italic: true });
    fireEvent.click(screen.getByTestId('group-reset'));
    expect(filters()).toEqual({ italic: true });
    act(() => { useNoticeStore.getState().notices[0].action!.run(); });
    expect(filters().classes).toEqual(['serif']);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(pop()).toBeNull();
    expect(document.activeElement).toBe(btn('category'));
  });

  it('selected tags sit in a fixed footer: choosing an option neither remounts nor scrolls the body', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'classFacets').mockResolvedValue([{ class: 'serif', count: 2, subclasses: [] }, { class: 'sans', count: 3, subclasses: [] }]);
    await open('category', api);
    const body = screen.getByTestId('popover-body');
    expect(screen.queryByTestId('popover-foot')).toBeNull();
    const tile = screen.getByTestId('class-facet-serif');
    const head = body.querySelector('.fa-fg-head')!;
    body.scrollTop = 37;
    fireEvent.click(tile);
    await settle();
    const foot = screen.getByTestId('popover-foot');
    // Thẻ nằm ở chân, ngoài thân; thân giữ nguyên nút DOM, thứ tự và vị trí cuộn.
    expect(within(foot).getByTestId('group-active').textContent).toMatch(/Serif/i);
    expect(body.contains(foot)).toBe(false);
    expect(body.querySelector('[data-testid="group-active"]')).toBeNull();
    expect(screen.getByTestId('popover-body')).toBe(body);
    expect(screen.getByTestId('class-facet-serif')).toBe(tile);
    expect(body.firstElementChild).toBe(head);
    expect(body.scrollTop).toBe(37);
    // Gỡ thẻ ở chân: chân biến mất, thân vẫn nguyên.
    fireEvent.click(within(foot).getByRole('button', { name: /Serif/i }));
    await settle();
    expect(screen.queryByTestId('popover-foot')).toBeNull();
    expect(body.scrollTop).toBe(37);
  });

  it('category tiles toggle classes; Unknown selects uncertain and unclassified as one chip', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'classFacets').mockResolvedValue([{ class: 'serif', count: 2, subclasses: [] }, { class: 'uncertain', count: 3, subclasses: [] }, { class: 'unclassified', count: 4, subclasses: [] }]);
    await open('category', api);
    const unknown = screen.getByTestId('class-facet-uncertain');
    expect(unknown.closest('label')!.textContent).toBe('?Chưa rõ7');
    fireEvent.click(unknown);
    expect(filters().classes).toEqual(['uncertain', 'unclassified']);
    const chips = filterChips(filters(), [], 'all');
    expect(chips.map(c => c.label)).toEqual(['Chưa rõ']);
    expect(chips[0].remove(filters())).toEqual({});
  });

  it('properties: quick weight, width and x-height buttons toggle ranges; contrast and slant write real filters', async () => {
    await open('properties');
    const p = () => pop()!;
    fireEvent.click(within(p()).getByTestId('preset-light'));
    expect(filters().weightClass).toEqual([100, 300]);
    fireEvent.click(within(p()).getByTestId('preset-light'));
    expect(filters().weightClass).toBeUndefined();
    fireEvent.click(within(p()).getByTestId('preset-wide'));
    fireEvent.click(within(p()).getByTestId('preset-high'));
    fireEvent.click(within(p()).getByTestId('trait-high_contrast'));
    fireEvent.click(within(p()).getByTestId('slant-upright'));
    fireEvent.click(within(p()).getByTestId('slant-back'));
    expect(filters()).toMatchObject({ widthClass: [6, 9], traits: ['high_contrast'], italic: false, rawAxisRanges: [{ axis: 'x_height_em', range: [0.52, 1] }, { axis: 'slant_deg', range: [1, 90] }] });
    expect(filterChips(filters(), [], 'all').map(c => c.label)).toEqual(expect.arrayContaining(['Upright', 'Backslant', 'Contrast Cao']));
  });

  it('properties: other measured axes open inside the popover, and stay there while filtering', async () => {
    await open('properties');
    const stem = () => document.querySelector('[data-section="stem"]');
    fireEvent.click(document.querySelector<HTMLElement>('[data-axis-add="stem"]')!);
    await settle();
    expect(stem()).not.toBeNull();
    expect(useFilterBar.getState().group).toBe('properties');
    fireEvent.click(document.querySelector<HTMLElement>('[data-axis-add="stem"]')!);
    expect(stem()).toBeNull();
    set({ rawAxisRanges: [{ axis: 'stem', range: [0.1, 0.2] }] });
    expect(stem()).not.toBeNull();
  });

  it('properties: slant is three buttons; the angle slider sits under other measurements', async () => {
    await open('properties');
    const sec = document.querySelector('[data-section="slant_deg"]')!;
    expect(sec.querySelectorAll('.fa-fg-opt')).toHaveLength(3);
    expect(sec.querySelector('[data-testid=axis-filter-row]')).toBeNull();
    fireEvent.click(document.querySelector<HTMLElement>('[data-axis-add="slant_deg"]')!);
    expect(document.querySelector('.fa-fg-other [data-section="slant_deg"]')).not.toBeNull();
  });

  it('language: opens straight onto the chips (Latin first, Vietnamese first), no extra click; Vietnamese keeps its full/near level', async () => {
    await open('language');
    const chips = () => [...document.querySelectorAll<HTMLElement>('.fa-lang-chips [data-code]')];
    expect(document.querySelector<HTMLElement>('[data-script]')!.dataset.script).toBe('latin');
    expect(chips()[0].dataset.code).toBe('vie');
    fireEvent.click(chips()[0]);
    expect(filters().langs).toEqual([{ code: 'vie', level: 'full' }]);
    fireEvent.click(screen.getByTestId('lang-level-near'));
    expect(filters().langs).toEqual([{ code: 'vie', level: 'near' }]);
    fireEvent.click(chips()[0]);
    expect(filters().langs).toBeUndefined();
  });

  it('language: script column, other scripts hide Latin; "Recent" is first once something was picked and opens first', async () => {
    await open('language');
    const scripts = [...document.querySelectorAll<HTMLElement>('[data-script]')].map(b => b.dataset.script);
    expect(scripts[0]).toBe('latin');
    expect(scripts).not.toContain('recent');
    if (scripts.includes('cyrillic')) {
      fireEvent.click(document.querySelector<HTMLElement>('[data-script="cyrillic"]')!);
      expect(document.querySelector('.fa-lang-chips [data-code="vie"]')).toBeNull();
    }
    fireEvent.click(document.querySelector<HTMLElement>('[data-script="latin"]')!);
    fireEvent.click(document.querySelector<HTMLElement>('.fa-lang-chips [data-code="fra"]')!);
    await settle();
    expect([...document.querySelectorAll<HTMLElement>('[data-script]')].map(b => b.dataset.script)[0]).toBe('recent');
    expect(document.querySelector('[data-script="latin"]')!.getAttribute('aria-current')).toBe('true'); // không nhảy sang Gần đây giữa chừng
  });

  it('more: OpenType, color, format and styles write the new query keys', async () => {
    await open('more');
    await settle(); // OpenType tự lấy số đếm sau khi cột hiện ra
    fireEvent.click(screen.getByTestId('ot-liga'));
    fireEvent.click(screen.getByTestId('ot-onum'));
    fireEvent.click(screen.getByRole('radio', { checked: false }));
    expect(filters().otMode).toBe('any');
    fireEvent.click(screen.getByTestId('tech-color'));
    fireEvent.click(screen.getByTestId('format-otf'));
    fireEvent.click(screen.getByTestId('styles-32'));
    expect(filters()).toMatchObject({ otFeatures: ['liga', 'onum'], color: true, formats: ['otf'], styleCount: [32, 9999] });
    fireEvent.click(screen.getByTestId('ot-onum'));
    expect(filters().otMode).toBeUndefined();
    expect(filterChips(filters(), [], 'all').map(c => c.label)).toEqual(expect.arrayContaining(['Ligatures', 'Color', 'OTF', '32+ kiểu']));
  });

  it('more: sections without data stay hidden', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'filterFacets').mockResolvedValue({ otFeatures: [], colorNo: 9, colorYes: 0, formats: [] });
    await open('more', api);
    expect(document.querySelector('[data-section="ot"]')).toBeNull();
    expect(document.querySelector('[data-section="format"]')).toBeNull();
    expect(screen.queryByTestId('tech-color')).toBeNull();
    expect(screen.getByTestId('tech-variable')).toBeTruthy();
  });

  it('a pinned filter gets its own button, is remembered, and can be reordered', async () => {
    await open('more');
    fireEvent.click(screen.getByTestId('pin-license'));
    fireEvent.click(screen.getByTestId('pin-styles'));
    expect(useFilterBar.getState().pins).toEqual(['license', 'styles']);
    expect(JSON.parse(localStorage.getItem('fa.filterPins')!)).toEqual(['license', 'styles']);
    fireEvent.keyDown(btn('pin:styles'), { key: 'ArrowLeft', altKey: true });
    expect([...document.querySelectorAll<HTMLElement>('[data-pin]')].map(b => b.dataset.pin)).toEqual(['styles', 'license']);
    fireEvent.click(btn('pin:license'));
    expect(pop()!.dataset.type).toBe('pin:license');
    fireEvent.click(within(pop()!).getByTestId('pin-license'));
    expect(useFilterBar.getState().pins).toEqual(['styles']);
    expect(pop()).toBeNull();
  });

  it('a family query is narrowed by the new measured filters', () => {
    for (const q of [{ otFeatures: ['liga'] }, { color: true }, { formats: ['otf'] }, { traits: ['pixel'] }]) expect(restrictsFaces(q), JSON.stringify(q)).toBe(true);
    expect(restrictsFaces({ styleCount: [2, 4] })).toBe(false); // đi bằng FamilyQuery.styleCount
  });

  it('the chip popover for contrast traits can still remove them', () => {
    set({ traits: ['monoline'] });
    render(<FilterEditor api={createMockApi()} type="traits" />);
    fireEvent.click(screen.getByTestId('trait-monoline'));
    expect(filters().traits).toBeUndefined();
  });
});
