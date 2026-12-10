/** Vị trí cuộn của lưới chính (`.fa-lib`): "Xem tất cả" font giống lưu lại, "Quay lại" trả về sau khi lưới dựng lại. */
export function gridScroller(root: ParentNode = document): HTMLElement | null {
  const lib = root.querySelector('.fa-lib');
  if (!lib) return null;
  for (const el of lib.querySelectorAll<HTMLElement>('div')) {
    if (el.scrollHeight > el.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) return el;
  }
  return null;
}
export const gridScrollTop = (): number => gridScroller()?.scrollTop ?? 0;

/** Lưới nạp lại bất đồng bộ nên thử vài khung hình tới khi cuộn được tới `top` (hoặc hết lượt). */
export function restoreGridScroll(top: number, tries = 40): void {
  if (top <= 0) return;
  const step = (n: number) => {
    const el = gridScroller();
    if (el && el.scrollHeight - el.clientHeight >= top) { el.scrollTop = top; return; }
    if (n > 0) requestAnimationFrame(() => step(n - 1));
  };
  requestAnimationFrame(() => step(tries));
}
