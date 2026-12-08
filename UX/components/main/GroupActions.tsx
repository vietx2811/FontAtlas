import { useState } from 'react';
import type { MenuAnchor, MenuEntry } from '../ui/Menu';
import { Menu } from '../ui/Menu';
import { Tooltip } from '../ui/Tooltip';

/** Các mục menu của một nhóm đang chọn, vẽ thành nút (thanh chọn và Side Peek dùng chung với menu chuột phải). */
export function GroupActions({ entries, className, iconOnly }: { entries: (at: () => MenuAnchor) => MenuEntry[]; className: string; /** Thanh chọn hẹp (Side Peek đang mở): chỉ icon, chữ ở tooltip. */ iconOnly?: boolean }): React.JSX.Element {
  const [sub, setSub] = useState<{ id: string; at: MenuAnchor; el: HTMLElement } | null>(null);
  const [last, setLast] = useState<MenuAnchor>({ x: 0, y: 0 });
  let anchor = last;
  const list = entries(() => anchor);
  return (
    <div className={className}>
      {list.map(e => {
        if (e.type === 'sep' || e.type === 'label') return null;
        if (e.id === 'reveal' && e.disabled) return null; // chỉ dùng được cho một họ
        const full = e.hint ? `${e.label} · ${e.hint}` : e.label;
        const tip = e.disabled && e.reason ? e.reason : iconOnly ? full : null;
        const button = (
          <button type="button" data-testid={`group-${e.id}`} aria-label={iconOnly ? full : undefined} aria-disabled={e.disabled || undefined} aria-haspopup={e.items ? 'menu' : undefined}
            onClick={ev => {
              if (e.disabled) return;
              anchor = { rect: ev.currentTarget.getBoundingClientRect() }; setLast(anchor);
              if (e.items) setSub({ id: e.id, at: anchor, el: ev.currentTarget }); else e.onSelect?.();
            }}>
            {e.icon}{!iconOnly && <><span>{e.label}</span>{e.hint && <small>{e.hint}</small>}</>}
          </button>
        );
        return tip ? <Tooltip key={e.id} label={tip}>{button}</Tooltip> : <span key={e.id} style={{ display: 'contents' }}>{button}</span>;
      })}
      {sub && (() => {
        const e = list.find(x => x.type !== 'sep' && x.type !== 'label' && x.id === sub.id);
        return e && e.type !== 'sep' && e.type !== 'label' && e.items
          ? <Menu entries={e.items} anchor={sub.at} label={e.label} returnFocus={sub.el} onClose={() => setSub(null)} />
          : null;
      })()}
    </div>
  );
}
