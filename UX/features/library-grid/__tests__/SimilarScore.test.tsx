import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { faceKey, toGridQuery, useUiStore } from '../../../store/ui';
import { SimilarScore } from '../SimilarScore';

const initial = useUiStore.getState();
const a = { hashHex: 'aa', faceIndex: 0 }, b = { hashHex: 'bb', faceIndex: 1 };

describe('similar scope', () => {
  beforeEach(() => useUiStore.setState(initial, true));
  it('shows a rounded % only while the grid is in the similar view', () => {
    const { container } = render(<SimilarScore row={a} />);
    expect(container.textContent).toBe('');
    act(() => useUiStore.getState().openSimilar({ face: b, name: 'Roboto', faces: [a], scores: { [faceKey(a)]: 0.916 } }));
    expect(screen.getByTestId('similar-score').textContent).toBe('92%');
    act(() => useUiStore.getState().closeSimilar());
    expect(screen.queryByTestId('similar-score')).toBeNull();
  });
  it('the grid query is the similar faces in order, still combinable with the toolbar filters', () => {
    useUiStore.getState().setFilters({ italic: true });
    useUiStore.getState().openSimilar({ face: b, name: 'Roboto', faces: [a, b], scores: {} });
    const s = useUiStore.getState();
    const q = toGridQuery(s);
    expect(q.faceKeys).toEqual([a, b]);
    expect(q.sort).toBe('match');
    expect(q.italic).toBe(true);
    s.closeSimilar();
    expect(useUiStore.getState().filters).toEqual({ italic: true });
  });
  it('changing the view or searching leaves the similar view', () => {
    useUiStore.getState().openSimilar({ face: b, name: 'X', faces: [a], scores: {} });
    useUiStore.getState().setView('star');
    expect(useUiStore.getState().similarScope).toBeNull();
    useUiStore.getState().openSimilar({ face: b, name: 'X', faces: [a], scores: {} });
    useUiStore.getState().setQuery('x');
    expect(useUiStore.getState().similarScope).toBeNull();
  });
});
