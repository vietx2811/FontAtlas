// Chuông ở chân thanh bên: việc cần xử lý và việc nền đã xong. Vòng tiến độ của việc đang chạy vẫn ở khay riêng.
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../../i18n';
import { useInboxStore, type InboxItem, type InboxStore } from '../../store/inbox';
import { Menu, type MenuAnchor } from '../ui/Menu';
import { Tooltip } from '../ui/Tooltip';
import { Icon } from './icons';
import './notificationBell.css';

export function ago(at: number, now: number): string {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return t('notif.now');
  if (min < 60) return t('notif.min', { n: min });
  if (min < 1440) return t('notif.hour', { n: Math.floor(min / 60) });
  return t('notif.day', { n: Math.floor(min / 1440) });
}

/** Màu icon theo nghĩa: cập nhật = màu nhấn, cần xử lý = cam đỏ, xong = xanh lá, trùng = xám. */
export function tone(item: Pick<InboxItem, 'group' | 'icon'>): 'accent' | 'warn' | 'ok' | 'muted' {
  if (item.icon === 'up') return 'accent';
  if (item.group === 'action') return 'warn';
  return item.icon === 'copy' ? 'muted' : 'ok';
}

function Row({ item, now, onRun, onRemove }: { item: InboxItem; now: number; onRun(): void; onRemove(): void }): React.JSX.Element {
  return (
    <li className="fa-nc-row" data-group={item.group} data-unread={!item.read || undefined} data-testid="notif-row">
      <span className="fa-nc-ico" data-tone={tone(item)} data-bang={item.group === 'action' && item.icon !== 'up' && item.icon !== 'info' ? true : undefined}><Icon name={item.icon} size={15} /></span>
      <span className="fa-nc-title">{item.title}</span>
      <span className="fa-nc-when">{ago(item.at, now)}{!item.read && <i className="fa-nc-dot" role="img" aria-label={t('notif.unread')} />}</span>
      <button type="button" className="fa-nc-x" aria-label={t('notif.remove', { title: item.title })} onClick={onRemove}><Icon name="x" size={12} /></button>
      {(item.sub || item.action) && (
        <span className="fa-nc-sub">
          {item.sub && <span>{item.sub}</span>}
          {item.action && <button type="button" className="fa-nc-btn" onClick={onRun}>{item.action.label}</button>}
        </span>
      )}
    </li>
  );
}

export function NotificationBell({ store = useInboxStore }: { store?: InboxStore }): React.JSX.Element {
  const items = store(s => s.items);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ left: number; bottom: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();
  const unread = items.filter(x => !x.read).length;
  const label = unread ? t('notif.buttonN', { n: unread }) : t('notif.button');

  useEffect(() => {
    if (!open) return;
    pop.current?.focus();
    const onDown = (e: PointerEvent) => { const n = e.target as Node; if (!pop.current?.contains(n) && !btn.current?.contains(n)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); btn.current?.focus(); } };
    document.addEventListener('pointerdown', onDown, true); document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey, true); };
  }, [open]);

  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const toggle = () => {
    if (!open) { const r = btn.current?.getBoundingClientRect(); if (r) setAt({ left: 8, bottom: Math.max(8, window.innerHeight - r.top + 6) }); }
    setOpen(o => !o);
  };
  const run = (x: InboxItem) => { store.getState().markRead(x.id); setOpen(false); x.action?.run(); };
  const now = Date.now();
  const need = items.filter(x => x.group === 'action');
  const done = items.filter(x => x.group === 'done');
  const rows = (list: InboxItem[]) => <ul>{list.map(x => <Row key={x.id} item={x} now={now} onRun={() => run(x)} onRemove={() => { store.getState().remove(x.id); pop.current?.focus(); }} />)}</ul>;

  return (
    <div className="fa-nc">
      <Tooltip label={label} disabled={open}>
        <button ref={btn} type="button" className="fa-iconbtn" data-testid="notif-button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} aria-controls={id} onClick={toggle}
          onContextMenu={e => { e.preventDefault(); setOpen(false); setMenu({ x: e.clientX, y: e.clientY }); }}
          onKeyDown={e => { if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); setOpen(false); setMenu({ rect: e.currentTarget.getBoundingClientRect() }); } }}>
          <Icon name="bell" size={16} />
        </button>
      </Tooltip>
      {menu && <Menu anchor={menu} label={t('notif.title')} focusFirst returnFocus={btn.current} onClose={() => setMenu(null)} entries={[
        { id: 'readAll', label: t('notif.readAll'), disabled: unread === 0, reason: t('notif.nothingUnread'), onSelect: () => store.getState().markAllRead() },
        { id: 'clearAll', label: t('notif.clearAll'), disabled: items.length === 0, reason: t('notif.empty'), onSelect: () => store.getState().clearAll() },
      ]} />}
      {unread > 0 && <span className="fa-nc-count" data-testid="notif-count" aria-hidden>{unread}</span>}
      {/* Sidebar thu gọn có overflow:hidden → vẽ ra ngoài bằng portal. */}
      {open && createPortal(
        <div ref={pop} id={id} tabIndex={-1} className="fa-ncpop" style={at ?? undefined} role="dialog" aria-label={t('notif.title')} data-testid="notif-popover">
          <div className="fa-nc-head">
            <b>{t('notif.title')}</b>
            {unread > 0 && <button type="button" onClick={() => store.getState().markAllRead()}>{t('notif.readAll')}</button>}
            {done.length > 0 && <button type="button" onClick={() => store.getState().clearDone()}>{t('notif.clearDone')}</button>}
          </div>
          {items.length === 0 && <div className="fa-nc-empty"><Icon name="check" size={22} /><span>{t('notif.empty')}</span></div>}
          {need.length > 0 && <><h3>{t('notif.action', { n: need.length })}</h3>{rows(need)}</>}
          {done.length > 0 && <><h3>{t('notif.done')}</h3>{rows(done)}</>}
        </div>, document.body)}
    </div>
  );
}
