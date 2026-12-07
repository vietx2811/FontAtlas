import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { SearchField } from '../../main/SearchField';
import { useNoticeStore } from '../../../store/notices';
import { toMetadataQuery, useUiStore } from '../../../store/ui';
import { FilterBar } from '../FilterBar';
import { useFilterBar } from '../../../store/filterBar';
import { LangPicker } from '../LangPicker';
import { restoreChanged } from '../restoreChanged';
import { COALESCE_MS, rangeOnly, useFilterHistory } from '../useFilterHistory';
import { useAxisHistograms } from '../useAxisHistograms';

const initial = useUiStore.getState();
const set = (f: object) => act(() => { useUiStore.getState().setFilters(f); });
const filters = () => useUiStore.getState().filters;
const settle = async (ms = 260) => { await act(async () => { await new Promise(r => setTimeout(r, ms)); }); };
const input = () => screen.getByLabelText('Tìm font');

describe('review fixes', () => {
  beforeEach(() => { useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); useFilterBar.setState({ chips: [], open: null, group: null, pins: [] }); });

  const bar = () => render(<><SearchField /><FilterBar api={createMockApi()} count={1} /></>);
  const chips = () => [...document.querySelectorAll<HTMLButtonElement>('.fa-fb-main')];

  it('Backspace on the empty search box focuses the last chip; holding it never removes more than one', () => {
    bar();
    set({ classes: ['serif'], license: ['ofl'], italic: true });
    input().focus();
    fireEvent.keyDown(input(), { key: 'Backspace' });
    expect(document.activeElement).toBe(chips().at(-1));
    const last = document.activeElement as HTMLElement;
    fireEvent.keyDown(last, { key: 'Backspace' });
    for (let i = 0; i < 5; i++) fireEvent.keyDown(chips()[0], { key: 'Backspace', repeat: true });
    expect(Object.keys(filters())).toHaveLength(2);
  });

  it('the toast Undo restores only what that removal dropped and keeps later edits', () => {
    bar();
    set({ classes: ['serif'], license: ['ofl'] });
    fireEvent.click(screen.getByRole('button', { name: 'Gỡ filter Giấy phép' }));
    set({ ...filters(), italic: true }); // thao tác sau đó
    act(() => { useNoticeStore.getState().notices[0].action!.run(); });
    expect(filters()).toEqual({ classes: ['serif'], italic: true, license: ['ofl'] });
  });

  it('⌘⌫ in the search box clears all filters with a toast', () => {
    bar();
    set({ classes: ['serif'], italic: true });
    fireEvent.keyDown(input(), { key: 'Backspace', metaKey: true });
    expect(filters()).toEqual({});
    expect(useNoticeStore.getState().notices[0].text).toBe('Đã xoá tất cả bộ lọc');
  });

  it('restoreChanged is a pure key-wise restore', () => {
    expect(restoreChanged({ license: ['ofl'], italic: true }, { italic: true }, { italic: true, vi: 'full' })).toEqual({ italic: true, vi: 'full', license: ['ofl'] });
  });

  it('history: slider-only edits within 400 ms are one undo step; view change clears the stack', () => {
    const { result } = renderHook(() => useFilterHistory());
    act(() => { useUiStore.getState().setFilters({ license: ['ofl'] }); });
    act(() => { useUiStore.getState().setFilters({ license: ['ofl'], rawAxisRanges: [{ axis: 'stem', range: [0.1, 0.9] }] }); });
    act(() => { useUiStore.getState().setFilters({ license: ['ofl'], rawAxisRanges: [{ axis: 'stem', range: [0.2, 0.9] }] }); });
    act(() => { useUiStore.getState().setFilters({ license: ['ofl'], rawAxisRanges: [{ axis: 'stem', range: [0.3, 0.9] }] }); });
    act(() => { result.current.undo(); });
    expect(filters()).toEqual({ license: ['ofl'] }); // 3 lần kéo → 1 bước (bước đầu giữ trạng thái trước khi kéo)
    act(() => { result.current.undo(); });
    expect(filters()).toEqual({});
    expect(result.current.canUndo).toBe(false);
    act(() => { useUiStore.getState().setFilters({ italic: true }); });
    expect(result.current.canUndo).toBe(true);
    act(() => { useUiStore.getState().setView('star'); });
    expect(result.current.canUndo).toBe(false);
    expect(COALESCE_MS).toBe(400);
    expect(rangeOnly({ italic: true }, { italic: true, weightClass: [400, 700] })).toBe(true);
    expect(rangeOnly({}, { italic: true })).toBe(false);
  });





  it('LangPicker rows announce their three states', async () => {
    render(<LangPicker api={createMockApi()} query={{}} />); await settle();
    const row = () => document.querySelector('[data-code=fra]') as HTMLElement;
    expect(row().getAttribute('aria-label')).toMatch(/: chưa chọn$/);
    fireEvent.click(row()); expect(row().getAttribute('aria-label')).toMatch(/: đủ$/);
    fireEvent.click(row()); expect(row().getAttribute('aria-label')).toMatch(/: gần đủ$/);
  });

  it('the card badge follows the first language being filtered', () => {
    expect(toMetadataQuery({ view: 'all', query: '', viOnly: false, filters: { langs: [{ code: 'fra', level: 'full' }] } }).badgeLang).toBe('fra');
    expect(toMetadataQuery({ view: 'all', query: '', viOnly: false, filters: {} }).badgeLang).toBeUndefined();
  });

  it('useAxisHistograms stops reporting loading when it gets disabled', async () => {
    const api = createMockApi();
    const { result, rerender } = renderHook(({ on }) => useAxisHistograms(api, {}, on), { initialProps: { on: true } });
    expect(result.current.loading).toBe(true);
    rerender({ on: false }); await settle(10);
    expect(result.current.loading).toBe(false);
  });
});
