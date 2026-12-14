import { cloneElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement, ReactNode, Ref } from 'react';
import { createPortal } from 'react-dom';
import { shortcutText } from '../../platform';
import './tooltip.css';

export const TOOLTIP_DELAY_MS = 450;
const GAP = 8;
const EDGE = 8;

type Props = {
  label: ReactNode;
  /** Phím tắt hiện cạnh chữ, ví dụ "⌘,". */
  shortcut?: string;
  /** Một phần tử DOM duy nhất (nút, span…) nhận được ref và các sự kiện chuột/bàn phím. */
  children: ReactElement;
  disabled?: boolean;
  /** Chỉ hiện khi nội dung của phần tử thật sự bị cắt (ellipsis). */
  onlyIfTruncated?: boolean;
  delay?: number;
  /** 'left': hiện bên trái phần tử (thanh công cụ dọc sát mép phải); thiếu chỗ thì quay về trên/dưới. */
  side?: 'left' | 'right';
};

type Handlers = {
  onPointerEnter?(e: React.PointerEvent): void; onPointerLeave?(e: React.PointerEvent): void; onPointerDown?(e: React.PointerEvent): void;
  onFocus?(e: React.FocusEvent): void; onBlur?(e: React.FocusEvent): void; onKeyDown?(e: React.KeyboardEvent): void; ref?: Ref<HTMLElement>;
  'aria-describedby'?: string;
};

let closeCurrent: (() => void) | null = null;

/** Cắt ngang (một dòng) hoặc cắt dọc (kẹp nhiều dòng). */
export const isTruncated = (el: Element | null): boolean => !!el && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 4);

const focusVisible = (el: Element): boolean => {
  try { return el.matches(':focus-visible'); } catch { return true; }
};

