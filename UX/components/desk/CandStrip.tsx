// Khay thẻ ứng viên ở đáy Pairing Studio: một hàng cuộn ngang. Chuột chỉ có bánh lăn dọc nên đổi sang ngang; nút ‹ › khi tràn;
// chọn bằng phím mũi tên thì cuộn theo thẻ đang chọn.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { Icon } from '../sidebar/icons';

/** Chừa mép khi cuộn tới thẻ đang chọn: vùng mờ bên phải và nhãn nhóm dính bên trái. */
const EDGE = 40;

export function CandStrip({ label, stale, selected, children }: { label: string; stale: boolean; selected: number; children: React.ReactNode }): React.JSX.Element {
  const ref = useRef<HTMLUListElement>(null);
  const [more, setMore] = useState({ over: false, prev: false, next: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const now = { over: max > 1, prev: el.scrollLeft > 1, next: el.scrollLeft < max - 1 };
    setMore(was => (was.over === now.over && was.prev === now.prev && was.next === now.next ? was : now));
  }, []);

  // Số thẻ đổi theo nguồn/lọc: đo lại sau mỗi lần dựng.
  useLayoutEffect(measure);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      // Vuốt ngang (trackpad, shift + lăn) trình duyệt đã tự cuộn.
      if (Math.abs(e.deltaX) >= Math.abs(e.deltaY) || el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      el.scrollLeft += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      measure();
    };
    el.addEventListener('wheel', wheel, { passive: false }); // React gắn wheel dạng passive nên không preventDefault được
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => { el.removeEventListener('wheel', wheel); ro?.disconnect(); };
  }, [measure]);

  useLayoutEffect(() => {
    const el = ref.current;
    const card = el?.querySelector<HTMLElement>('[role=option][aria-selected="true"]');
    if (!el || !card || selected < 0) return;
    const box = el.getBoundingClientRect(), c = card.getBoundingClientRect();
    if (c.right > box.right - EDGE) el.scrollLeft += c.right - (box.right - EDGE);
    else if (c.left < box.left + EDGE) el.scrollLeft -= box.left + EDGE - c.left;
    measure();
  }, [selected, measure]);

  const page = (dir: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy?.({ left: dir * Math.round(el.clientWidth * 0.8), behavior: calm ? 'auto' : 'smooth' });
  };
  const arrow = (dir: 1 | -1) => more.over && (
    <button type="button" className="fa-cstrip-btn" data-testid={dir < 0 ? 'tray-prev' : 'tray-next'} aria-label={t(dir < 0 ? 'tray.scrollPrev' : 'tray.scrollNext')}
      disabled={dir < 0 ? !more.prev : !more.next} onClick={() => page(dir)}>
      <Icon name={dir < 0 ? 'back' : 'chevron'} size={14} />
    </button>
  );

  return (
    <div className="fa-cstrip" data-more={more.next || undefined}>
      {arrow(-1)}
      <ul ref={ref} className="fa-desk-cands" role="listbox" aria-label={label} data-stale={stale ? 'true' : undefined} onScroll={measure}>{children}</ul>
      {arrow(1)}
    </div>
  );
}
