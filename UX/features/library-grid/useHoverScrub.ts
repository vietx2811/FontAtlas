import { useCallback, useState } from 'react';

const reducedMotion = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Rê ngang trên thẻ → chỉ số style theo vị trí chuột; rời chuột → về mặc định. Bàn phím: ←/→ (và nút ‹ ›).
 * Giảm chuyển động: không lướt theo chuột.
 */
export function useHoverScrub(count: number, defaultIndex: number, pad = 14) {
  const [picked, setPicked] = useState<number | null>(null);
  const clamp = (i: number) => Math.max(0, Math.min(count - 1, i));
  const index = clamp(picked ?? defaultIndex);
  const onPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (count < 2 || e.pointerType === 'touch' || e.buttons > 0 || reducedMotion()) return;
    const r = e.currentTarget.getBoundingClientRect();
    const w = r.width - pad * 2;
    if (!(w > 0) || !Number.isFinite(e.clientX)) return;
    setPicked(Math.round(Math.max(0, Math.min(1, (e.clientX - r.left - pad) / w)) * (count - 1)));
  }, [count, pad]);
  const reset = useCallback(() => setPicked(null), []);
  const step = (d: number) => setPicked(clamp(index + d));
  return { index, scrubbing: picked !== null, onPointerMove, reset, step };
}

/** Style mặc định: Regular; không có thì gần 400, ưu tiên thẳng. */
export function defaultStyleIndex(styles: readonly { weight: number | null; italic: boolean }[], preferred: number | null): number {
  if (preferred !== null && preferred >= 0 && preferred < styles.length) return preferred;
  let best = 0; let score = Infinity;
  styles.forEach((s, i) => { const d = Math.abs((s.weight ?? 400) - 400) + (s.italic ? 1000 : 0); if (d < score) { score = d; best = i; } });
  return best;
}
