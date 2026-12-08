import { useCallback, useEffect, useRef } from 'react';
import type { FamilyCardDto } from '../../bindings';
import type { PreviewSource } from './familyPreview';

/** Con trỏ chỉ lướt qua thì không nạp gì. */
export const PRELOAD_AFTER_MS = 80;

/** Chỉ nạp trước hai style kề style đang hiện (cùng style đang hiện: giữ tối đa 3 mỗi thẻ). */
export function preloadOrder(styles: readonly unknown[], from: number): number[] {
  return [from - 1, from + 1].filter(i => i >= 0 && i < styles.length);
}

/** Cả lưới chỉ một thẻ được nạp trước: thẻ mới bắt đầu thì thẻ cũ trả font. */
let owner: (() => void) | null = null;

type Held = { release?: () => void };

/** Rê/focus vào thẻ → nạp trước style kề; `isWarm(i)`: đổi sang style đó không cần chờ. */
export function useStylePreload(card: FamilyCardDto, preview: PreviewSource, keyId: string, current: number) {
  const held = useRef(new Map<number, Held>());
  const warm = useRef(new Set<number>());
  const on = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const at = useRef({ card, preview, current });
  at.current = { card, preview, current };

  const drop = (i: number) => {
    held.current.get(i)?.release?.();
    held.current.delete(i);
    warm.current.delete(i);
  };
  const fill = useCallback(() => {
    const { card, preview, current } = at.current;
    for (const i of [...held.current.keys()]) if (Math.abs(i - current) > 1) drop(i);
    for (const i of preloadOrder(card.styles, current)) {
      if (held.current.has(i)) continue;
      const slot: Held = {};
      held.current.set(i, slot);
      preview(card, i, { idle: true }).then(f => {
        if (!f) return;
        if (held.current.get(i) !== slot) { f.release?.(); return; }
        slot.release = f.release;
        warm.current.add(i);
      }, () => {});
    }
  }, []);

  const stop = useCallback(() => {
    if (owner === stop) owner = null;
    on.current = false;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    for (const i of [...held.current.keys()]) drop(i);
  }, []);
  const start = () => {
    if (on.current || timer.current !== null || card.styles.length < 2) return;
    if (owner !== stop) owner?.();
    owner = stop;
    timer.current = setTimeout(() => { timer.current = null; on.current = true; fill(); }, PRELOAD_AFTER_MS);
  };
  // Lướt sang style khác: dời cửa sổ theo. Chạy trước effect nạp của thẻ nên style đang hiện vẫn còn được giữ.
  useEffect(() => { if (on.current) fill(); }, [current, fill]);
  // Thẻ đổi sang họ khác hoặc bị gỡ: trả hết.
  useEffect(() => stop, [keyId, preview, stop]);
  const isWarm = useCallback((i: number) => warm.current.has(i), []);
  return { start, stop, isWarm };
}
