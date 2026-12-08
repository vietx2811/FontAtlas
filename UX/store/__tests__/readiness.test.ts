import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PARTS, isReady, markAllReady, markLate, markReady, resetReadiness, useReadiness, watchFirstScreenFonts } from '../readiness';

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
    vi.advanceTimersByTime(1000);
    expect(state().done.fonts).toBeFalsy();
    busy = false;
    vi.advanceTimersByTime(100);
    expect(state().done.fonts).toBeFalsy(); // một lần rảnh chưa đủ
    vi.advanceTimersByTime(100);
    expect(state().done.fonts).toBe(true);
    stop();
  });
});
