import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useUiStore } from '../../../store/ui';
import { SimilarHeader, SimilarSkeleton } from '../SimilarHeader';

const initial = useUiStore.getState();

describe('SimilarHeader', () => {
  beforeEach(() => useUiStore.setState(initial, true));
  it('renders nothing outside the similar view', () => {
    const { container } = render(<SimilarHeader api={createMockApi()} />);
    expect(container.textContent).toBe('');
  });
  it('shows "Giống với <font>", its style and the result count; Back returns to the previous view', async () => {
    const api = createMockApi();
    const r = (await api.queryFaces({ text: 'Roboto', limit: 1 })).items[0];
    const face = { hashHex: r.hashHex, faceIndex: r.faceIndex };
    useUiStore.getState().setView('star');
    act(() => useUiStore.getState().openSimilar({ face, name: 'Roboto', style: 'Medium', faces: [face], scores: {} }));
    render(<SimilarHeader api={api} />);
    expect(screen.getByTestId('similar-header').textContent).toContain('Giống với');
    expect(screen.getByTestId('similar-source-name').textContent).toBe('Roboto');
    expect(screen.getByTestId('similar-header').textContent).toContain('Medium');
    await waitFor(() => expect(screen.getByTestId('similar-count').textContent).toBe('1'));
    fireEvent.click(screen.getByTestId('similar-back'));
    expect(useUiStore.getState().similarScope).toBeNull();
    expect(useUiStore.getState().view).toBe('star');
  });
  it('SimilarSkeleton renders pulsing skeleton cells and no spinner', () => {
    render(<SimilarSkeleton />);
    const box = screen.getByTestId('similar-skeleton');
    expect(box.querySelectorAll('.fa-skel').length).toBeGreaterThan(6);
    expect(box.querySelector('[class*="spin"]')).toBeNull();
  });
});
