import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Api } from '../../api';
import { t } from '../../i18n';
import { usePairingTips } from '../../store/pairingTips';
import { Tooltip } from '../ui/Tooltip';
import { Icon } from '../sidebar/icons';
import { roleGloss, roleLabel } from './deskRoles';
import './pairingTips.css';

const TOTAL = 3;
/** Phần tử mà mỗi bước trỏ tới; bước 3 lùi về nút Smart Suggest khi chưa có nháp để lưu. */
const TARGETS: Record<1 | 2 | 3, string[]> = {
  1: ['.fa-tray-main > h2', '[data-testid=desk-preview]'],
  2: ['[data-testid=desk-combo-suggest]'],
  3: ['[data-testid=draft-save]', '[data-testid=desk-combo-suggest]'],
};
const W = 272, GAP = 12, EDGE = 8;
/** Các lớp nằm trên coach-mark: menu, hộp thoại, popover, tooltip, popover lọc khay, menu của một vai. */
const ABOVE_TIP = '[role="menu"], [role="dialog"]:not(.fa-coach), [role="alertdialog"], [aria-modal="true"], [role="tooltip"], .fa-tray-pop:not([hidden]), [data-menu="open"]';

type Pos = { left: number; top: number; arrow: number; side: 'top' | 'bottom' | 'left' | 'right'; w: number; row: boolean };
const find = (step: 1 | 2 | 3): HTMLElement | null => { for (const s of TARGETS[step]) { const el = document.querySelector<HTMLElement>(s); if (el) return el; } return null; };

function place(target: HTMLElement, h: number, prefer: 'top' | 'bottom', align: 'center' | 'start'): Pos {
  const r = target.getBoundingClientRect();
  const room = { top: r.top - GAP - EDGE, bottom: window.innerHeight - r.bottom - GAP - EDGE };
  const side = room[prefer] >= h || room[prefer] >= room[prefer === 'top' ? 'bottom' : 'top'] ? prefer : prefer === 'top' ? 'bottom' : 'top';
  // 'start': mép trái thẻ thẳng với mép trái phần tử (khay chọn font rộng cả hàng, không để thẻ trôi sang thanh bên).
  const cx = align === 'start' ? r.left + Math.min(r.width / 2, 36) : r.left + r.width / 2;
  const left = Math.min(Math.max(EDGE, align === 'start' ? r.left - 8 : cx - W / 2), window.innerWidth - W - EDGE);
  const top = side === 'bottom' ? r.bottom + GAP : Math.max(EDGE, r.top - GAP - h);
  return { left, top, arrow: Math.min(Math.max(16, cx - left), W - 16), side, w: W, row: false };
}

const ROW_W = 480, MIN_W = 240;
/** Thẻ đặt ở `pos` có đè nút/ô nhập nào (ngoài nút đang trỏ và chính thẻ) không. */
const coversControl = (pos: Pos, h: number, target: HTMLElement): boolean => [...document.querySelectorAll('button, input, select, [role=tab]')].some(el => {
  if (el === target || target.contains(el) || el.closest('.fa-coach')) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.left < pos.left + pos.w && r.right > pos.left && r.top < pos.top + h && r.bottom > pos.top;
});
/**
 * Bước chỉ vào nút ở thanh trên: ưu tiên đặt thẻ BÊN CẠNH nút (không phủ preview ngay dưới thanh): một hàng ngang thấp (~44px, lọt trong thanh)
 * hoặc thẻ xếp dọc, bên trái rồi bên phải. Chỗ nào đè nút khác của thanh thì bỏ; không còn chỗ thì đặt dưới nút.
 */
function placeBeside(target: HTMLElement, h: number): Pos {
  const r = target.getBoundingClientRect();
  const space = { left: r.left - GAP - EDGE, right: window.innerWidth - r.right - GAP - EDGE };
  const sides: ('left' | 'right')[] = space.left >= space.right ? ['left', 'right'] : ['right', 'left'];
  const cy = r.top + r.height / 2;
  const at = (side: 'left' | 'right', row: boolean): Pos => {
    const w = row ? ROW_W : Math.min(W, space[side]);
    const hh = row ? 44 : h;
    const x = side === 'left' ? r.left - GAP - w : r.right + GAP;
    const top = Math.max(EDGE / 2, cy - hh / 2);
    return { left: Math.min(Math.max(EDGE, x), window.innerWidth - w - EDGE), top, arrow: Math.min(Math.max(14, cy - top), hh - 14), side, w, row };
  };
  const options = [
    ...sides.filter(s => space[s] >= ROW_W).map(s => at(s, true)),
    ...sides.filter(s => space[s] >= MIN_W).map(s => at(s, false)),
  ];
  return options.find(p => !coversControl(p, p.row ? 44 : h, target)) ?? place(target, h, 'bottom', 'center');
}

