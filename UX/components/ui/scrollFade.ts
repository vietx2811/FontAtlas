/**
 * Thanh cuộn kiểu overlay: mảnh, không track, chỉ hiện khi đang cuộn rồi mờ dần sau ~1 giây.
 * `scroll` không nổi bọt nên bắt ở pha capture trên document; phần tử đang cuộn nhận `data-scrolling` (CSS ở index.css đổi màu thanh cuộn).
 */
export const SCROLL_FADE_MS = 1000;

export function installScrollFade(doc: Document = document): () => void {
  const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>();
  const onScroll = (e: Event) => {
    const t = e.target;
    const el = t instanceof Element ? t : t === doc ? doc.documentElement : null;
    if (!el) return;
    el.setAttribute('data-scrolling', '');
    const old = timers.get(el); if (old) clearTimeout(old);
    timers.set(el, setTimeout(() => { el.removeAttribute('data-scrolling'); timers.delete(el); }, SCROLL_FADE_MS));
  };
  doc.addEventListener('scroll', onScroll, { capture: true, passive: true });
  return () => doc.removeEventListener('scroll', onScroll, { capture: true });
}
