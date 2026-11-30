// Hàng chip lọc dưới Top Bar: mỗi filter một chip, bấm để chỉnh đúng filter đó trong popover.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Api } from '../../api';
import { t, tn } from '../../i18n';
import { useUiStore } from '../../store/ui';
import { useSourcesStore } from '../../store/sources';
import { useTagsStore } from '../../store/tags';
import { applyWithUndo, clearAllFilters, useFilterBar } from '../../store/filterBar';
import { modKey, shortcutText } from '../../platform';
import { Menu, type MenuAnchor, type MenuEntry } from '../ui/Menu';
import { Tooltip } from '../ui/Tooltip';
import { TermTip } from '../ui/terms';
import { AXIS_GROUPS } from './axisGroups';
import { FilterEditor } from './FilterEditor';
import { isEditableTarget } from './useFilterHistory';
import { BASE_TYPES, filterValues, removeType, typeLabel, typeTerm, valueText } from './filterTypes';
import './filterBar.css';

/** Giá trị đang bật theo loại + danh sách chip (đã đồng bộ thứ tự). */
export function useFilterChips(): { ids: string[]; values: Map<string, string[]> } {
  const filters = useUiStore(s => s.filters);
  const view = useUiStore(s => s.view);
  const sources = useSourcesStore(s => s.sources);
  const tags = useTagsStore(s => s.tags);
  const chips = useFilterBar(s => s.chips);
  const values = filterValues(filters, sources, view, tags);
  const key = [...values.keys()].join('|');
  useEffect(() => { useFilterBar.getState().sync(key ? key.split('|') : []); }, [key]);
  const ids = [...chips.filter(c => c.pinned || values.has(c.id)).map(c => c.id), ...[...values.keys()].filter(k => !chips.some(c => c.id === k))];
  return { ids, values };
}

function menuEntries(ids: string[]): MenuEntry[] {
  const item = (id: string): MenuEntry => ({ id, label: typeLabel(id), term: typeTerm(id), checked: ids.includes(id), onSelect: () => useFilterBar.getState().add(id) });
  return [...BASE_TYPES.map(item), { type: 'sep' }, ...AXIS_GROUPS.map(g => ({ id: `g-${g.id}`, label: g.title, items: g.axes.map(item) }) as MenuEntry)];
}

/** Nút "+ Filter" trên Top Bar; ⌥⌘F (Ctrl+Alt+F) mở menu từ bất kỳ đâu. */
export function AddFilterButton(): React.JSX.Element {
  const { ids } = useFilterChips();
  const open = useFilterBar(s => s.menuOpen);
  const setOpen = useFilterBar(s => s.setMenuOpen);
  const button = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  useLayoutEffect(() => { setAnchor(open && button.current ? { rect: button.current.getBoundingClientRect() } : null); }, [open]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (modKey(e) && e.altKey && !e.shiftKey && (e.code === 'KeyF' || e.key.toLowerCase() === 'f' || e.key === 'ƒ')) { e.preventDefault(); setOpen(!useFilterBar.getState().menuOpen); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); setOpen(false); };
  }, [setOpen]);
  return (
    <>
      <Tooltip label={t('fbar.add')} shortcut={shortcutText('⌥⌘F')} disabled={open}>
        <button ref={button} type="button" className="fa-fb-add" data-testid="add-filter" aria-haspopup="menu" aria-expanded={open} aria-label={t('fbar.add')} onClick={() => setOpen(!open)}>
          <span aria-hidden>＋</span><span>{t('fbar.addShort')}</span>
        </button>
      </Tooltip>
      {anchor && <Menu entries={menuEntries(ids)} anchor={anchor} focusFirst returnFocus={button.current} label={t('fbar.add')} onClose={() => setOpen(false)} />}
    </>
  );
}

const chipButtons = (root: HTMLElement | null) => [...(root?.querySelectorAll<HTMLButtonElement>('.fa-fb-main') ?? [])];
export const ANNOUNCE_MS = 500;
export const focusLastFilterChip = (): boolean => { const all = chipButtons(document.body); all.at(-1)?.focus(); return all.length > 0; };

