import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useUiStore } from '../../../store/ui';
import { SimilarHeader, SimilarSkeleton } from '../SimilarHeader';
import { TopBar } from '../TopBar';

const initial = useUiStore.getState();

describe('SimilarHeader', () => {
  beforeEach(() => useUiStore.setState(initial, true));
  it('renders nothing outside the similar view', () => {
    const { container } = render(<SimilarHeader api={createMockApi()} />);
    expect(container.textContent).toBe('');
  });
  it('shows the source card (name in UI font, style, grey Gốc chip); Back returns to the previous view', async () => {
    const api = createMockApi();
    const r = (await api.queryFaces({ text: 'Roboto', limit: 1 })).items[0];
    const face = { hashHex: r.hashHex, faceIndex: r.faceIndex };
    useUiStore.getState().setView('star');
    act(() => useUiStore.getState().openSimilar({ face, name: 'Roboto', style: 'Medium', faces: [face], scores: {} }));
    render(<SimilarHeader api={api} />);
    expect(screen.getByTestId('similar-source-name').textContent).toBe('Roboto');
    expect(screen.getByTestId('similar-header').textContent).toContain('Medium');
    fireEvent.click(screen.getByTestId('similar-back'));
    expect(useUiStore.getState().similarScope).toBeNull();
    expect(useUiStore.getState().view).toBe('star');
  });
  it('topbar follows the Similar context: "Giống với <font>" + real result count, not "Tất cả"', async () => {
    const api = createMockApi();
    const r = (await api.queryFaces({ text: 'Roboto', limit: 1 })).items[0];
    const face = { hashHex: r.hashHex, faceIndex: r.faceIndex };
    act(() => useUiStore.getState().openSimilar({ face, name: 'Roboto', style: 'Medium', faces: [face], scores: {} }));
    render(<TopBar api={api} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Giống với Roboto');
    await waitFor(() => expect(screen.getByTestId('view-count').textContent).toBe('1'));
  });
  it('SimilarSkeleton renders pulsing skeleton cells and no spinner', () => {
    render(<SimilarSkeleton />);
    const box = screen.getByTestId('similar-skeleton');
    expect(box.querySelectorAll('.fa-skel').length).toBeGreaterThan(6);
    expect(box.querySelector('[class*="spin"]')).toBeNull();
  });
});
