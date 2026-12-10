// Popover neo dưới một nút của thanh lọc (chip, nút nhóm, nút ghim): Esc/bấm ngoài đóng, không tràn cửa sổ.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isEditableTarget } from './useFilterHistory';

type Props = {
  bar: React.RefObject<HTMLElement | null>; anchor: string; inside: string; label: string; testId: string; type: string;
  width?: number; onClose(refocus: boolean): void; children: React.ReactNode;
  /** Chân cố định đáy popover (vd. thẻ đang lọc): thân cuộn riêng, chân không làm nội dung phía trên dịch chỗ.
   `null` = có khung thân/chân nhưng chưa có chân (cấu trúc DOM không đổi khi chân xuất hiện, nên bảng bên trong không bị dựng lại); bỏ trống = popover thường. */
  footer?: React.ReactNode | null;
};

export function FilterPopover({ bar, anchor, inside, label, testId, type, width = 300, onClose, children, footer }: Props): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; hidden: boolean } | null>(null);
  const close = useRef(onClose); close.current = onClose;
  useLayoutEffect(() => {
    const place = () => {
      const r = bar.current?.querySelector(anchor)?.getBoundingClientRect();
      if (!r) return;
      // Nút bị cuộn khỏi khung nhìn của hàng thì popover ẩn theo (không trôi lơ lửng giữa không).
      const view = bar.current?.querySelector('.fa-fb-scroll')?.getBoundingClientRect();
      const hidden = !!view && view.width > 0 && (r.right <= view.left || r.left >= view.right);
      const w = Math.min(width, window.innerWidth - 16);
      setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), top: r.bottom + 6, hidden });
    };
    place();
    window.addEventListener('resize', place);
    const scroller = bar.current?.querySelector('.fa-fb-scroll');
    scroller?.addEventListener('scroll', place);
    return () => { window.removeEventListener('resize', place); scroller?.removeEventListener('scroll', place); };
  }, [bar, anchor, width]);
  useEffect(() => {
    root.current?.focus();
    // Ô nhập còn chữ (tìm font, tìm ngôn ngữ) giữ Esc cho mình để xoá chữ; mọi chỗ khác Esc đóng popover và không lọt xuống dưới.
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isEditableTarget(e.target) && (e.target as HTMLInputElement).value) return;
      e.preventDefault(); e.stopImmediatePropagation(); close.current(true);
    };
    // Bấm ra ngoài thì đóng; bấm vào nút khác trên cùng thanh do chính nút đó xử lý.
    const down = (e: PointerEvent) => { const el = e.target as Element; if (!root.current?.contains(el) && !el.closest?.(inside)) close.current(false); };
    document.addEventListener('keydown', key, true);
    document.addEventListener('pointerdown', down, true);
    return () => { document.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', down, true); };
  }, [inside]);
  return createPortal(
    <div ref={root} className={`fa-fb-pop${footer !== undefined ? ' fa-fb-pop--foot' : ''}`} role="dialog" aria-label={label} tabIndex={-1} data-testid={testId} data-type={type}
      style={{ width: `min(${width}px, calc(100vw - 16px))`, ...(pos ? { left: pos.left, top: pos.top, maxHeight: `calc(100vh - ${pos.top + 12}px)`, visibility: pos.hidden ? 'hidden' as const : undefined } : {}) }}>
      {footer !== undefined ? <><div className="fa-fb-body" data-testid="popover-body">{children}</div>{footer && <div className="fa-fb-foot" data-testid="popover-foot">{footer}</div>}</> : children}
    </div>, document.body);
}
