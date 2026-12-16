import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Splash } from '../Splash';
import { isSplashOpen, readSplashEnabled, writeSplashEnabled } from '../splashState';
import { createMockApi } from '../../../api/mock';
import { EXIT_MS, FADE_MS, GIVE_UP_MS, QUIET_MS } from '../splashModel';
const EXIT_WAIT = EXIT_MS + FADE_MS + 30; // chuỗi nét viền + mờ nền
const FINAL = ['Newsreader', 'Newsreader', 'Newsreader', 'Newsreader', 'Inter', 'Inter', 'Inter', 'Inter', 'Inter'];

function motion(reduced: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduced && q.includes('prefers-reduced-motion'), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
}
beforeEach(() => { vi.useFakeTimers(); motion(false); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const chars = () => screen.getAllByTestId('splash-char');
const fams = () => chars().map(c => c.getAttribute('data-family'));
const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

describe('Splash', () => {
  it('writes FontAtlas as one word, nine glyphs, no whitespace between the parts', () => {
    const { container } = render(<Splash onDone={() => {}} />);
    expect(chars()).toHaveLength(9);
    expect(container.querySelector('.fa-wm')!.textContent).toBe('FontAtlas');
    expect(container.querySelector('.fa-wm')!.textContent).not.toMatch(/\s/);
    expect(screen.getByRole('status').getAttribute('aria-label')).toBe('Font Atlas');
  });

  const root = () => screen.getByTestId('splash');
  /** Splash đang chờ; `go()` = app đã dùng được. */
  const waiting = (onDone: () => void = () => {}, extra: Partial<React.ComponentProps<typeof Splash>> = {}) => {
    const r = render(<Splash onDone={onDone} ready={false} {...extra} />);
    return { ...r, go: () => act(() => { r.rerender(<Splash onDone={onDone} ready {...extra} />); }) };
  };

  it('app usable at once: no shuffle, no outline, just fades away', async () => {
    const onDone = vi.fn(); const w = waiting(onDone);
    expect(root().getAttribute('data-quiet')).toBe('true');
    await advance(QUIET_MS - 100);
    w.go();
    expect(root().getAttribute('data-exit')).toBe('fade');
    await advance(FADE_MS + 20);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('shuffles only after the quiet time, and keeps shuffling while the app is not usable', async () => {
    waiting();
    const first = fams().join();
    await advance(QUIET_MS - 20);
    expect(fams().join()).toBe(first);
    await advance(20); // hết khoảng yên: hiện chữ (effect đảo gắn sau lượt act này)
    await advance(300);
    expect(root().getAttribute('data-quiet')).toBeNull();
    const a = fams().join(); expect(a).not.toBe(first);
    await advance(5000);
    expect(fams().join()).not.toBe(a);
    expect(chars().every(c => c.getAttribute('data-locked') === 'false')).toBe(true);
    expect(root().getAttribute('data-leaving')).toBe('false');
  });

  it('leaves as soon as the app is usable (no minimum time): final fonts, x-height matched, outline sequence, onDone once', async () => {
    const onDone = vi.fn(); const w = waiting(onDone);
    await advance(QUIET_MS + 150);
    w.go();
    expect(root().getAttribute('data-exit')).toBe('outline');
    expect(root().getAttribute('data-final')).toBe('true');
    expect(fams()).toEqual(FINAL);
    const size = (i: number) => parseFloat(chars()[i].style.fontSize);
    expect(size(1)).toBeGreaterThan(size(4));
    expect(size(0) * (1352 / 2000)).toBeCloseTo(size(4) * (1490 / 2048), 6);
    expect(chars()[0].style.fontWeight).toBe('540');
    expect(size(4)).toBeCloseTo(1, 6);
    expect(chars().map(c => c.style.getPropertyValue('--i'))).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8']);
    expect(document.querySelectorAll('.fa-wm-ghost')).toHaveLength(0);
    expect(w.container.querySelector('.fa-splash-guide')).toBeNull();
    expect(EXIT_MS + FADE_MS).toBeLessThanOrEqual(350);
    await advance(EXIT_WAIT);
    expect(fams()).toEqual(FINAL);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('every shuffle font is x-height-normalised relative to the Atlas size', async () => {
    waiting();
    await advance(QUIET_MS);
    await advance(200);
    for (const c of chars()) expect(parseFloat(c.style.fontSize)).toBeGreaterThan(0.5);
  });

  it('a font switch keeps the old font as a fading ghost layer (morph), gooey filter only while shuffling', async () => {
    const w = waiting();
    expect(w.container.querySelector('.fa-wm-ghost')).toBeNull();
    await advance(QUIET_MS);
    await advance(150);
    expect(w.container.querySelector('.fa-wm-ghost')).not.toBeNull();
    expect(root().getAttribute('data-morph')).toBe('on');
    expect(w.container.querySelector('.fa-wm')!.textContent).toBe('FontAtlas');
    w.go();
    expect(root().getAttribute('data-morph')).toBeNull();
  });

  it('gives up waiting after 20 s: tells the app, then leaves', async () => {
    const onDone = vi.fn(); const onLate = vi.fn(); waiting(onDone, { onLate });
    await advance(GIVE_UP_MS + EXIT_WAIT);
    expect(onLate).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('prefers-reduced-motion: final frame at once, no shuffling, fades as soon as the app is usable', async () => {
    motion(true);
    const onDone = vi.fn(); const w = waiting(onDone);
    expect(root().getAttribute('data-final')).toBe('true');
    expect(root().getAttribute('data-quiet')).toBeNull();
    expect(fams()).toEqual(FINAL);
    await advance(2000);
    expect(root().getAttribute('data-exit')).toBeNull();
    w.go();
    expect(root().getAttribute('data-exit')).toBe('fade');
    await advance(FADE_MS + 20);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('hold (QA/screenshots) never ends by itself', async () => {
    const onDone = vi.fn(); render(<Splash onDone={onDone} hold />);
    expect(screen.getByTestId('splash').getAttribute('data-exit')).toBeNull();
    await advance(10_000);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('does not block or break when the library is empty, or fails: bundled fonts only', async () => {
    const api = { startupStatus: async () => ({ phase: 'ready' }), queryFaces: vi.fn().mockResolvedValue({ total: 0, offset: 0, items: [] }) } as never;
    render(<Splash api={api} onDone={() => {}} />);
    await advance(2000);
    expect(fams()).toHaveLength(9);
    const bad = { startupStatus: async () => ({ phase: 'ready' }), queryFaces: vi.fn().mockRejectedValue(new Error('not ready')) } as never;
    render(<Splash api={bad} onDone={() => {}} />);
    await advance(2000);
    expect(screen.getAllByTestId('splash')).toHaveLength(2);
  });

  it('asks the library only for fonts that cover English fully (every glyph of the word), never loads cloud or missing files', async () => {
    const queryFaces = vi.fn().mockImplementation(async (q: { limit?: number }) => (q.limit === 1
      ? { total: 3, offset: 0, items: [] }
      : { total: 3, offset: 0, items: [
        { hashHex: 'a', faceIndex: 0, family: 'Cloudy', fileSize: 100, path: '/Users/me/Library/CloudStorage/OneDrive/a.otf', missing: false },
        { hashHex: 'b', faceIndex: 0, family: 'Gone', fileSize: 100, path: '/Library/Fonts/b.otf', missing: true },
        { hashHex: 'c', faceIndex: 0, family: 'Good', fileSize: 100, path: '/Library/Fonts/c.otf', missing: false }] }));
    render(<Splash api={{ queryFaces, startupStatus: async () => ({ phase: 'ready' }), fontUrl: () => null } as never} onDone={() => {}} ready={false} />);
    await advance(100);
    expect(queryFaces).not.toHaveBeenCalled(); // khởi động nhanh: không hỏi thư viện, không tranh khoá với trang đầu
    await advance(QUIET_MS);
    expect(queryFaces).toHaveBeenCalledWith(expect.objectContaining({ langs: [{ code: 'eng', level: 'full' }] }));
  });

  it('does not query the library until the backend is ready (it runs alongside BootGate); bundled fonts only meanwhile', async () => {
    const queryFaces = vi.fn().mockResolvedValue({ total: 0, offset: 0, items: [] });
    render(<Splash api={{ queryFaces, startupStatus: async () => ({ phase: 'scanning' }), fontUrl: () => null } as never} onDone={() => {}} ready={false} />);
    await advance(QUIET_MS);
    await advance(2100);
    expect(queryFaces).not.toHaveBeenCalled();
    const ready = vi.fn().mockResolvedValue({ total: 0, offset: 0, items: [] });
    let n = 0;
    render(<Splash api={{ queryFaces: ready, startupStatus: async () => ({ phase: ++n < 3 ? 'indexing' : 'ready' }), fontUrl: () => null } as never} onDone={() => {}} ready={false} />);
    await advance(QUIET_MS);
    await advance(1500);
    expect(ready).toHaveBeenCalled();
  });

  it('SWALLOWS keys and clicks while it is up: Esc/Enter never reach the guide underneath, and they do not end it early', async () => {
    const below = vi.fn(); document.addEventListener('keydown', below);
    const onDone = vi.fn(); render(<Splash onDone={onDone} ready={false} />);
    await advance(100);
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.body.dispatchEvent(esc);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    document.body.dispatchEvent(enter);
    fireEvent.pointerDown(document.body);
    expect(below).not.toHaveBeenCalled();
    expect(esc.defaultPrevented && enter.defaultPrevented).toBe(true);
    await advance(2000);
    expect(onDone).not.toHaveBeenCalled();
    document.removeEventListener('keydown', below);
  });

  it('catches a key dispatched straight at document even when an earlier document listener would swallow it', () => {
    const early = (e: Event) => { e.stopImmediatePropagation(); }; document.addEventListener('keydown', early);
    render(<Splash onDone={() => {}} ready={false} />);
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    document.removeEventListener('keydown', early);
  });

  it('chords (⌘/Ctrl/Alt) and lone modifiers are not swallowed; key repeat is', () => {
    const below = vi.fn(); document.addEventListener('keydown', below);
    render(<Splash onDone={() => {}} ready={false} />);
    fireEvent.keyDown(document.body, { key: 'q', metaKey: true });
    fireEvent.keyDown(document.body, { key: 'Shift' });
    expect(below).toHaveBeenCalledTimes(2);
    const rep = new KeyboardEvent('keydown', { key: 'a', repeat: true, bubbles: true, cancelable: true });
    document.body.dispatchEvent(rep);
    expect(rep.defaultPrevented).toBe(true);
    document.removeEventListener('keydown', below);
  });

  it('marks itself open while mounted (the guide and shortcuts listen to this)', async () => {
    const { unmount } = render(<Splash onDone={() => {}} />);
    expect(isSplashOpen()).toBe(true);
    unmount();
    expect(isSplashOpen()).toBe(false);
  });
});

describe('splash setting', () => {
  it('is on by default and stored under ui.splash ("off" turns it off) without any backend change', async () => {
    const api = createMockApi();
    expect(await readSplashEnabled(api)).toBe(true);
    await writeSplashEnabled(api, false);
    expect(await api.getSetting('ui.splash')).toBe('off');
    expect(await readSplashEnabled(api)).toBe(false);
    await writeSplashEnabled(api, true);
    expect(await readSplashEnabled(api)).toBe(true);
    expect(await readSplashEnabled({ getSetting: async () => { throw new Error('x'); } })).toBe(true);
  });
});

describe('splash.css', () => {
  it('bề rộng nét viền đặt TĨNH trên chữ đang thoát (WKWebView bỏ qua bề rộng trong keyframes); keyframes chỉ đổi màu', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const css = readFileSync(resolve(__dirname, '../splash.css'), 'utf8');
    const kf = css.slice(css.indexOf('@keyframes sp-letter-out'), css.indexOf('@media (prefers-reduced-motion'));
    expect(css).toMatch(/\[data-exit="outline"\] \.fa-wm > span \{ -webkit-text-stroke-width: 2px; \}/);
    expect(kf).not.toMatch(/text-stroke-width|-webkit-text-stroke:/);
    expect(kf).toMatch(/-webkit-text-stroke-color:/);
  });
});
