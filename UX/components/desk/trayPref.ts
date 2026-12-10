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
