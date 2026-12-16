import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PARTS, isReady, markAllReady, markLate, markReady, resetReadiness, useReadiness, watchFirstScreenFonts, expectFirstPage, whenViewReady } from '../readiness';

const state = () => useReadiness.getState();
beforeEach(() => { vi.useFakeTimers(); resetReadiness(); });
afterEach(() => vi.useRealTimers());

describe('readiness', () => {
  it('is ready only after every part has reported', () => {
    for (const p of PARTS.slice(0, -1)) markReady(p);
    expect(isReady(state())).toBe(false);
    markReady(PARTS[PARTS.length - 1]);
    expect(isReady(state())).toBe(true);
  });

  it('markAllReady covers screens that never build the library (onboarding, boot failure)', () => {
    markAllReady();
    expect(isReady(state())).toBe(true);
  });

  it('a late notice lasts until the app is ready, and is not raised once ready', () => {
    markLate();
    expect(state().late).toBe(true);
    markAllReady();
    expect(state().late).toBe(false);
    markLate();
    expect(state().late).toBe(false);
  });

  it('fonts count only once the data is in and the loader has been idle twice in a row', () => {
    let busy = false;
    const stop = watchFirstScreenFonts(() => busy);
    vi.advanceTimersByTime(1000);
    expect(state().done.fonts).toBeFalsy(); // dữ liệu chưa về: thẻ chưa đòi font nào
    for (const p of PARTS.filter(p => p !== 'fonts')) markReady(p);
    busy = true;
    vi.advanceTimersByTime(300);
    expect(state().done.fonts).toBeFalsy();
    busy = false;
    vi.advanceTimersByTime(100);
    expect(state().done.fonts).toBeFalsy(); // một lần rảnh chưa đủ
    vi.advanceTimersByTime(100);
    expect(state().done.fonts).toBe(true);
    stop();
  });

  it('fonts stop holding the splash 600 ms after the first page, however busy the loader is', () => {
    const stop = watchFirstScreenFonts(() => true);
    vi.advanceTimersByTime(3000);
    expect(state().done.fonts).toBeFalsy(); // trang đầu chưa về: chưa tính giờ
    markReady('view');
    vi.advanceTimersByTime(500);
    expect(state().done.fonts).toBeFalsy();
    vi.advanceTimersByTime(200);
    expect(state().done.fonts).toBe(true);
    stop();
  });

  const settled = (p: Promise<void>) => { const s = { done: false }; void p.then(() => { s.done = true; }); return s; };

  it('background work does not wait when no library grid is expected', async () => {
    const s = settled(whenViewReady());
    await vi.advanceTimersByTimeAsync(0);
    expect(s.done).toBe(true);
  });

  it('background work waits for the first page of the grid', async () => {
    expectFirstPage();
    const s = settled(whenViewReady());
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.done).toBe(false);
    markReady('view');
    await vi.advanceTimersByTimeAsync(0);
    expect(s.done).toBe(true);
  });

  it('background work stops waiting after 20 s even if the page never arrives', async () => {
    expectFirstPage();
    const s = settled(whenViewReady());
    await vi.advanceTimersByTimeAsync(20000);
    expect(s.done).toBe(true);
  });
});
