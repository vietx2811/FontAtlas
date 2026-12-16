import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { expectFirstPage, markReady, resetReadiness } from '../../../store/readiness';
import { useViewSummary } from '../useViewSummary';

const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

describe('useViewSummary at startup', () => {
  beforeEach(() => resetReadiness());
  it('counts only after the first page of the grid is in', async () => {
    expectFirstPage();
    const api = createMockApi();
    const faces = vi.spyOn(api, 'queryFaces');
    const r = renderHook(() => useViewSummary(api));
    await settle();
    expect(faces).not.toHaveBeenCalled();
    act(() => markReady('view'));
    await settle();
    expect(faces).toHaveBeenCalledTimes(1);
    expect(r.result.current.count).toBeGreaterThan(0);
  });
});
