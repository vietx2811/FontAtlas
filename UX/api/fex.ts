import type { Api } from './index';
import { createMockFex } from './mockFex';
import { toCmdError } from './tauri';

/**
 * Nhập từ FontExplorer X (kế hoạch 100-fex-import của 02). Tên lệnh và DTO theo 02; lệnh chưa có trong bản build này.
 * Khi 02 xong: thay các kiểu bằng binding sinh ra và đặt `FEX_BACKEND_READY = true`.
 */
/** Khớp FexReportDto của 02 (be/100-fex-import, chưa biên dịch). */
export type FexReport = {
  /** Tên Set sẽ tạo (preview) hoặc đã tạo (import). */
  sets: string[];
  /** Set của tệp này đã nhập từ lần trước. */
  alreadyImported: string[];
  skippedEmpty: string[];
  /** Smart Set và Set có luật. */
  skippedSmart: string[];
  tags: string[];
  /** Số lượt thành viên ghép được. */
  matched: number;
  /** Số font duy nhất trong các lượt đó (đã xin 02 thêm vào DTO). */
  matchedFonts: number;
  /** PostScript name của mục không ghép được. */
  unmatched: string[];
  /** Mã hoàn tác; null ở preview và khi không tạo gì. */
  undo: string | null;
};
/** FontExplorer X tìm thấy trên máy (đề xuất gửi 02; chưa có trong bản build). */
export type FexFound = { path: string; sets: number; tags: number };
export type FexUndone = { removed: string[]; edited: string[] };

export interface FexAdapter {
  /** null = máy không có FEX (hoặc không đọc được). */
  detect(): Promise<FexFound | null>;
  pickFile(): Promise<string | null>;
  preview(path: string): Promise<FexReport>;
  import(path: string): Promise<FexReport>;
  undo(token: string): Promise<FexUndone>;
}

export const FEX_BACKEND_READY = true;

export function createTauriFex(): FexAdapter {
  const call = async <T>(cmd: string, args: Record<string, unknown>): Promise<T> => {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<T>(cmd, args).catch(e => { throw toCmdError(e); });
  };
  return {
    detect: () => call('fex_detect', {}),
    pickFile: async () => {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const path = await open({ multiple: false, directory: false, filters: [{ name: 'FontExplorer X', extensions: ['db', 'fexsdb', 'fexdb'] }] });
      return typeof path === 'string' ? path : null;
    },
    preview: path => call('fex_preview', { path }),
    import: path => call('fex_import', { path }),
    undo: token => call('fex_undo', { token }),
  };
}

/** null = chưa có backend thì không hiện lối vào; ngoài Tauri (dev trên trình duyệt) dùng mock. */
export function defaultFex(api?: Api): FexAdapter | null {
  if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return createMockFex({ api, detect: typeof location !== 'undefined' && /[#&]fex=1\b/.test(location.hash) });
  return FEX_BACKEND_READY ? createTauriFex() : null;
}