/** Chú thích nổi cho nút icon, huy hiệu và tên bị cắt. Hover ~450 ms, focus bàn phím hiện ngay, Esc ẩn. */
export function Tooltip({ label, shortcut, children, disabled, onlyIfTruncated, delay = TOOLTIP_DELAY_MS, side }: Props): React.JSX.Element {
  const id = useId();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLElement | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Thế hệ hover: mỗi lần đóng tăng lên, nên timer mở của lần hover cũ (nếu chạy trễ) không bao giờ mở lại tooltip.
  const gen = useRef(0);
  const hide = useCallback(() => {
    gen.current += 1;
    clearTimeout(timer.current); timer.current = undefined;
    // Gỡ ngữ nghĩa NGAY, không đợi React commit: phần tử (nếu còn một nhịp) không mang role/id và bị ẩn khỏi cây truy cập.
    const el = tip.current;
    if (el) { el.removeAttribute('role'); el.removeAttribute('id'); el.setAttribute('aria-hidden', 'true'); }
    const t = trigger.current;
    if (t && el) {
      const rest = (t.getAttribute('aria-describedby') ?? '').split(/\s+/).filter((x) => x && x !== el.dataset.tipId);
      if (rest.length) t.setAttribute('aria-describedby', rest.join(' ')); else t.removeAttribute('aria-describedby');
    }
    setOpen(false);
  }, []);
  // Đọc props qua ref lúc mở: tooltip đang chờ không dùng nhãn/trạng thái cũ, và các callback bên dưới ổn định.
  const live = useRef({ label, disabled, onlyIfTruncated });
  live.current = { label, disabled, onlyIfTruncated };
  const reveal = useCallback((g?: number) => {
    if (g !== undefined && g !== gen.current) return;
    const { label: l, disabled: d, onlyIfTruncated: cut } = live.current;
    if (d || l === null || l === undefined || l === '' || l === false) return;
    if (cut && !isTruncated(trigger.current)) return;
    closeCurrent?.();
    closeCurrent = hide;
    setOpen(true);
  }, [hide]);
  const schedule = useCallback(() => { clearTimeout(timer.current); const g = gen.current; timer.current = setTimeout(() => reveal(g), delay); }, [reveal, delay]);

  useEffect(() => () => { clearTimeout(timer.current); if (closeCurrent === hide) closeCurrent = null; }, [hide]);
  useEffect(() => { if (disabled && open) hide(); }, [disabled, open, hide]);

  // Đặt vị trí sau khi đo: lật xuống dưới nếu thiếu chỗ phía trên, kẹp ngang trong cửa sổ.
  useLayoutEffect(() => {
    const el = tip.current; const t = trigger.current;
    if (!open || !el || !t) return;
    const r = t.getBoundingClientRect();
    const w = el.offsetWidth; const h = el.offsetHeight;
    const toLeft = side === 'left' && r.left - w - GAP >= EDGE;
    if (toLeft) {
      el.style.left = `${Math.round(r.left - w - GAP)}px`;
      el.style.top = `${Math.round(Math.min(Math.max(EDGE, r.top + r.height / 2 - h / 2), window.innerHeight - h - EDGE))}px`;
      el.dataset.placement = 'left'; el.style.visibility = 'visible';
      return;
    }
    if (side === 'right' && r.right + GAP + w <= window.innerWidth - EDGE) {
      el.style.left = `${Math.round(r.right + GAP)}px`;
      el.style.top = `${Math.round(Math.min(Math.max(EDGE, r.top + r.height / 2 - h / 2), window.innerHeight - h - EDGE))}px`;
      el.dataset.placement = 'right'; el.style.visibility = 'visible';
      return;
    }
    const above = r.top - h - GAP >= EDGE;
    const top = above ? r.top - h - GAP : r.bottom + GAP;
    // Tổ tiên có data-tip-bounds (vd panel chi tiết) thì tooltip không tràn ra ngoài khung đó.
    const b = t.closest('[data-tip-bounds]')?.getBoundingClientRect();
    const lo = Math.max(EDGE, b ? b.left + EDGE : 0);
    const hi = Math.min(window.innerWidth - w - EDGE, b ? b.right - w - EDGE : Infinity);
    const left = Math.min(Math.max(lo, r.left + r.width / 2 - w / 2), Math.max(lo, hi));
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.dataset.placement = above ? 'top' : 'bottom';
    el.style.visibility = 'visible';
  }, [open, side]);

  // Esc đóng tooltip đang hiện dù focus ở đâu (tooltip mở bằng hover khi focus nằm trên thẻ…). Chặn tại giai đoạn capture để Esc đó KHÔNG
  // lọt tới các phím tắt khác (bỏ chọn, đóng menu): Esc đầu tiên chỉ đóng tooltip.
  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') { hide(); e.stopPropagation(); } };
    document.addEventListener('keydown', onEsc, true);
    return () => document.removeEventListener('keydown', onEsc, true);
  }, [open, hide]);

  // Cuộn hoặc đổi cỡ cửa sổ: vị trí cũ không còn đúng.
  useEffect(() => {
    if (!open) return;
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => { window.removeEventListener('scroll', hide, true); window.removeEventListener('resize', hide); };
  }, [open, hide]);

  const child = children as ReactElement<Handlers>;
  const own = child.props;
  const setRef = (node: HTMLElement | null) => {
    trigger.current = node;
    const r = own.ref;
    if (typeof r === 'function') r(node);
    else if (r && typeof r === 'object') (r as { current: HTMLElement | null }).current = node;
  };
  const cloned = cloneElement(child, {
    ref: setRef,
    'aria-describedby': open ? [own['aria-describedby'], id].filter(Boolean).join(' ') : own['aria-describedby'],
    onPointerEnter: (e: React.PointerEvent) => { own.onPointerEnter?.(e); if (e.pointerType !== 'touch') schedule(); },
    onPointerLeave: (e: React.PointerEvent) => { own.onPointerLeave?.(e); hide(); },
    onPointerDown: (e: React.PointerEvent) => { own.onPointerDown?.(e); hide(); },
    onFocus: (e: React.FocusEvent) => { own.onFocus?.(e); if (focusVisible(e.currentTarget)) { clearTimeout(timer.current); reveal(); } },
    onBlur: (e: React.FocusEvent) => { own.onBlur?.(e); hide(); },
    onKeyDown: (e: React.KeyboardEvent) => { own.onKeyDown?.(e); },
  } as Partial<Handlers>);

  return (
    <>
      {cloned}
      {open && createPortal(
        <div ref={tip} id={id} data-tip-id={id} role="tooltip" className="fa-tip" style={{ visibility: 'hidden' }}>
          <span>{label}</span>
          {shortcut && <kbd>{shortcutText(shortcut)}</kbd>}
        </div>,
        document.body,
      )}
    </>
  );
}
