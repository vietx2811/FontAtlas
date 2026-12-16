import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Splash } from '../Splash';
import { SLOW_MS } from '../splashModel';

function motion(reduced: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduced && q.includes('prefers-reduced-motion'), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
}
beforeEach(() => { vi.useFakeTimers(); motion(false); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

describe('Splash waits for the app', () => {
  it('says it is preparing the library after the slow threshold', async () => {
    render(<Splash onDone={() => {}} ready={false} />);
    await advance(SLOW_MS - 100);
    expect(screen.queryByText('Đang chuẩn bị thư viện…')).toBeNull();
    await advance(200);
    expect(screen.getByText('Đang chuẩn bị thư viện…')).toBeTruthy();
  });

});
