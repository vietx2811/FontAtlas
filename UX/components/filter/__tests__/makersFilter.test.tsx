import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { setLocale } from '../../../i18n';
import { useFilterBar } from '../../../store/filterBar';
import { useMakersStore } from '../../../store/makers';
import { useUiStore } from '../../../store/ui';
import { restrictsFaces } from '../../main/FamilyGrid';
import { filterChips } from '../../main/FilterChips';
import { FilterGroups } from '../FilterGroups';
import { groupOfChip, typeOfChip } from '../filterTypes';
import { HISTOGRAM_DEBOUNCE_MS } from '../useAxisHistograms';

const initial = useUiStore.getState();
const settle = async () => { await act(async () => { await new Promise(r => setTimeout(r, HISTOGRAM_DEBOUNCE_MS + 80)); }); };
const filters = () => useUiStore.getState().filters;
const col = (kind: string) => screen.getByTestId(`makers-${kind}`);
const names = (kind: string) => [...col(kind).querySelectorAll('[data-maker]')].map(el => el.getAttribute('data-maker'));
const box = (kind: string, key: string) => col(kind).querySelector<HTMLInputElement>(`[data-maker="${key}"] input`)!;
const many = Array.from({ length: 11 }, (_, i) => ({ key: `f${i}`, name: `Foundry ${i}`, families: 20 - i }));
const rows = [...many, { key: '', name: '', families: 3 }];
const open = async () => {
  const api = createMockApi();
  const spy = vi.spyOn(api, 'makerFacets').mockImplementation(async (_q, _kind, search) => (search ? many.filter(m => m.name.includes(search)) : rows));
  render(<FilterGroups api={api} count={null} />);
  fireEvent.click(document.querySelector<HTMLButtonElement>('[data-group="more"]')!);
  await settle();
  return { api, spy };
};

beforeEach(() => { localStorage.clear(); useUiStore.setState(initial, true); useFilterBar.setState({ group: null, pins: [], dropped: null }); useMakersStore.setState({ names: {} }); });
afterEach(() => { vi.restoreAllMocks(); setLocale('vi'); });

describe('lọc theo Foundry / Designer trong "Thêm"', () => {
  it('hai cột đứng đầu; hiện 8 mục, "Xem thêm N" mở phần còn lại; "Không rõ" nằm cuối', async () => {
    const { spy } = await open();
    expect(spy.mock.calls.map(c => c[1]).sort()).toEqual(['designer', 'foundry']);
    expect(within(col('foundry')).getByRole('heading').textContent).toContain('Foundry');
    expect(within(col('designer')).getByRole('heading').textContent).toContain('Designer');
    expect(names('foundry')).toEqual([...many.slice(0, 8).map(m => m.key), '']);
    expect(within(col('foundry')).getByText('Không rõ')).toBeTruthy();
    fireEvent.click(within(col('foundry')).getByText('Xem thêm 3'));
    expect(names('foundry')).toEqual([...many.map(m => m.key), '']);
  });

  it('bấm một dòng để bật/tắt; chip mang tên, "" mang nhãn Không rõ; tính vào nhóm "Thêm"', async () => {
    await open();
    fireEvent.click(box('foundry', 'f1'));
    fireEvent.click(box('foundry', ''));
    expect(filters().foundries).toEqual(['f1', '']);
    const chips = filterChips(filters());
    expect(chips.map(c => c.label)).toEqual(['Foundry: Foundry 1', 'Foundry: Không rõ']);
    expect(chips.map(c => [typeOfChip(c.id), groupOfChip(c.id)])).toEqual([['foundry', 'more'], ['foundry', 'more']]);
    expect(chips[0]!.remove(filters())).toEqual({ foundries: [''] });
    fireEvent.click(box('foundry', 'f1'));
    fireEvent.click(box('foundry', ''));
    expect(filters().foundries).toBeUndefined();
    fireEvent.click(box('designer', 'f2'));
    expect(filters().designers).toEqual(['f2']);
    expect(filterChips(filters())[0]!.label).toBe('Designer: Foundry 2');
  });

  it('mục đang chọn luôn hiện, kể cả ngoài 8 mục đầu hoặc hết khớp', async () => {
    useUiStore.getState().setFilters({ foundries: ['f10', 'gone'] });
    useMakersStore.getState().remember('foundry', [{ key: 'gone', name: 'Gone Type', families: 1 }]);
    await open();
    expect(box('foundry', 'f10').checked).toBe(true);
    expect(box('foundry', 'gone').checked).toBe(true);
    expect(within(col('foundry')).getByText('Gone Type')).toBeTruthy();
  });

  it('ô tìm gửi chữ cho backend và thay danh sách', async () => {
    const { spy } = await open();
    fireEvent.change(within(col('foundry')).getByRole('searchbox'), { target: { value: 'Foundry 9' } });
    await settle();
    expect(spy).toHaveBeenCalledWith(expect.anything(), 'foundry', 'Foundry 9');
    expect(names('foundry')).toEqual(['f9']);
    fireEvent.change(within(col('foundry')).getByRole('searchbox'), { target: { value: 'zzz' } });
    await settle();
    expect(within(col('foundry')).getByText('Không thấy')).toBeTruthy();
  });

  it('trang Google Fonts không có hai cột này', async () => {
    useUiStore.setState({ view: 'gf' });
    await open();
    expect(screen.queryByTestId('makers-foundry')).toBeNull();
    expect(screen.queryByTestId('makers-designer')).toBeNull();
  });

  it('lưới thẻ họ coi Foundry/Designer là bộ lọc theo face', () => {
    expect(restrictsFaces({ foundries: ['a'] })).toBe(true);
    expect(restrictsFaces({ designers: [''] })).toBe(true);
  });
});

describe('mock Foundry / Designer', () => {
  it('đếm theo họ, giảm dần, "không rõ" cuối; facet bỏ qua lựa chọn của chính nó', async () => {
    const api = createMockApi();
    const all = await api.makerFacets({}, 'foundry', null);
    expect(all.length).toBeGreaterThan(1);
    expect(all[all.length - 1]!.key).toBe('');
    const known = all.filter(m => m.key);
    expect(known.map(m => m.families)).toEqual([...known].sort((a, b) => b.families - a.families || a.key.localeCompare(b.key)).map(m => m.families));
    const { key, families } = known[0]!;
    const page = await api.queryFaces({ foundries: [key], offset: 0, limit: 1000 });
    expect(new Set(page.items.map(r => r.family)).size).toBe(families);
    expect(await api.makerFacets({ foundries: [key] }, 'foundry', null)).toEqual(all);
    const others = await api.makerFacets({ foundries: [key] }, 'designer', null);
    expect(others.reduce((n, m) => n + m.families, 0)).toBeGreaterThanOrEqual(families);
  });

  it('tìm không phân biệt dấu, ẩn dòng không rõ; trong một loại là OR, hai loại là AND', async () => {
    const api = createMockApi();
    const hit = await api.makerFacets({}, 'designer', 'lam bao');
    expect(hit.map(m => m.name)).toEqual(['Lâm Bảo']);
    const count = async (q: { foundries?: string[]; designers?: string[] }) => (await api.queryFaces({ ...q, offset: 0, limit: 1000 })).total;
    const [a, b] = (await api.makerFacets({}, 'foundry', null)).filter(m => m.key);
    expect(await count({ foundries: [a!.key, b!.key] })).toBe(await count({ foundries: [a!.key] }) + await count({ foundries: [b!.key] }));
    expect(await count({ foundries: [a!.key], designers: ['nobody'] })).toBe(0);
  });
});
