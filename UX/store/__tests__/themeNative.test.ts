import { afterEach, describe, expect, it, vi } from 'vitest';

const setTheme = vi.fn(async () => {});
const setEffects = vi.fn(async () => {});
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ setTheme, setEffects, setTitle: async () => {} }),
  Effect: { Sidebar: 'sidebar' }, EffectState: { FollowsWindowActiveState: 'followsWindowActiveState' },
}));

const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 0)); };

describe('syncNativeTheme: vibrancy theo theme', () => {
  afterEach(() => { delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__; setTheme.mockClear(); setEffects.mockClear(); });

  it('after setTheme the sidebar vibrancy is rebuilt so the sidebar follows the new appearance', async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    const { syncNativeTheme, setNativeGlassShown } = await import('../../theme');
    setNativeGlassShown(false);
    syncNativeTheme('light'); await flush();
    expect(setTheme).toHaveBeenCalledWith('light');
    expect(setEffects).toHaveBeenCalledWith({ effects: ['sidebar'], state: 'followsWindowActiveState' });
    expect(setTheme.mock.invocationCallOrder[0]).toBeLessThan(setEffects.mock.invocationCallOrder[0]!);
  });

  it('while the onboarding glass is shown the vibrancy is left alone', async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    const { syncNativeTheme, setNativeGlassShown } = await import('../../theme');
    setNativeGlassShown(true);
    syncNativeTheme('dark'); await flush();
    expect(setTheme).toHaveBeenCalledWith('dark');
    expect(setEffects).not.toHaveBeenCalled();
    setNativeGlassShown(false);
  });

  it('outside Tauri nothing is called', async () => {
    const { syncNativeTheme } = await import('../../theme');
    syncNativeTheme('light'); await flush();
    expect(setTheme).not.toHaveBeenCalled();
  });
});
