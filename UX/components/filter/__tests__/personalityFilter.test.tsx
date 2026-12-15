import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { setLocale } from '../../../i18n';
import { useFilterBar } from '../../../store/filterBar';
import { useUiStore } from '../../../store/ui';
import { restrictsFaces } from '../../main/FamilyGrid';
import { filterChips } from '../../main/FilterChips';
import { FilterGroups } from '../FilterGroups';
import { groupOfChip, typeOfChip } from '../filterTypes';
import { HISTOGRAM_DEBOUNCE_MS } from '../useAxisHistograms';

const initial = useUiStore.getState();
const settle = async () => { await act(async () => { await new Promise(r => setTimeout(r, HISTOGRAM_DEBOUNCE_MS + 80)); }); };
const filters = () => useUiStore.getState().filters;
const dims = [{ dim: 'sincerity', validated: true }, { dim: 'ruggedness', validated: false }] as const;
const counts = [{ dim: 'sincerity', faces: 40, families: 12 }, { dim: 'ruggedness', faces: 7, families: 3 }] as const;
const open = async (d: readonly { dim: string; validated: boolean }[] = dims) => {
  const api = createMockApi();
  vi.spyOn(api, 'personalityInfo').mockResolvedValue({ modelVersion: 't', dims: [...d] as never, scored: 1, total: 1 });
  const spy = vi.spyOn(api, 'personalityFacets').mockResolvedValue([...counts] as never);
  render(<FilterGroups api={api} count={null} />);
  fireEvent.click(document.querySelector<HTMLButtonElement>('[data-group="more"]')!);
  await settle(); await settle(); // 1) mô hình báo chiều  2) đếm theo bộ lọc (có debounce)
  return spy;
};
const chip = (dim: string) => screen.getByTestId('personality-filter').querySelector<HTMLButtonElement>(`[data-dim="${dim}"]`)!;

beforeEach(() => { localStorage.clear(); useUiStore.setState(initial, true); useFilterBar.setState({ group: null, pins: [], dropped: null }); });
afterEach(() => { vi.restoreAllMocks(); setLocale('vi'); });

describe('lọc theo Personality (mức Cao) trong "Thêm"', () => {
  it('mỗi chiều của mô hình là một chip bật/tắt kèm số face; chọn → bộ lọc, bỏ → xoá khoá', async () => {
    const spy = await open();
    expect(spy).toHaveBeenCalled();
    expect(chip('sincerity').textContent).toContain('Sincerity');
    expect(chip('sincerity').textContent).toContain('40');
    expect(chip('ruggedness').textContent).toContain('7');
    fireEvent.click(chip('ruggedness'));
    expect(filters().personality).toEqual(['ruggedness']);
    expect(chip('ruggedness').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(chip('sincerity'));
    expect(filters().personality).toEqual(['ruggedness', 'sincerity']);
    fireEvent.click(chip('ruggedness')); fireEvent.click(chip('sincerity'));
    expect('personality' in filters()).toBe(false);
  });

  it('mô hình không có chiều nào thì ẩn cả cột', async () => {
    await open([]);
    expect(screen.queryByTestId('personality-filter')).toBeNull();
  });

  it('chip lọc có tên tiếng Anh, tính là bộ lọc thu hẹp face, gỡ được', () => {
    const f = { personality: ['sincerity' as const] };
    const c = filterChips(f).find(x => x.id === 'personality:sincerity')!;
    expect(c.label).toContain('Sincerity');
    expect(restrictsFaces(f)).toBe(true);
    expect(c.remove(f)).toEqual({});
    expect(groupOfChip('personality:sincerity')).toBe('more');
    expect(typeOfChip('personality:sincerity')).toBe('personality');
  });
});
