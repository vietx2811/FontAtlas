import { describe, expect, it, beforeEach, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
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

describe('AnatomyEditor: dấu Beta', () => {
  beforeEach(() => useUiStore.getState().setFilters({}));
  it('luôn có MỘT dấu Beta ở đầu panel; β trên ô chỉ khi beta là ngoại lệ', async () => {
    const api = createMockApi();
    const f = await api.anatomyFacets({});
    const betaShare = f.flatMap(x => x.values).filter(v => v.beta).length / f.flatMap(x => x.values).length;
    render(<AnatomyEditor api={api} query={{}} />);
    await waitFor(() => expect(screen.getByTestId('anat-apex_a-flat').getAttribute('aria-label')).toMatch(/\d/));
    await waitFor(() => expect(document.querySelector('[data-testid=anat-beta-head], .fa-anat-beta')).not.toBeNull());
    if (betaShare > 0.5) { expect(screen.getByTestId('anat-beta-head')).toBeTruthy(); expect(document.querySelectorAll('.fa-anat-beta')).toHaveLength(0); }
    else { expect(screen.getByTestId('anat-beta-head')).toBeTruthy(); expect(document.querySelectorAll('.fa-anat-beta').length).toBeGreaterThan(0); }
  });
});

describe('AnatomyEditor: đặc trưng mới và đang đo lại', () => {
  beforeEach(() => useUiStore.getState().setFilters({}));
  const facet = (traitId: string, codes: string[], count: number, unknown: number, pending = 0): AnatomyFacetDto =>
    ({ traitId, unknown, pending, values: codes.map(code => ({ code, count, beta: false })) });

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
    api.anatomyFacets = async () => [facet('a_storey', ['single', 'double'], 0, 0, 40), facet('g_storey', ['single', 'double'], 3, 1)];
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

  // Từng nhịp ngắn: effect của React chỉ chạy sau mỗi `act`, gộp một lần thì không hẹn được lượt hỏi kế.
  const advance = async (ms: number) => { for (let t = 0; t < ms; t += 500) await act(async () => { await vi.advanceTimersByTimeAsync(500); }); };

  it('số chờ đứng yên (file chưa đọc được): thôi hỏi lại và nói thật là chưa đo được', async () => {
    vi.useFakeTimers();
    const api = createMockApi();
    const ask = vi.fn(async () => [facet('a_storey', ['single', 'double'], 0, 0, 3)]);
    api.anatomyFacets = ask;
    render(<AnatomyEditor api={api} query={{}} />);
    await advance(60_000);
    const calls = ask.mock.calls.length;
    expect(calls).toBeGreaterThan(2);
    expect(calls).toBeLessThanOrEqual(7);
    await advance(60_000);
    expect(ask.mock.calls.length).toBe(calls);
    expect(screen.getByTestId('anat-measuring').textContent).toContain('3 kiểu chưa đo được');
    vi.useRealTimers();
  });

  it('số chờ còn giảm thì vẫn hỏi lại, hết chờ thì dòng báo mất', async () => {
    vi.useFakeTimers();
    const api = createMockApi();
    let n = 12;
    api.anatomyFacets = async () => [facet('a_storey', ['single', 'double'], 1, 0, Math.max(0, n--))];
    render(<AnatomyEditor api={api} query={{}} />);
    await advance(45_000);
    expect(screen.getByTestId('anat-measuring').textContent).toContain('Đang đo lại');
    await advance(20_000);
    expect(screen.queryByTestId('anat-measuring')).toBeNull();
    vi.useRealTimers();
  });
});
