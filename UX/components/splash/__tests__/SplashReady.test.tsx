import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Splash } from '../Splash';
import { EXIT_MS, EXIT_QUICK_MS, FADE_MS, GIVE_UP_MS, MORPH_LOCK_MS, SLOW_MS, SPLASH_MS } from '../splashModel';

function motion(reduced: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduced && q.includes('prefers-reduced-motion'), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
}
beforeEach(() => { vi.useFakeTimers(); motion(false); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const el = () => screen.getByTestId('splash');
const fams = () => screen.getAllByTestId('splash-char').map(c => c.getAttribute('data-family') + (c as HTMLElement).style.fontWeight).join();

describe('Splash waits for the app', () => {
  it('keeps shuffling, with no letter locked, for as long as the app is not ready', async () => {
    const onDone = vi.fn();
    render(<Splash onDone={onDone} ready={false} />);
    await advance(SPLASH_MS + 2000);
    const before = fams();
    await advance(600);
    expect(fams()).not.toBe(before);
    expect(el().getAttribute('data-final')).toBe('false');
    expect(el().getAttribute('data-exit')).toBeNull();
    expect(screen.getAllByTestId('splash-char').every(c => c.getAttribute('data-locked') === 'false')).toBe(true);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('plays the lock sequence and the outline ending once ready arrives', async () => {
    const onDone = vi.fn();
    const { rerender } = render(<Splash onDone={onDone} ready={false} />);
    await advance(4000);
    rerender(<Splash onDone={onDone} ready />);
    await advance(1900);
    expect(el().getAttribute('data-final')).toBe('true');
    expect(el().getAttribute('data-exit')).toBe('outline');
    await advance(EXIT_MS + FADE_MS);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('never ends before the usual minimum, even when ready at once', async () => {
    const { rerender } = render(<Splash onDone={() => {}} ready={false} />);
    await advance(50);
    rerender(<Splash onDone={() => {}} ready />);
    await advance(SPLASH_MS - 100);
    expect(el().getAttribute('data-exit')).toBeNull();
    await advance(100);
    expect(el().getAttribute('data-exit')).toBe('outline');
  });

  it('says it is preparing the library after the slow threshold', async () => {
    render(<Splash onDone={() => {}} ready={false} />);
    await advance(SLOW_MS - 100);
    expect(screen.queryByText('Đang chuẩn bị thư viện…')).toBeNull();
    await advance(200);
    expect(screen.getByText('Đang chuẩn bị thư viện…')).toBeTruthy();
  });

  it('lets the user in anyway after the give-up threshold and reports it', async () => {
    const onDone = vi.fn(); const onLate = vi.fn();
    render(<Splash onDone={onDone} onLate={onLate} ready={false} />);
    await advance(GIVE_UP_MS - 100);
    expect(onLate).not.toHaveBeenCalled();
    await advance(200 + MORPH_LOCK_MS + EXIT_QUICK_MS + FADE_MS);
    expect(onLate).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('a skip while not ready is remembered and runs as soon as ready', async () => {
    const onDone = vi.fn();
    const { rerender } = render(<Splash onDone={onDone} ready={false} />);
    await advance(100);
    fireEvent.keyDown(document.body, { key: 'x' });
    await advance(1000);
    expect(el().getAttribute('data-exit')).toBeNull();
    expect(onDone).not.toHaveBeenCalled();
    rerender(<Splash onDone={onDone} ready />);
    await advance(MORPH_LOCK_MS + 10);
    expect(el().getAttribute('data-exit')).toBe('outline'); // bỏ qua vẫn là nét viền, chuỗi ngắn
    await advance(EXIT_QUICK_MS + FADE_MS + 20);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('with reduced motion stays still until ready, then fades', async () => {
    motion(true);
    const onDone = vi.fn();
    const { rerender } = render(<Splash onDone={onDone} ready={false} />);
    const before = fams();
    await advance(5000);
    expect(fams()).toBe(before);
    expect(el().getAttribute('data-exit')).toBeNull();
    rerender(<Splash onDone={onDone} ready />);
    expect(el().getAttribute('data-exit')).toBe('fade');
    await advance(FADE_MS + 20);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
