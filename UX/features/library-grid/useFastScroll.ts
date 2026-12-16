// Đang lăn nhanh liên tục? Khi đó thẻ lướt qua không xin mẫu chữ; dừng IDLE_MS mới xin.
import { useCallback, useEffect, useRef, useState } from 'react';
import { LOADER } from './fontFaceLoader';

export type ScrollMark = { top: number; t: number };

/** Một cú nhảy đơn lẻ không tính: chỉ lượt cuộn nối tiếp (cách lượt trước ≤ IDLE_MS) mới có vận tốc. */
export function isFastScroll(prev: ScrollMark | null, top: number, t: number): { mark: ScrollMark; fast: boolean } {
  const dt = prev ? t - prev.t : Infinity;
  const fast = !!prev && dt <= LOADER.IDLE_MS && Math.abs(top - prev.top) / Math.max(1, dt) * 1000 >= LOADER.V_MAX;
  return { mark: { top, t }, fast };
}

export function useFastScroll(): { fast: boolean; onScroll(top: number): void } {
  const [fast, setFast] = useState(false);
  const mark = useRef<ScrollMark | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const onScroll = useCallback((top: number) => {
    const r = isFastScroll(mark.current, top, performance.now());
    mark.current = r.mark;
    clearTimeout(timer.current);
    if (r.fast) setFast(true);
    timer.current = setTimeout(() => setFast(false), LOADER.IDLE_MS);
  }, []);
  return { fast, onScroll };
}
