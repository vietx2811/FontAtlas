import { afterEach, describe, expect, it, vi } from 'vitest';

const setTheme = vi.fn(async () => {});
const invoke = vi.fn(async () => false);
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ setTheme, setTitle: async () => {} }),
}));

const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 0)); };

describe('syncNativeTheme: vibrancy theo theme', () => {
  afterEach(() => { delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__; setTheme.mockClear(); invoke.mockClear(); });

  it('after setTheme the sidebar vibrancy is rebuilt so the sidebar follows the new appearance', async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    const { syncNativeTheme, setNativeGlassShown } = await import('../../theme');
    setNativeGlassShown(false);
    syncNativeTheme('light'); await flush();
    expect(setTheme).toHaveBeenCalledWith('light');
    expect(invoke).toHaveBeenCalledWith('set_vibrancy_theme', { dark: false }); // Rust dựng lại đúng một view vibrancy
    expect(setTheme.mock.invocationCallOrder[0]).toBeLessThan(invoke.mock.invocationCallOrder[0]!);
  });

  it('while the onboarding glass is shown the vibrancy is left alone', async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    const { syncNativeTheme, setNativeGlassShown } = await import('../../theme');
    setNativeGlassShown(true);
    syncNativeTheme('dark'); await flush();
    expect(setTheme).toHaveBeenCalledWith('dark');
    expect(invoke).not.toHaveBeenCalled();
    setNativeGlassShown(false);
  });

  it('outside Tauri nothing is called', async () => {
    const { syncNativeTheme } = await import('../../theme');
    syncNativeTheme('light'); await flush();
    expect(setTheme).not.toHaveBeenCalled();
  });
});
