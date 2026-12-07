import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createMockApi } from '../../../api/mock';
import { useUiStore } from '../../../store/ui';
import { filterChips } from '../../main/FilterChips';
import { AnatomyEditor, toggleAnatomy } from '../AnatomyEditor';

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
  it('4 dòng apex × 3 chip; Beta theo cờ của backend (M-flat không Beta); bấm chip lọc và có chip trên thanh', async () => {
    const api = createMockApi();
    render(<AnatomyEditor api={api} query={{}} />);
    await waitFor(() => expect(screen.getByTestId('anat-apex_a-flat').hasAttribute('data-beta')).toBe(true));
    expect(screen.getAllByTestId(/^anat-row-/)).toHaveLength(4);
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
