import { render, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from '../../../App';
import { setApi } from '../../../api';
import { createMockApi } from '../../../api/mock';
import { PARTS, isReady, resetReadiness, useReadiness } from '../../../store/readiness';

describe('App startup', () => {
  it('reports every part, so the splash can leave without waiting for the give-up timer', async () => {
    resetReadiness();
    setApi(createMockApi());
    render(<App />);
    await waitFor(() => expect(PARTS.filter(p => !useReadiness.getState().done[p])).toEqual([]), { timeout: 4000 });
    expect(isReady(useReadiness.getState())).toBe(true);
    expect(document.querySelector('.fa-onb')).toBeNull(); // đi đúng đường thư viện, không phải lối tắt onboarding
  });
});
