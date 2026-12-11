export const THEME_KEY = 'fa.theme';
export type ThemeMode = 'system' | 'light' | 'dark';

/** Áp theme ngay và nhớ lại (nếu bộ nhớ trình duyệt dùng được). `system` = bỏ ghi đè, theo prefers-color-scheme. */
export function applyTheme(mode: ThemeMode): void {
  if (mode === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = mode;
  try { if (mode === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, mode); } catch { /* bộ nhớ bị chặn */ }
  syncNativeTheme(mode);
}

/** Đọc theme đã lưu; không có hoặc hỏng → 'system'. */
export function savedTheme(): ThemeMode {
  let saved: string | null = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch { /* bộ nhớ bị chặn */ }
  return saved === 'light' || saved === 'dark' ? saved : 'system';
}

/**
 * Vibrancy của sidebar (NSVisualEffectView) theo appearance của cửa sổ native, không theo CSS.
 * Đặt theme cửa sổ để lớp kính sáng/tối khớp theme trong app; null = theo hệ thống.
 * Chỉ chạy trong Tauri; trình duyệt/test bỏ qua.
 */
export function syncNativeTheme(mode: ThemeMode): void {
  if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return;
  void import('@tauri-apps/api/window')
    .then(async ({ getCurrentWindow, Effect, EffectState }) => {
      const win = getCurrentWindow();
      await win.setTheme(mode === 'system' ? null : mode);
      // Vibrancy `sidebar` không tự vẽ lại khi appearance đổi lúc chạy (đổi sang sáng: nội dung sáng, thanh bên vẫn tối): dựng lại lớp đó
      // sau khi theme đã đổi. Đang có kính Liquid Glass (hướng dẫn đầu) thì để yên: kính tự theo appearance và vibrancy cố ý vắng.
      if (!nativeGlass) await win.setEffects({ effects: [Effect.Sidebar], state: EffectState.FollowsWindowActiveState });
    })
    .catch(() => { /* không đổi được thì CSS vẫn đúng, chỉ lớp kính lệch */ });
}

let nativeGlass = false;
/** Màn hướng dẫn báo kính thật đang hiện: lúc đó không dựng lại vibrancy sidebar khi đổi theme. */
export function setNativeGlassShown(on: boolean): void { nativeGlass = on; }

/** Đảo sáng/tối theo giao diện ĐANG hiện (không theo state riêng của một nút nào). Trả true nếu sau đó là tối. */
export function toggleDark(): boolean {
  const now = document.documentElement.dataset.theme;
  const dark = now ? now === 'dark' : !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  applyTheme(dark ? 'light' : 'dark');
  return !dark;
}

/** Tên cửa sổ (Mission Control, menu Window). Chữ không vẽ lên thanh tiêu đề vì cấu hình `hiddenTitle`. */
export function setWindowTitle(title: string): void {
  document.title = title || 'FontAtlas';
  if (!('__TAURI_INTERNALS__' in window)) return;
  void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().setTitle(title)).catch(() => { /* chỉ là tên cửa sổ */ });
}