export function FilterBar({ api, count }: { api: Api; count: number | null }): React.JSX.Element | null {
  const { ids, values } = useFilterChips();
  const filters = useUiStore(s => s.filters);
  const view = useUiStore(s => s.view);
  const sources = useSourcesStore(s => s.sources);
  const open = useFilterBar(s => s.open);
  const setOpen = useFilterBar(s => s.setOpen);
  const bar = useRef<HTMLDivElement>(null);
  const openShown = !!open && ids.includes(open);
  const countText = count === null ? '…' : tn('fbar.count', { n: count });
  const [announced, setAnnounced] = useState('');
  useEffect(() => { const timer = setTimeout(() => setAnnounced(count === null ? '' : countText), ANNOUNCE_MS); return () => clearTimeout(timer); }, [count, countText]);

  // Chip vừa thêm/mở nằm ngoài vùng nhìn của hàng cuộn ngang thì cuộn tới.
  useEffect(() => { if (open) bar.current?.querySelector(`[data-chip="${open}"]`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); }, [open]);
  if (!ids.length) return null;

  const remove = (id: string, focusNext: boolean) => {
    const at = ids.indexOf(id);
    useFilterBar.getState().drop(id);
    applyWithUndo(removeType(filters, id, sources, view), t('fhist.toast', { label: typeLabel(id) }));
    if (focusNext) requestAnimationFrame(() => { const rest = chipButtons(bar.current); rest[Math.min(at, rest.length - 1)]?.focus(); });
  };
  const onChipKey = (id: string) => (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (!e.repeat) remove(id, true); return; }
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const all = chipButtons(bar.current);
    all[(all.indexOf(e.currentTarget) + dir + all.length) % all.length]?.focus();
  };

  return (
    <div ref={bar} className="fa-fbar" role="toolbar" aria-label={t('fbar.bar')} data-testid="filter-bar">
      <div className="fa-fb-scroll">
        {ids.map(id => (
          <span key={id} className="fa-fb-chip" data-chip={id} data-set={values.has(id)} data-open={open === id}>
            <TermTip term={typeTerm(id)}>
              <button type="button" className="fa-fb-main" aria-haspopup="dialog" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)} onKeyDown={onChipKey(id)}>
                <span className="fa-fb-name">{typeLabel(id)}</span>
                <span className="fa-fb-value">{valueText(id, values.get(id), filters)}</span>
                <span className="fa-fb-caret" aria-hidden>▾</span>
              </button>
            </TermTip>
            <button type="button" className="fa-fb-x" aria-label={t('fbar.remove', { name: typeLabel(id) })} onClick={() => remove(id, false)}>×</button>
          </span>
        ))}
        <button type="button" className="fa-fb-addmini" aria-label={t('fbar.add')} onClick={() => useFilterBar.getState().setMenuOpen(true)}><span aria-hidden>＋</span></button>
      </div>
      <div className="fa-fb-end">
        <span className="fa-fb-count" data-testid="fbar-count">{countText}</span>
        {/* Đọc cho trình đọc màn hình sau khi số đứng yên: kéo thanh trượt không được đọc theo từng nhịp. */}
        <span className="fa-sr-only" role="status" data-testid="fbar-announce">{announced}</span>
        <button type="button" className="fa-fb-clear" onClick={clearAllFilters}>{t('fgroup.clearAll')}</button>
      </div>
      {openShown && <ChipPopover api={api} id={open!} bar={bar} onClose={refocus => { if (refocus) bar.current?.querySelector<HTMLElement>(`[data-chip="${open}"] .fa-fb-main`)?.focus(); setOpen(null); }} />}
    </div>
  );
}

const POP_W = 300;

function ChipPopover({ api, id, bar, onClose }: { api: Api; id: string; bar: React.RefObject<HTMLDivElement | null>; onClose(refocus: boolean): void }): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; hidden: boolean } | null>(null);
  const close = useRef(onClose); close.current = onClose;
  useLayoutEffect(() => {
    const place = () => {
      const r = bar.current?.querySelector(`[data-chip="${id}"]`)?.getBoundingClientRect();
      if (!r) return;
      // Chip bị cuộn khỏi khung nhìn của hàng thì popover ẩn theo (không trôi lơ lửng giữa không).
      const view = bar.current?.querySelector('.fa-fb-scroll')?.getBoundingClientRect();
      const hidden = !!view && view.width > 0 && (r.right <= view.left || r.left >= view.right);
      setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - POP_W - 8)), top: r.bottom + 6, hidden });
    };
    place();
    window.addEventListener('resize', place);
    const scroller = bar.current?.querySelector('.fa-fb-scroll');
    scroller?.addEventListener('scroll', place);
    return () => { window.removeEventListener('resize', place); scroller?.removeEventListener('scroll', place); };
  }, [bar, id]);
  useEffect(() => {
    root.current?.focus();
    // Ô nhập còn chữ (tìm font, tìm ngôn ngữ) giữ Esc cho mình để xoá chữ; mọi chỗ khác Esc đóng popover và không lọt xuống dưới.
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isEditableTarget(e.target) && (e.target as HTMLInputElement).value) return;
      e.preventDefault(); e.stopImmediatePropagation(); close.current(true);
    };
    // Bấm ra ngoài thì đóng; bấm vào chip khác do chính chip đó xử lý.
    const down = (e: PointerEvent) => { const el = e.target as Element; if (!root.current?.contains(el) && !el.closest?.('.fa-fbar')) close.current(false); };
    document.addEventListener('keydown', key, true);
    document.addEventListener('pointerdown', down, true);
    return () => { document.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', down, true); };
  }, [id]);
  return createPortal(
    <div ref={root} className="fa-fb-pop" role="dialog" aria-label={typeLabel(id)} tabIndex={-1} data-testid="chip-popover" data-type={id} style={pos ? { left: pos.left, top: pos.top, visibility: pos.hidden ? 'hidden' : undefined } : undefined}>
      <FilterEditor key={id} api={api} type={id} />
    </div>, document.body);
}
