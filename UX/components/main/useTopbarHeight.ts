import { useLayoutEffect, type RefObject } from 'react';

/** Thanh công cụ nổi trên lưới nên lưới cần biết nó cao bao nhiêu (có thể xuống hàng): ghi `--topbar-h` vào phần tử cha. */
export function useTopbarHeight(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const apply = () => { if (el.offsetHeight > 0) parent.style.setProperty('--topbar-h', `${el.offsetHeight}px`); };
    apply();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => { ro.disconnect(); parent.style.removeProperty('--topbar-h'); };
  }, [ref]);
}
