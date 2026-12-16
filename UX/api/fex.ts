import { createMockFex } from './mockFex';

/**
 * Nhập từ FontExplorer X (kế hoạch 100-fex-import của 02). Backend chưa có: tên lệnh và kiểu DTO là TẠM, chờ 02 chốt.
 * Khi 02 xong: thay các kiểu bằng binding sinh ra và đặt `FEX_BACKEND_READY = true`.
 */
export type FexSet = { name: string; members: number };
export type FexReport = {
  /** Set sẽ tạo (preview) hoặc đã tạo (import). */
  sets: FexSet[];
  tags: string[];
  /** Số lượt thành viên ghép được. */
  matched: number;
  /** PostScript name của mục không ghép được. */
  unmatched: string[];
  skippedEmpty: string[];
  /** Smart Set và Set có luật. */
  skippedSmart: string[];
  /** Mã hoàn tác, rỗng ở preview. */
  undo: string;
};
export type FexUndone = { removed: string[]; edited: string[] };

export interface FexAdapter {
  pickFile(): Promise<string | null>;
  preview(path: string): Promise<FexReport>;
  import(path: string): Promise<FexReport>;
  undo(token: string): Promise<FexUndone>;
}

export const FEX_BACKEND_READY = false;

export function createTauriFex(): FexAdapter {
  const call = async <T>(cmd: string, args: Record<string, unknown>): Promise<T> => (await import('@tauri-apps/api/core')).invoke<T>(cmd, args);
  return {
    pickFile: async () => {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const path = await open({ multiple: false, directory: false, filters: [{ name: 'FontExplorer X', extensions: ['db'] }] });
      return typeof path === 'string' ? path : null;
    },
    preview: path => call('fex_preview', { path }),
    import: path => call('fex_import', { path }),
    undo: token => call('fex_undo', { token }),
  };
}

/** null = chưa có backend thì không hiện lối vào; ngoài Tauri (dev trên trình duyệt) dùng mock. */
export function defaultFex(): FexAdapter | null {
  if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return createMockFex();
  return FEX_BACKEND_READY ? createTauriFex() : null;
}
