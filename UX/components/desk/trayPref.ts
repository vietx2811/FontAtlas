import { useCallback, useState } from 'react';

const KEY = 'fa.desk.trayHidden';
const read = (): boolean => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

/** Khay font (Added/Auto + ứng viên) của Pairing Studio có đang ẩn không; nhớ theo người dùng (localStorage). */
export function useTrayHidden(): [boolean, (v: boolean | ((p: boolean) => boolean)) => void] {
  const [hidden, setHidden] = useState(read);
  const set = useCallback((v: boolean | ((p: boolean) => boolean)) => {
    setHidden(p => { const n = typeof v === 'function' ? v(p) : v; try { if (n) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* không lưu được thì chỉ mất ghi nhớ */ } return n; });
  }, []);
  return [hidden, set];
}

const H_KEY = 'fa.desk.trayHeight';
export const TRAY_MIN = 220;
export const TRAY_DEFAULT = 500;
/** Chiều cao tối thiểu của khung preview + dock (px): đủ Heading đã co + 2 dòng Body + "+ Role". Khay không được lấn quá mức này. */
export const PREVIEW_MIN = 420;
export const clampTray = (h: number, max: number): number => Math.round(Math.max(TRAY_MIN, Math.min(max, h)));
const readH = (): number => { try { const n = Number(localStorage.getItem(H_KEY)); return Number.isFinite(n) && n > 0 ? Math.max(TRAY_MIN, n) : TRAY_DEFAULT; } catch { return TRAY_DEFAULT; } };

/** Chiều cao khay font (px) kéo được; nhớ theo người dùng. */
export function useTrayHeight(): [number, (h: number) => void] {
  const [h, setH] = useState(readH);
  const set = useCallback((n: number) => { setH(n); try { localStorage.setItem(H_KEY, String(n)); } catch { /* chỉ mất ghi nhớ */ } }, []);
  return [h, set];
}
