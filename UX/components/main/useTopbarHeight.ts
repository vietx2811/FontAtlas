import { useLayoutEffect, type RefObject } from 'react';

/** Thanh công cụ nổi trên lưới nên lưới cần biết nó cao bao nhiêu (có thể xuống hàng): ghi `--topbar-h` vào phần tử cha. */
export function useTopbarHeight(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const apply = () => { if (el.offsetHeight > 0) parent.style.setProperty('--topbar-h', `${el.offsetHeight}px`); };
    apply();
    // Scroll edge: đường kẻ dưới thanh chỉ hiện khi một vùng cuộn bên trong đã cuộn xuống (scroll không nổi bọt → bắt ở pha capture).
    const onScroll = (e: Event) => {
      const t = e.target;
      if (!(t instanceof HTMLElement) || el.contains(t)) return;
      if (t.scrollTop > 1) el.setAttribute('data-scrolled', ''); else el.removeAttribute('data-scrolled');
    };
    parent.addEventListener('scroll', onScroll, true);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(apply);
    ro?.observe(el);
    return () => { ro?.disconnect(); parent.removeEventListener('scroll', onScroll, true); el.removeAttribute('data-scrolled'); parent.style.removeProperty('--topbar-h'); };
  }, [ref]);
}
