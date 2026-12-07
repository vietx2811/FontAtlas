import { useCallback, useEffect, useRef } from 'react';
import type { FamilyCardDto } from '../../bindings';
import type { PreviewSource } from './familyPreview';

/** Con trỏ chỉ lướt qua thì không nạp gì. */
export const PRELOAD_AFTER_MS = 80;
/** Tối đa số style nạp trước cho một thẻ (gần style đang hiện nhất trước). */
export const PRELOAD_MAX = 12;

/** Thứ tự nạp trước: gần style đang hiện trước. Font trên mạng (chưa có file) chỉ lấy hai style kề. */
export function preloadOrder(styles: readonly { face: unknown }[], from: number): number[] {
  return styles.map((_, i) => i).filter(i => i !== from && (!!styles[i].face || Math.abs(i - from) === 1))
    .sort((a, b) => Math.abs(a - from) - Math.abs(b - from) || a - b).slice(0, PRELOAD_MAX);
}

/** Rê/focus vào thẻ → nạp trước các style sẽ lướt tới; `isWarm(i)`: đổi sang style đó không cần chờ. */
export function useStylePreload(card: FamilyCardDto, preview: PreviewSource, keyId: string, current: number) {
  const warm = useRef(new Set<number>());
  const held = useRef<(() => void)[]>([]);
  const run = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = useCallback(() => {
    run.current += 1;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    held.current.splice(0).forEach(r => r());
    warm.current.clear();
  }, []);
  const start = () => {
    if (timer.current !== null || card.styles.length < 2) return;
    const mine = run.current;
    timer.current = setTimeout(() => {
      for (const i of preloadOrder(card.styles, current)) {
        preview(card, i, { idle: true }).then(f => {
          if (!f) return;
          if (mine !== run.current) { f.release?.(); return; }
          warm.current.add(i);
          if (f.release) held.current.push(f.release);
        }, () => {});
      }
    }, PRELOAD_AFTER_MS);
  };
  // Thẻ đổi sang họ khác hoặc bị gỡ: trả hết.
  useEffect(() => stop, [keyId, preview, stop]);
  const isWarm = useCallback((i: number) => warm.current.has(i), []);
  return { start, stop, isWarm };
}
