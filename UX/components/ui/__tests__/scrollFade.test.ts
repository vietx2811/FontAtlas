import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installScrollFade, SCROLL_FADE_MS } from '../scrollFade';

describe('scrollFade', () => {
  let stop: () => void; let el: HTMLDivElement;
  beforeEach(() => { vi.useFakeTimers(); stop = installScrollFade(); el = document.createElement('div'); document.body.append(el); });
  afterEach(() => { stop(); el.remove(); vi.useRealTimers(); });
  it('marks the scrolling element, keeps it while scrolling continues, and clears it ~1s after the last scroll', () => {
    el.dispatchEvent(new Event('scroll'));
    expect(el.hasAttribute('data-scrolling')).toBe(true);
    vi.advanceTimersByTime(SCROLL_FADE_MS - 100);
    el.dispatchEvent(new Event('scroll')); // cuộn tiếp: đặt lại đồng hồ
    vi.advanceTimersByTime(SCROLL_FADE_MS - 100);
    expect(el.hasAttribute('data-scrolling')).toBe(true);
    vi.advanceTimersByTime(200);
    expect(el.hasAttribute('data-scrolling')).toBe(false);
  });
  it('stops listening after uninstall', () => {
    stop(); el.dispatchEvent(new Event('scroll'));
    expect(el.hasAttribute('data-scrolling')).toBe(false);
    stop = installScrollFade();
  });
});
