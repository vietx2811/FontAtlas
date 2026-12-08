import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createMockApi } from '../../../api/mock';
import { useUiStore } from '../../../store/ui';
import { filterChips } from '../../main/FilterChips';
import { AnatomyEditor, toggleAnatomy } from '../AnatomyEditor';
import type { AnatomyFacetDto } from '../../../api';

describe('toggleAnatomy', () => {
  it('OR trong một đặc trưng, AND giữa các đặc trưng, bỏ hết mã thì bỏ đặc trưng', () => {
    let a = toggleAnatomy([], 'apex_a', 'flat', true);
    a = toggleAnatomy(a, 'apex_a', 'round', true);
    a = toggleAnatomy(a, 'apex_v', 'pointed', true);
    expect(a).toEqual([{ traitId: 'apex_a', codes: ['flat', 'round'] }, { traitId: 'apex_v', codes: ['pointed'] }]);
    a = toggleAnatomy(a, 'apex_v', 'pointed', false);
    expect(a).toEqual([{ traitId: 'apex_a', codes: ['flat', 'round'] }]);
  });
});

describe('AnatomyEditor', () => {
  beforeEach(() => useUiStore.getState().setFilters({}));
  it('15 đặc trưng đã ship; Beta theo cờ của backend (M-flat không Beta); bấm chip lọc và có chip trên thanh', async () => {
    const api = createMockApi();
    render(<AnatomyEditor api={api} query={{}} />);
    await waitFor(() => expect(screen.getByTestId('anat-apex_a-flat').hasAttribute('data-beta')).toBe(true));
    expect(screen.getAllByTestId(/^anat-row-/)).toHaveLength(15);
    expect(screen.getByTestId('anat-row-q_tail').querySelectorAll('button')).toHaveLength(3);
    expect(screen.getByTestId('anat-row-a_storey').querySelectorAll('button')).toHaveLength(2);
    expect(screen.getByTestId('anat-apex_m-flat').hasAttribute('data-beta')).toBe(false);
    expect(screen.getByTestId('anat-apex_a-flat').hasAttribute('data-beta')).toBe(true);
    fireEvent.click(screen.getByTestId('anat-apex_a-flat'));
    expect(useUiStore.getState().filters.anatomy).toEqual([{ traitId: 'apex_a', codes: ['flat'] }]);
    expect(screen.getByTestId('anat-apex_a-flat').getAttribute('aria-pressed')).toBe('true');
    const chips = filterChips(useUiStore.getState().filters);
    expect(chips.map(c => c.id)).toEqual(['anatomy:apex_a:flat']);
    expect(chips[0].remove(useUiStore.getState().filters).anatomy).toBeUndefined();
  });
});

describe('AnatomyEditor: đặc trưng mới và đang đo lại', () => {
  beforeEach(() => useUiStore.getState().setFilters({}));
  const facet = (traitId: string, codes: string[], count: number, unknown: number, pending?: number) =>
    ({ traitId, unknown, ...(pending === undefined ? {} : { pending }), values: codes.map(code => ({ code, count, beta: false })) }) as AnatomyFacetDto; // bỏ trống pending = thử nhánh dự phòng

  it('chip đặc trưng mới lọc được; chip trên thanh đọc được tên', async () => {
    const api = createMockApi();
    render(<AnatomyEditor api={api} query={{}} />);
    await waitFor(() => expect(screen.getByTestId('anat-q_tail-crossing').getAttribute('aria-disabled')).toBeNull());
    fireEvent.click(screen.getByTestId('anat-q_tail-crossing'));
    expect(useUiStore.getState().filters.anatomy).toEqual([{ traitId: 'q_tail', codes: ['crossing'] }]);
    expect(filterChips(useUiStore.getState().filters)[0].label).toBe('Q tail · crossing');
    expect(screen.queryByTestId('anat-measuring')).toBeNull();
  });

  it('chưa đo xong: báo "đang đo lại" và hiện … thay vì 0', async () => {
    const api = createMockApi();
    api.anatomyFacets = async () => [facet('a_storey', ['single', 'double'], 0, 40), facet('g_storey', ['single', 'double'], 3, 1)];
    render(<AnatomyEditor api={api} query={{}} />);
    await waitFor(() => expect(screen.getByTestId('anat-measuring').textContent).toContain('Đang đo lại'));
    expect(screen.getByTestId('anat-a_storey-single').textContent).toBe('…');
    expect(screen.getByTestId('anat-g_storey-single').textContent).toBe('3');
  });

  it('backend cho số face còn chờ: nêu đúng số đó', async () => {
    const api = createMockApi();
    api.anatomyFacets = async () => [facet('a_storey', ['single', 'double'], 5, 2, 120)];
    render(<AnatomyEditor api={api} query={{}} />);
    await waitFor(() => expect(screen.getByTestId('anat-measuring').textContent).toContain('120'));
  });
});
