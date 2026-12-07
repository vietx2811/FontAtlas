// Hàng chip lọc dưới Top Bar: mỗi filter một chip, bấm để chỉnh đúng filter đó trong popover.
import { useEffect, useRef, useState } from 'react';
import type { Api } from '../../api';
import { t, tn } from '../../i18n';
import { useUiStore } from '../../store/ui';
import { useSourcesStore } from '../../store/sources';
import { useTagsStore } from '../../store/tags';
import { applyWithUndo, clearAllFilters, useFilterBar } from '../../store/filterBar';
import { TermTip } from '../ui/terms';
import { FilterEditor } from './FilterEditor';
import { FilterPopover } from './FilterPopover';
import { filterValues, removeType, typeLabel, typeTerm, valueText } from './filterTypes';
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
      </div>
      <div className="fa-fb-end">
        <span className="fa-fb-count" data-testid="fbar-count">{countText}</span>
        {/* Đọc cho trình đọc màn hình sau khi số đứng yên: kéo thanh trượt không được đọc theo từng nhịp. */}
        <span className="fa-sr-only" role="status" data-testid="fbar-announce">{announced}</span>
        <button type="button" className="fa-fb-clear" onClick={clearAllFilters}>{t('fgroup.clearAll')}</button>
      </div>
      {openShown && (
        <FilterPopover key={open} bar={bar} anchor={`[data-chip="${open}"]`} inside=".fa-fbar" label={typeLabel(open!)} testId="chip-popover" type={open!}
          onClose={refocus => { if (refocus) bar.current?.querySelector<HTMLElement>(`[data-chip="${open}"] .fa-fb-main`)?.focus(); setOpen(null); }}>
          <FilterEditor api={api} type={open!} />
        </FilterPopover>
      )}
    </div>
  );
}

