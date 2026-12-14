import type { ReactNode } from 'react';
import { Icon, type IconName } from './icons';
import { useUiStore } from '../../store/ui';
import { useFaceDragStore } from '../../store/faceDrag';
import { useFinderDropStore } from '../../store/finderDrop';
import { Tooltip } from '../ui/Tooltip';
import { shortcutText } from '../../platform';
import { splitTail } from './setsGroups';

type Props = {
  icon?: IconName; swatch?: string | null; label: string; /** Chữ hiển thị khác `label` (vd tô đoạn khớp khi tìm). */ labelNode?: ReactNode; count?: number | string | null; current?: boolean;
  unavailable?: boolean; title?: string; kbd?: string; onClick(): void;
  /** Chuột phải, phím Menu hoặc ⇧F10; `rect` có khi mở bằng bàn phím. Không có → không chặn menu hệ thống. */
  onContextMenu?(at: { x: number; y: number; keyboard: boolean; el: HTMLElement }): void; onRename?(): void; /** Khoá để tìm lại nút (trả focus sau khi đổi tên). */ navId?: string; /** Mục đang được menu nhắm tới. */ context?: boolean; more?: ReactNode; /** Icon trạng thái nhỏ cạnh tên (vd còn file chỉ trên cloud): mặc định chỉ có thế, chi tiết nằm ở `sub` khi chọn. */ status?: ReactNode; /** Dòng phụ nhỏ dưới mục (không bấm được). */ sub?: ReactNode;
  /** Mục nhận font thả vào (dự án). `here` = đang xem chính mục này: không thả được. */ drop?: { kind?: 'col' | 'case' | 'active' | 'compare'; id: number; name: string; here: boolean };
};

export function NavItem({ icon, swatch, label, labelNode, count, current, unavailable, title, kbd, onClick, more, status, sub, onContextMenu, onRename, context, navId, drop }: Props): React.JSX.Element {
  const [head, tail] = splitTail(label);
  const over = useFaceDragStore(s => (drop && s.drag?.over?.kind === (drop.kind ?? 'col') && s.drag.over.id === drop.id ? (s.drag.over.valid ? 'ok' : 'no') : undefined));
  const finderOver = useFinderDropStore(s => (drop && s.over?.kind === (drop.kind ?? 'col') && s.over.id === drop.id ? 'ok' : undefined));
  const finderArmed = useFinderDropStore(s => !!drop && s.armed && (drop.kind ?? 'col') !== 'active' && drop.kind !== 'compare');
  const dragging = useFaceDragStore(s => !!drop && s.drag !== null);
  return (
    <div className="fa-nav-wrap" data-drop-col={drop && (drop.kind ?? 'col') === 'col' ? drop.id : undefined} data-drop-case={drop?.kind === 'case' ? drop.id : undefined} data-drop-active={drop?.kind === 'active' ? drop.id : undefined} data-drop-compare={drop?.kind === 'compare' ? drop.id : undefined} data-drop-name={drop?.name} data-drop-here={drop?.here ? 'true' : undefined} data-drop-over={over ?? finderOver} data-drop-armed={(dragging && !drop?.here) || finderArmed ? 'true' : undefined}>
      {/* Có chú thích riêng (đường dẫn, trạng thái) thì luôn hiện; không thì chỉ hiện khi tên bị cắt. */}
      <Tooltip label={title ?? label} onlyIfTruncated={title === undefined}>
      <button type="button" className={`fa-nav${unavailable ? ' fa-ejected' : ''}`} aria-current={current ? 'true' : undefined}
        data-unavailable={unavailable ? 'true' : undefined} aria-label={count != null ? `${label} ${count}` : label} onClick={onClick}
        data-context={context ? 'true' : undefined} data-nav-id={navId} onDoubleClick={onRename}
        onContextMenu={onContextMenu ? e => { e.preventDefault(); onContextMenu({ x: e.clientX, y: e.clientY, keyboard: false, el: e.currentTarget }); } : undefined}
        onKeyDown={e => {
          if (onContextMenu && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); onContextMenu({ x: r.left + 24, y: r.bottom - 4, keyboard: true, el: e.currentTarget }); }
          else if (onRename && e.key === 'F2') { e.preventDefault(); onRename(); }
        }}>
        {swatch !== undefined && <span className="fa-swatch" style={{ background: swatch ?? 'var(--muted)' }} aria-hidden />}
        {icon && <Icon name={icon} />}
        {labelNode ? <span className="fa-lbl">{labelNode}</span> : tail ? <span className="fa-lbl fa-split"><span>{head}</span><span>{tail}</span></span> : <span className="fa-lbl">{label}</span>}
        {status}
        {kbd && <span className="fa-kbd">{shortcutText(kbd)}</span>}
        {count != null && <span className="fa-n">{count}</span>}
      </button>
      </Tooltip>
      {more}
      {sub}
    </div>
  );
}
