// Thanh nhóm lọc: Category | Properties | Language | More, cộng các bộ lọc người dùng ghim (kéo để đổi thứ tự).
import { useEffect, useRef, useState } from 'react';
import type { Api } from '../../api';
import { t, tn } from '../../i18n';
import { useUiStore, type LibraryFilters } from '../../store/ui';
import { useSourcesStore } from '../../store/sources';
import { useTagsStore } from '../../store/tags';
import { applyWithUndo, clearAllFilters, useFilterBar } from '../../store/filterBar';
import { modKey, shortcutText } from '../../platform';
import { filterChips, type Chip } from '../main/FilterChips';
import { Tooltip } from '../ui/Tooltip';
import { GroupPanel, Section } from './GroupPanels';
import { FilterPopover } from './FilterPopover';
import { GROUPS, groupOfChip, typeLabel, typeOfChip, type GroupId } from './filterTypes';
import './filterGroups.css';
import './filterBar.css';

const WIDTH: Record<GroupId, number> = { category: 336, properties: 620, language: 460, more: 640 };
const LABEL: Record<GroupId, 'fgrp.category' | 'fgrp.properties' | 'fgrp.language' | 'fgrp.more'> = { category: 'fgrp.category', properties: 'fgrp.properties', language: 'fgrp.language', more: 'fgrp.more' };
/** Mục ghim → loại chip nó phủ (để đếm trên nút ghim). */
const PIN_TYPES: Record<string, string[]> = { tech: ['color', 'style'], slant_deg: ['slant_deg', 'style'], contrast: ['contrast', 'traits'] };

export const ANNOUNCE_MS = 500;