const term = (role: string) => <Tooltip label={roleGloss(role)!}><span className="fa-coach-term" tabIndex={0}>{roleLabel(role)}</span></Tooltip>;

/**
 * Coach-mark tuần tự (3 bước) thay khối hướng dẫn cố định: bước 1 trỏ khay chọn font cho Display, bước 2 trỏ Smart Suggest, bước 3 trỏ Lưu combo.
 * Tự sang bước sau khi người dùng làm đúng thao tác (đã có font → 2; nháp Smart mở → 3). Tiếp / Bỏ qua / × / Esc; xong hoặc bỏ qua thì nhớ vĩnh viễn.
 */
export function PairingTips({ api, hasFont, draftOpen }: { api: Api; hasFont: boolean; draftOpen: boolean }): React.JSX.Element | null {
  const { loaded, done, run } = usePairingTips();
  const [floor, setFloor] = useState<1 | 2 | 3>(1);
  const [pos, setPos] = useState<Pos | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { void usePairingTips.getState().hydrate(api); }, [api]);
  useEffect(() => { setFloor(1); }, [run]);
  useEffect(() => { if (!draftOpen) setFloor(f => (f === 3 ? 2 : f)); }, [draftOpen]);
  const auto: 1 | 2 | 3 = !hasFont ? 1 : !draftOpen ? 2 : 3;
  const step = Math.max(auto, floor) as 1 | 2 | 3;
  const active = loaded && !done;

  useLayoutEffect(() => {
    if (!active) return;
    const update = () => { const el = find(step); const h = box.current?.offsetHeight ?? 150; setPos(el ? (el.matches('[data-testid=desk-combo-suggest]') ? placeBeside(el, h) : place(el, h, step === 1 ? 'top' : 'bottom', step === 1 ? 'start' : 'center')) : null); };
    update();
    const timer = setInterval(update, 250); // layout đổi (khay nạp xong, nháp mở…) mà không có sự kiện chung
    window.addEventListener('resize', update); window.addEventListener('scroll', update, true);
    return () => { clearInterval(timer); window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true); };
  }, [active, step]);
  useEffect(() => {
    if (!active) return;
    // Nghe ở capture để Esc đóng tip trước khi Desk coi là "rời bàn"; nhưng còn lớp nào nằm trên tip (hoặc đang gõ) thì nhường phím cho nó.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if ((e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable]') || document.querySelector(ABOVE_TIP)) return;
      e.stopPropagation(); usePairingTips.getState().finish(api);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active, api]);

  if (!active || !pos) return null;
  const finish = () => usePairingTips.getState().finish(api);
  const body = step === 1 ? <>{t('guide.step1')} {term('display')}</>
    : step === 2 ? <><Tooltip label={t('guide.smart.tip')}><span className="fa-coach-term" tabIndex={0}>{t('cs.smart')}</span></Tooltip> {t('guide.step2')} {term('body')}</>
    : <><Tooltip label={t('guide.combo.tip')}><span className="fa-coach-term" tabIndex={0}>{t('cs.save')}</span></Tooltip> {t('guide.step3')}</>;
  return createPortal(
    <div ref={box} className="fa-coach" role="dialog" aria-label={t('tip.title')} data-testid="pairing-tip" data-step={step} data-side={pos.side} data-layout={pos.row ? 'row' : 'stack'} style={{ left: pos.left, top: pos.top, width: pos.w, ['--arrow' as string]: `${pos.arrow}px` }}>
      <div className="fa-coach-head">
        <span className="fa-coach-count" data-testid="pairing-tip-count">{t('tip.count', { n: step, total: TOTAL })}</span>
        <button type="button" className="fa-coach-x" data-testid="pairing-tip-close" aria-label={t('tip.close')} onClick={finish}><Icon name="x" size={12} /></button>
      </div>
      <p className="fa-coach-body">{body}</p>
      <p className="fa-coach-sub">{t(`tip.sub.${step}` as 'tip.sub.1')}</p>
      <div className="fa-coach-actions">
        <button type="button" className="fa-coach-skip" data-testid="pairing-tip-skip" onClick={finish}>{t('tip.skip')}</button>
        {step < TOTAL
          ? <button type="button" className="fa-coach-next" data-testid="pairing-tip-next" onClick={() => setFloor(f => Math.max(f, step + 1) as 1 | 2 | 3)}>{t('tip.next')}</button>
          : <button type="button" className="fa-coach-next" data-testid="pairing-tip-next" onClick={finish}>{t('tip.done')}</button>}
      </div>
    </div>,
    document.body,
  );
}
