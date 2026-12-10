import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMockApi, mockRows } from '../../../api/mock';
import { CompareWithSource } from '../../../features/library-grid/SimilarScore';
import { rowKey, useSelectionStore } from '../../../store/selection';
import { faceKey, useUiStore } from '../../../store/ui';
import { SelectionPill } from '../SelectionPill';
import { SimilarHeader } from '../SimilarHeader';

const rows = mockRows();
const src = { hashHex: rows[0].hashHex, faceIndex: rows[0].faceIndex };
const srcRow = rows[0];
const others = rows.slice(1, 6);
const ui0 = useUiStore.getState();
const pick = (n: number) => act(() => useSelectionStore.getState().replace(others.slice(0, n), n ? { key: rowKey(others[0]), index: 0 } : null));
const openSim = () => act(() => useUiStore.getState().openSimilar({ face: src, row: srcRow, name: 'Roboto', style: 'Medium', faces: others.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex })), scores: {} }));
beforeEach(() => { useUiStore.setState(ui0, true); useSelectionStore.getState().clear(); });

describe('Similar view: the source font', () => {
  it('1) a pinned "Gốc" card for the source always shows at the top of the view', () => {
    openSim();
    render(<SimilarHeader api={createMockApi()} />);
    const card = screen.getByTestId('similar-source-card');
    expect(card.textContent).toContain('Roboto');
    expect(screen.getByTestId('similar-header').textContent).toContain('Medium');
    expect(screen.getByTestId('similar-header').contains(card)).toBe(true); // một dải duy nhất: tiêu đề bên trái, thẻ Gốc nhỏ bên phải
    expect(screen.getByTestId('source-badge-card').textContent).toBe('Gốc');
    // toolbar filters never touch it: it is not part of the grid query at all
    act(() => useUiStore.getState().setFilters({ italic: true }));
    expect(screen.getByTestId('similar-source-card')).toBeTruthy();
  });

  it('2) Compare adds the source first automatically; the count reads "3 + gốc"; one selected font is enough', () => {
    openSim();
    render(<SelectionPill />); pick(1);
    expect(screen.getByRole('button', { name: 'So sánh' }).getAttribute('aria-disabled')).toBeNull(); // source + 1
    pick(3);
    expect(screen.getByRole('button', { name: '3 chọn, cộng font gốc' }).textContent).toBe('3+ gốc');
    expect(screen.getByTestId('selection-src').textContent).toBe('+ gốc');
    fireEvent.click(screen.getByRole('button', { name: 'So sánh' }));
    const cmp = useUiStore.getState().compare!;
    expect(cmp.map(faceKey)).toEqual([src, ...others.slice(0, 3)].map(faceKey));
  });

  it('1b) the source card is selectable like a normal card; selecting it does not add the source twice', () => {
    openSim();
    render(<><SimilarHeader api={createMockApi()} /><SelectionPill /></>);
    fireEvent.click(screen.getByTestId('similar-source-card'));
    expect(useSelectionStore.getState().rows.has(rowKey(srcRow))).toBe(true);
    fireEvent.click(screen.getByTestId('similar-source-card'), { metaKey: true });
    expect(useSelectionStore.getState().rows.size).toBe(0);
    fireEvent.click(screen.getByTestId('similar-source-card'));
    act(() => useSelectionStore.getState().add([others[0]]));
    expect(screen.queryByTestId('selection-src')).toBeNull(); // đã gồm gốc
    fireEvent.click(screen.getByRole('button', { name: 'So sánh' }));
    expect(useUiStore.getState().compare!.map(faceKey)).toEqual([srcRow, others[0]].map(faceKey));
  });

  it('2b) the chip turns the automatic source off and on', () => {
    openSim();
    render(<SelectionPill />); pick(2);
    const chip = screen.getByTestId('source-chip');
    expect(chip.textContent).toBe('+ Gốc: Roboto');
    expect(chip.getAttribute('aria-label')).toBe('Gốc: Roboto');
    fireEvent.click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByTestId('selection-src')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'So sánh' }));
    expect(useUiStore.getState().compare!.map(faceKey)).toEqual(others.slice(0, 2).map(faceKey));
  });

  it('3) hovering action "So sánh với gốc" opens Compare with exactly that pair, nothing selected', () => {
    openSim();
    render(<CompareWithSource row={others[2]} />);
    fireEvent.click(screen.getByTestId('compare-with-source'));
    expect(useUiStore.getState().compare!.map(faceKey)).toEqual([faceKey(src), faceKey(others[2])]);
    expect(useSelectionStore.getState().rows.size).toBe(0);
  });

  it('4) back to the normal view: no source chip, no auto-adding, no hover action', () => {
    openSim();
    const { unmount } = render(<><SelectionPill /><CompareWithSource row={others[0]} /></>); pick(2);
    expect(screen.getByTestId('source-chip')).toBeTruthy();
    act(() => useUiStore.getState().closeSimilar());
    expect(screen.queryByTestId('source-chip')).toBeNull();
    expect(screen.queryByTestId('selection-src')).toBeNull();
    expect(screen.queryByTestId('compare-with-source')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'So sánh' }));
    expect(useUiStore.getState().compare!.map(faceKey)).toEqual(others.slice(0, 2).map(faceKey));
    unmount();
  });
});
