// Toast đứng giữa-dưới VÙNG NỘI DUNG (không theo cả cửa sổ nên không đè sidebar), né khay của Pairing Studio và thanh chọn.
import { useEffect } from 'react';

const GAP = 16, PILL_GAP = 8;
type Box = { left: number; top: number; width: number; height: number };

export function toastAnchor(view: { width: number; height: number }, area: Box | null, obstacles: { tray?: Box | null; pill?: Box | null }): { x: number; bottom: number } {
  const over = (b: Box | null | undefined, gap: number) => (b && b.height > 0 ? view.height - b.top + gap : 0);
  return {
    x: Math.round(area ? area.left + area.width / 2 : view.width / 2),
    bottom: Math.round(Math.max(GAP, over(obstacles.tray, GAP), over(obstacles.pill, PILL_GAP))),
  };
}

export function readToastAnchor(doc: Document): { x: number; bottom: number } {
  const box = (sel: string) => doc.querySelector(sel)?.getBoundingClientRect() ?? null;
  const area = ['[data-testid=pairing-desk]', '.fa-main'].map(box).find(b => b && b.width > 0) ?? null;
  return toastAnchor({ width: window.innerWidth, height: window.innerHeight }, area, { tray: box('.fa-desk-picker'), pill: box('.fa-selpill') });
}

/** Chỉ đo khi đang có thông báo; đo lại khi cửa sổ đổi cỡ hoặc DOM đổi (mở Studio, hiện thanh chọn), tối đa một lần mỗi khung hình. */
export function useToastAnchor(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const apply = () => {
      frame = 0;
      if (typeof document === 'undefined') return; // khung hình muộn sau khi môi trường (test) đã bị huỷ
      const { x, bottom } = readToastAnchor(document);
      const s = document.documentElement.style;
      s.setProperty('--toast-x', `${x}px`); s.setProperty('--toast-bottom', `${bottom}px`);
    };
    const later = () => { if (!frame) frame = requestAnimationFrame(apply); };
    apply();
    const mo = new MutationObserver(later);
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', later);
    return () => { mo.disconnect(); window.removeEventListener('resize', later); cancelAnimationFrame(frame); };
  }, [active]);
}