export function FilterGroups({ api, count }: { api: Api; count: number | null }): React.JSX.Element {
  const filters = useUiStore(s => s.filters);
  const view = useUiStore(s => s.view);
  const sources = useSourcesStore(s => s.sources);
  const group = useFilterBar(s => s.group);
  const setGroup = useFilterBar(s => s.setGroup);
  const pins = useFilterBar(s => s.pins);
  const tags = useTagsStore(s => s.tags);
  const bar = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; moved: boolean; x: number } | null>(null);
  const chips = filterChips(filters, sources, view, tags);
  const countText = count === null ? '…' : tn('fbar.count', { n: count });
  const [announced, setAnnounced] = useState('');
  useEffect(() => { const timer = setTimeout(() => setAnnounced(count === null || !chips.length ? '' : countText), ANNOUNCE_MS); return () => clearTimeout(timer); }, [count, countText, chips.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (modKey(e) && e.altKey && !e.shiftKey && (e.code === 'KeyF' || e.key.toLowerCase() === 'f' || e.key === 'ƒ')) { e.preventDefault(); setGroup(useFilterBar.getState().group ? null : 'category'); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); setGroup(null); };
  }, [setGroup]);

  // Gỡ bộ lọc từ trong popover: dựng lại bảng của nhóm khi `dropped` còn bật, để thanh trượt đang chờ ghi (kéo, phím gộp) bị bỏ chứ không ghi lại giá trị vừa gỡ.
  const [epoch, setEpoch] = useState(0);
  const drop = (next: LibraryFilters, text: string) => {
    useFilterBar.setState({ dropped: '*' });
    applyWithUndo(next, text);
    setEpoch(n => n + 1);
    setTimeout(() => useFilterBar.setState({ dropped: null }), 0);
  };
  const reset = (g: GroupId) => drop(chips.filter(c => groupOfChip(c.id) === g).reduce((acc, c) => c.remove(acc), filters), t('fgrp.toastReset', { label: t(LABEL[g]) }));
  const remove = (c: Chip) => drop(c.remove(filters), t('fhist.toast', { label: c.label }));

  const refocus = (id: string) => bar.current?.querySelector<HTMLElement>(`[data-group="${id}"]`)?.focus();
  const close = (focus: boolean) => { const g = useFilterBar.getState().group; if (focus && g) refocus(g); setGroup(null); };

  // Kéo bằng con trỏ (HTML5 DnD không chạy ổn trong webview của Tauri).
  const down = (id: string) => (e: React.PointerEvent) => { if (e.button === 0) drag.current = { id, moved: false, x: e.clientX }; };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || (!d.moved && Math.abs(e.clientX - d.x) < 6)) return;
    d.moved = true;
    const others = [...(bar.current?.querySelectorAll<HTMLElement>('[data-pin]') ?? [])].filter(el => el.dataset.pin !== d.id);
    const to = others.filter(el => { const r = el.getBoundingClientRect(); return e.clientX > r.left + r.width / 2; }).length;
    if (useFilterBar.getState().pins.indexOf(d.id) !== to) useFilterBar.getState().movePin(d.id, to);
  };
  const up = () => { const d = drag.current; if (d && !d.moved) drag.current = null; };
  useEffect(() => { const end = () => setTimeout(() => { drag.current = null; }, 0); document.addEventListener('pointerup', end); return () => document.removeEventListener('pointerup', end); }, []);

  const button = (id: string, label: string, n: number, extra?: React.ButtonHTMLAttributes<HTMLButtonElement> & { 'data-pin'?: string }) => (
    <button type="button" className="fa-fg-btn" data-group={id} data-set={n > 0} aria-haspopup="dialog" aria-expanded={group === id} {...extra}
      onClick={() => { if (drag.current?.moved) return; setGroup(group === id ? null : id); }}>
      <span>{label}</span>
      {n > 0 && <span className="fa-fg-n">· {n}</span>}
      <span className="fa-fg-caret" aria-hidden>▾</span>
    </button>
  );

  const open = group && (group.startsWith('pin:') ? pins.includes(group.slice(4)) : true) ? group : null;
  return (
    <div ref={bar} className="fa-fgroups" role="group" aria-label={t('fgrp.bar')} data-testid="filter-groups">
      {GROUPS.map(g => <span key={g}>{button(g, t(LABEL[g]), chips.filter(c => groupOfChip(c.id) === g).length, { title: g === 'category' ? shortcutText('⌥⌘F') : undefined })}</span>)}
      {pins.length > 0 && <span className="fa-fg-sep" aria-hidden />}
      {pins.map((p, i) => (
        <Tooltip key={p} label={t('fgrp.pinHint')} disabled={group === `pin:${p}`}>
          {button(`pin:${p}`, typeLabel(p), chips.filter(c => (PIN_TYPES[p] ?? [p]).includes(typeOfChip(c.id))).length, {
            'data-pin': p, onPointerDown: down(p), onPointerMove: move, onPointerUp: up,
            onKeyDown: e => { if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); useFilterBar.getState().movePin(p, i + (e.key === 'ArrowLeft' ? -1 : 1)); } },
          })}
        </Tooltip>
      ))}
      {chips.length > 0 && <button type="button" className="fa-fb-clear fa-fg-clear" data-testid="filter-clear-all" title={shortcutText('⌘⌫')} onClick={clearAllFilters}><span aria-hidden>✕ </span>{t('fgroup.clearAll')}</button>}
      {/* Số kết quả đã hiện cạnh tiêu đề; ở đây chỉ đọc cho trình đọc màn hình sau khi số đứng yên. */}
      <span className="fa-sr-only" role="status" data-testid="fbar-announce">{announced}</span>
      {open && (
        <FilterPopover key={open} bar={bar} anchor={`[data-group="${open}"]`} inside=".fa-fgroups" testId="group-popover" type={open}
          label={open.startsWith('pin:') ? typeLabel(open.slice(4)) : t(LABEL[open as GroupId])} width={open.startsWith('pin:') ? 300 : WIDTH[open as GroupId]} onClose={close}>
          {open.startsWith('pin:')
            ? <Section api={api} id={open.slice(4)} />
            : <>
              <div className="fa-fg-head">
                <h3>{t(LABEL[open as GroupId])}</h3>
                <button type="button" className="fa-fb-clear" data-testid="group-reset" disabled={!chips.some(c => groupOfChip(c.id) === open)} onClick={() => reset(open as GroupId)}>{t('fgrp.reset')}</button>
              </div>
              {chips.some(c => groupOfChip(c.id) === open) && (
                <ul className="fa-fg-active" aria-label={t('fgrp.active')} data-testid="group-active">
                  {chips.filter(c => groupOfChip(c.id) === open).map(c => <li key={c.id}><span>{c.label}</span><button type="button" data-chip-remove={c.id} aria-label={t('fbar.remove', { name: c.label })} onClick={() => remove(c)}>×</button></li>)}
                </ul>
              )}
              <GroupPanel key={epoch} api={api} group={open as GroupId} />
            </>}
        </FilterPopover>
      )}
    </div>
  );
}
