import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useFilterBar } from '../../../store/filterBar';
import { useUiStore } from '../../../store/ui';
import { useTagsStore } from '../../../store/tags';
import { filterChips } from '../../main/FilterChips';
import { restrictsFaces } from '../../main/FamilyGrid';
import { FilterGroups } from '../FilterGroups';
import { HISTOGRAM_DEBOUNCE_MS } from '../useAxisHistograms';

const initial = useUiStore.getState();
const settle = async () => { await act(async () => { await new Promise(r => setTimeout(r, HISTOGRAM_DEBOUNCE_MS + 80)); }); };
const filters = () => useUiStore.getState().filters;
const set = (f: object) => act(() => { useUiStore.getState().setFilters(f); });
const btn = () => document.querySelector<HTMLButtonElement>('[data-group="google"]');
const chip = (path: string) => screen.getByTestId(`gftag-${path}`);
const open = async (counts = [{ path: '/Expressive/Calm', count: 3 }]) => {
  const api = createMockApi();
  const facets = vi.spyOn(api, 'gfTagFacets').mockResolvedValue(counts);
  render(<FilterGroups api={api} count={null} />);
  fireEvent.click(btn()!);
  await settle();
  return { api, facets };
};

describe('lọc theo tag Google Fonts', () => {
  beforeEach(() => { localStorage.clear(); useUiStore.setState(initial, true); useFilterBar.setState({ group: null, pins: [], dropped: null }); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('mỗi tag đang chọn là một chip gỡ được, và lưới thẻ họ coi đó là bộ lọc theo face', () => {
    const chips = filterChips({ gfTags: ['/Expressive/Calm', '/Sans/Humanist'] });
    expect(chips.map(c => c.label)).toEqual(['Tags: Calm', 'Tags: Humanist']);
    expect(chips[0]!.remove({ gfTags: ['/Expressive/Calm', '/Sans/Humanist'] })).toEqual({ gfTags: ['/Sans/Humanist'] });
    expect(chips[0]!.remove({ gfTags: ['/Expressive/Calm'] })).toEqual({});
    expect(restrictsFaces({ gfTags: ['/Expressive/Calm'] })).toBe(true);
  });

  it('nút "Tags" đếm tag đang chọn; có cả ở trang Google Fonts', () => {
    render(<FilterGroups api={createMockApi()} count={null} />);
    expect(btn()!.textContent).toBe('Tags▾');
    set({ gfTags: ['/Expressive/Calm', '/Sans/Humanist'] });
    expect(btn()!.textContent).toBe('Tags2▾');
    act(() => { useUiStore.setState({ view: 'gf' }); });
    expect(btn()!.textContent).toBe('Tags2▾');
  });

  it('popover: tên tiếng Anh kèm số đếm, tag không có kết quả bị mờ, bấm để bật/tắt', async () => {
    await open();
    expect(chip('/Expressive/Calm').textContent).toBe('Calm3');
    expect(chip('/Expressive/Calm').dataset.zero).toBeUndefined();
    expect(chip('/Expressive/Loud').textContent).toBe('Loud0');
    expect(chip('/Expressive/Loud').dataset.zero).toBe('true');
    fireEvent.click(chip('/Expressive/Calm'));
    expect(filters().gfTags).toEqual(['/Expressive/Calm']);
    expect(chip('/Expressive/Calm').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(chip('/Expressive/Calm'));
    expect(filters().gfTags).toBeUndefined();
  });

  it('cột Kiểu chia hàng Sans/Serif/Slab/Script; "Theo mùa" thu gọn cho tới khi mở hoặc đang lọc', async () => {
    await open();
    const rows = [...document.querySelectorAll('[data-gft-sub]')].map(el => el.getAttribute('data-gft-sub'));
    expect(rows).toEqual(['Sans', 'Serif', 'Slab', 'Script'].filter(r => rows.includes(r)));
    expect(within(document.querySelector<HTMLElement>('[data-gft-sub="Sans"]')!).getByTestId('gftag-/Sans/Humanist')).toBeTruthy();
    expect(screen.queryByTestId('gftag-/Seasonal/Diwali')).toBeNull();
    fireEvent.click(screen.getByTestId('gft-seasonal'));
    expect(chip('/Seasonal/Diwali')).toBeTruthy();
  });

  it('tên nhóm tiếng Anh; nghĩa tiếng Việt ở tooltip, cả tên Sans/Serif/Slab/Script', async () => {
    await open();
    expect([...document.querySelectorAll('.fa-gft-cols h4')].map(h => h.textContent)).toEqual(['Feeling', 'Style', 'Theme']);
    expect(screen.getByTestId('gft-seasonal').textContent).toContain('Seasonal');
    const tipOf = async (el: Element) => { await act(async () => { (el as HTMLElement).focus(); }); const text = (await screen.findByRole('tooltip')).textContent; await act(async () => { (el as HTMLElement).blur(); }); return text; };
    expect(await tipOf(screen.getByText('Feeling'))).toBe('Cảm xúc');
    expect(await tipOf(screen.getByTestId('gft-seasonal'))).toBe('Theo mùa');
    expect(await tipOf(within(document.querySelector<HTMLElement>('[data-gft-sub="Sans"]')!).getByText('Sans'))).toContain('Không chân');
  });

  it('đang lọc theo tag mùa thì mục "Theo mùa" mở sẵn', async () => {
    useUiStore.getState().setFilters({ gfTags: ['/Seasonal/Diwali'] });
    await open();
    expect(chip('/Seasonal/Diwali').getAttribute('aria-pressed')).toBe('true');
  });

  it('chưa có tag nào (chưa có danh mục) thì nói rõ, không chỉ để toàn số 0', async () => {
    await open([]);
    expect(screen.getByTestId('gft-empty')).toBeTruthy();
  });
});

describe('một nút Tags: tag của bạn cùng tag có sẵn', () => {
  beforeEach(() => { localStorage.clear(); useUiStore.setState(initial, true); useFilterBar.setState({ group: null, pins: [], dropped: null }); });
  afterEach(() => { vi.restoreAllMocks(); useTagsStore.setState({ tags: [], loaded: false }); });

  it('cột "Của bạn" liệt kê tag người dùng (không lặp tag tự sinh từ danh mục), kèm số face; bấm là bật/tắt tagIds', async () => {
    useTagsStore.getState().set([{ id: 1, name: 'Brief Tết', source: 'user', faceCount: 4 }, { id: 2, name: 'Vintage', source: 'google', faceCount: 9 }]);
    await open();
    const col = screen.getByTestId('mine-tags');
    expect(within(col).getByText('Của bạn')).toBeTruthy();
    expect(within(col).queryByText('Vintage')).toBeNull();
    const mine = screen.getByTestId('mytag-1');
    expect(mine.textContent).toBe('Brief Tết4');
    expect(mine.className).toBe(chip('/Expressive/Calm').className); // cùng kiểu chip
    fireEvent.click(mine);
    expect(filters().tagIds).toEqual([1]);
    expect(btn()!.textContent).toBe('Tags1▾'); // chip tag:1 tính vào cùng nút
    fireEvent.click(screen.getByTestId('mytag-1'));
    expect(filters().tagIds).toBeUndefined();
  });
  it('không có tag của người dùng thì không có cột đó', async () => {
    useTagsStore.getState().set([]);
    await open();
    expect(screen.queryByTestId('mine-tags')).toBeNull();
  });
});

describe('mock tag Google Fonts', () => {
  it('lọc và đếm khớp nhau: số đếm của một tag = số face khi lọc theo tag đó', async () => {
    const api = createMockApi();
    const facets = await api.gfTagFacets({});
    expect(facets.length).toBeGreaterThan(0);
    const { path, count } = facets[0]!;
    const page = await api.queryFaces({ gfTags: [path], offset: 0, limit: 1000 });
    expect(page.total).toBe(count);
  });
});
