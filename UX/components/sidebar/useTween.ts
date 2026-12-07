import { useEffect, useRef, useState } from 'react';

const MS = 450;

/** Số nguyên chạy mượt tới giá trị mới; reduced-motion (hoặc không có matchMedia) thì nhảy thẳng. */
export function useTween(target: number): number {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  const still = typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    if (still) { from.current = target; return; }
    const start = from.current; const t0 = performance.now(); let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t0) / MS));
      from.current = Math.round(start + (target - start) * (1 - (1 - k) ** 3));
      setShown(from.current);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, still]);
  return still ? target : shown;
}
