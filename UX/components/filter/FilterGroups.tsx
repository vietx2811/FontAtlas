// Thanh nhóm lọc: Category | Properties | Language | More, cộng các bộ lọc người dùng ghim (kéo để đổi thứ tự).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Api } from '../../api';
import { t, tn } from '../../i18n';
import { useUiStore, type LibraryFilters } from '../../store/ui';
import { useSourcesStore } from '../../store/sources';
import { useTagsStore } from '../../store/tags';
import { applyWithUndo, clearAllFilters, useFilterBar } from '../../store/filterBar';
import { modKey, shortcutText } from '../../platform';
import { filterChips, type Chip } from '../main/FilterChips';
import { Tooltip } from '../ui/Tooltip';
import { Icon, type IconName } from '../sidebar/icons';
import { SaveAsSmartSet } from '../smartsets/SaveAsSmartSet';
import { GroupPanel, Section } from './GroupPanels';
import { PersonaBarChips } from './PersonaBarChips';
import { FilterPopover } from './FilterPopover';
import { NoteMark } from '../ui/noteMark';
import { GROUPS as ALL_GROUPS, catalogHidden, groupOfChip, typeLabel, typeOfChip, type GroupId } from './filterTypes';
import { FULL_FIT, fitFilters } from './fitFilters';
import './filterGroups.css';
import './filterBar.css';

const WIDTH: Record<GroupId, number> = { category: 336, properties: 520, anatomy: 560, language: 460, google: 860, more: 1060 };
const LABEL: Record<GroupId, 'fgrp.category' | 'fgrp.properties' | 'fgrp.anatomy' | 'fgrp.language' | 'gft.button' | 'fgrp.more'> = { category: 'fgrp.category', properties: 'fgrp.properties', anatomy: 'fgrp.anatomy', language: 'fgrp.language', google: 'gft.button', more: 'fgrp.more' };
const ICON: Record<GroupId, IconName> = { category: 'all', properties: 'sliders', anatomy: 'anchor', language: 'lang', google: 'tag', more: 'more' };
/** Mục ghim → loại chip nó phủ (để đếm trên nút ghim). */
const PIN_TYPES: Record<string, string[]> = { tech: ['color', 'style'], slant_deg: ['slant_deg', 'style'], contrast: ['contrast', 'traits'] };

export const ANNOUNCE_MS = 500;
/** Số đo cố định của thanh (khớp filterGroups.css và toolbarGlass.css: CAPSULE_PAD = viền + đệm hai bên của viên): nút × và "» n", khe giữa mục, vạch trước bộ lọc ghim. */
const LABEL_GAP = 5; const CAPSULE_PAD = 6; const CLEAR_ICON_W = 26; const MORE_W = 44; const GAP = 6; const SEP_W = 5;

export function FilterGroups({ api, count }: { api: Api; count: number | null }): React.JSX.Element {
  const filters = useUiStore(s => s.filters);
  const view = useUiStore(s => s.view);
  const sources = useSourcesStore(s => s.sources);
  const group = useFilterBar(s => s.group);
  const setGroup = useFilterBar(s => s.setGroup);
  const allPins = useFilterBar(s => s.pins);
  // Giải phẫu cần số đo hình chữ: không có ở danh mục Google Fonts chưa tải; tag Google ở trang đó chưa có số đếm.
  const GROUPS = ALL_GROUPS.filter(g => !(view === 'gf' && (g === 'anatomy' || g === 'google')));
  const pins = view === 'gf' ? allPins.filter(p => !catalogHidden(p)) : allPins;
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

  // Cùng hàng với tiêu đề và ô tìm: đo sau mỗi lần dựng (nhãn, số đếm đổi bề rộng) và khi khung đổi cỡ.
  const [fit, setFit] = useState(FULL_FIT);
  const [menu, setMenu] = useState(false);
  // `.fa-tools` = ô tìm + thanh lọc canh phải; đo theo khung đó, vì bề rộng của chính thanh co theo nội dung (đo nó thì đã thu là kẹt).
  const host = () => { const p = bar.current?.parentElement; return p?.classList.contains('fa-tools') ? p : null; };
  useLayoutEffect(() => { const h = host(); if (h) { if (fit.iconOnly) h.dataset.compact = 'true'; else delete h.dataset.compact; if (fit.iconOnly || fit.clearIcon || fit.hiddenPins > 0 || fit.merged || fit.shrunk) h.dataset.squeeze = 'true'; else delete h.dataset.squeeze; } }, [fit.iconOnly, fit.clearIcon, fit.hiddenPins, fit.merged, fit.shrunk]);
  const measure = () => {
    const el = bar.current;
    if (!el) return;
    const width = (s: string) => el.querySelector<HTMLElement>(s)?.offsetWidth ?? 0;
    const frame = host();
    const search = frame?.querySelector<HTMLElement>('.fa-search') ?? null;
    const compactNow = !!frame?.dataset.compact;
    const squeezeNow = !!frame?.dataset.squeeze;
    // Nhãn "Tìm" chỉ có chỗ khi ô tìm đang thu; ở dạng icon nó ẩn nhưng vẫn đo được.
    const label = search && search.dataset.has === 'false' && search.dataset.open !== 'true' ? search.querySelector<HTMLElement>('.fa-search-label')?.offsetWidth ?? 0 : 0;
    const bonus = label ? label + GAP : 0;
    const available = frame && frame.clientWidth > 0 ? frame.clientWidth - CAPSULE_PAD - (search ? search.offsetWidth + (squeezeNow ? bonus : 0) + GAP : 0) : el.clientWidth;
    const labelW = (g: GroupId) => { const w = width(`[data-group="${g}"] .fa-fg-label`); return w ? w + LABEL_GAP : 0; };
    // Luôn quy về bề rộng đầy đủ (dù nút đang thu) để kết quả không dao động.
    const caretW = (g: GroupId) => { const w = width(`[data-group="${g}"] .fa-fg-caret`); return w ? w + LABEL_GAP : 0; };
    const shrunkNow = !!el.querySelector('[data-group="google"][data-shrunk]');
    const full = GROUPS.map(g => width(`[data-group="${g}"]`) + (compactNow ? labelW(g) : g === 'google' && shrunkNow ? labelW(g) + caretW(g) : 0));
    const at = GROUPS.indexOf('google');
    const shrunk = at < 0 ? undefined : full.map((w, i) => (i === at ? w - labelW('google') - caretW('google') : w));
    const clear = el.querySelector<HTMLElement>('.fa-fg-clear');
    // Chip tính cách không thu được: trừ hẳn khỏi chỗ còn lại, nếu không mọi mức thu gọn đều tính thiếu.
    const persona = width('.fa-fg-persona');
    const next = fitFilters({
      available: persona ? available - persona - GAP : available,
      groups: full,
      shrunk,
      compact: frame ? GROUPS.map((g, i) => full[i]! - labelW(g)) : undefined,
      compactBonus: bonus,
      pins: pins.map(p => width(`[data-group="pin:${p}"]`)),
      clear: clear ? clear.offsetWidth + (clear.dataset.icon === 'true' ? width('.fa-fg-cleartext') : 0) : 0,
      clearIcon: CLEAR_ICON_W, more: MORE_W, gap: GAP, sep: SEP_W,
    });
    setFit(f => (f.clearIcon === next.clearIcon && f.iconOnly === next.iconOnly && f.hiddenPins === next.hiddenPins && f.merged === next.merged && f.shrunk === next.shrunk ? f : next));
  };
  const latest = useRef(measure); latest.current = measure;
  useLayoutEffect(() => { latest.current(); });
  useEffect(() => {
    const ro = new ResizeObserver(() => latest.current());
    const frame = host();
    for (const el of [bar.current, frame, frame?.querySelector('.fa-search')]) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const shownPins = pins.length - fit.hiddenPins;
  const overflow = fit.merged ? [...GROUPS, ...pins.map(p => `pin:${p}`)] : pins.slice(shownPins).map(p => `pin:${p}`);
  const isOut = (id: string) => overflow.includes(id);
  useEffect(() => { if (!overflow.length) setMenu(false); }, [overflow.length]);

  const refocus = (id: string) => bar.current?.querySelector<HTMLElement>(`[data-group="${isOut(id) ? 'overflow' : id}"]`)?.focus();
  const close = (focus: boolean) => { const g = useFilterBar.getState().group; if (focus && g) refocus(g); setGroup(null); };

  // Kéo bằng con trỏ (HTML5 DnD không chạy ổn trong webview của Tauri).
  const down = (id: string) => (e: React.PointerEvent) => { if (e.button === 0) drag.current = { id, moved: false, x: e.clientX }; };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || (!d.moved && Math.abs(e.clientX - d.x) < 6)) return;
    d.moved = true;
    const others = [...(bar.current?.querySelectorAll<HTMLElement>('[data-pin]') ?? [])].filter(el => el.dataset.pin !== d.id && !el.closest('[data-out]'));
    const to = others.filter(el => { const r = el.getBoundingClientRect(); return e.clientX > r.left + r.width / 2; }).length;
    if (useFilterBar.getState().pins.indexOf(d.id) !== to) useFilterBar.getState().movePin(d.id, to);
  };
  const up = () => { const d = drag.current; if (d && !d.moved) drag.current = null; };
  useEffect(() => { const end = () => setTimeout(() => { drag.current = null; }, 0); document.addEventListener('pointerup', end); return () => document.removeEventListener('pointerup', end); }, []);

  const button = (id: string, label: string, n: number, extra?: React.ButtonHTMLAttributes<HTMLButtonElement> & { 'data-pin'?: string; 'data-shrunk'?: string }) => (
    <button type="button" className="fa-fg-btn" data-group={id} data-set={n > 0} aria-haspopup="dialog" aria-expanded={group === id} {...extra}
      onClick={() => { if (drag.current?.moved) return; setMenu(false); setGroup(group === id ? null : id); }}>
      {id in ICON && <Icon name={ICON[id as GroupId]} size={14} />}
      <span className="fa-fg-label">{label}</span>
      {n > 0 && <span className="fa-fg-n">{n}</span>}
      <span className="fa-fg-caret" aria-hidden>▾</span>
    </button>
  );

  const groupCount = (g: string) => (g.startsWith('pin:')
    ? chips.filter(c => (PIN_TYPES[g.slice(4)] ?? [g.slice(4)]).includes(typeOfChip(c.id))).length
    : chips.filter(c => groupOfChip(c.id) === g).length);
  const nameOf = (id: string) => (id.startsWith('pin:') ? typeLabel(id.slice(4)) : t(LABEL[id as GroupId]));
  const overflowCount = fit.merged ? chips.length : overflow.reduce((a, id) => a + groupCount(id), 0);
  const open = group && (group.startsWith('pin:') ? pins.includes(group.slice(4)) : true) ? group : null;
  return (
    <div ref={bar} className="fa-fgroups" role="group" aria-label={t('fgrp.bar')} data-testid="filter-groups" data-merged={fit.merged || undefined}>
      {GROUPS.map(g => {
        const bare = fit.iconOnly || (g === 'google' && !!fit.shrunk); // chỉ còn icon: tên ở aria-label và title
        return <span key={g} data-out={isOut(g) || undefined}>{button(g, t(LABEL[g]), groupCount(g), {
          title: [bare ? t(g === 'google' ? 'gft.button.tip' : LABEL[g]) : '', g === 'category' ? shortcutText('⌥⌘F') : ''].filter(Boolean).join(' · ') || undefined,
          'aria-label': bare ? [t(LABEL[g]), groupCount(g) || ''].join(' ').trim() : undefined,
          'data-shrunk': g === 'google' && fit.shrunk ? 'true' : undefined,
        })}</span>;
      })}
      {!fit.merged && shownPins > 0 && <span className="fa-fg-sep" aria-hidden />}
      {pins.map((p, i) => (
        <span key={p} data-out={isOut(`pin:${p}`) || undefined}>
          <Tooltip label={t('fgrp.pinHint')} disabled={group === `pin:${p}`}>
            {button(`pin:${p}`, typeLabel(p), groupCount(`pin:${p}`), {
              'data-pin': p, onPointerDown: down(p), onPointerMove: move, onPointerUp: up,
              onKeyDown: e => { if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); useFilterBar.getState().movePin(p, i + (e.key === 'ArrowLeft' ? -1 : 1)); } },
            })}
          </Tooltip>
        </span>
      ))}
      {overflow.length > 0 && (
        <button type="button" className="fa-fg-btn" data-group="overflow" data-set={overflowCount > 0} aria-haspopup="menu" aria-expanded={menu}
          aria-label={fit.merged ? undefined : t('fgrp.morePins', { n: overflow.length })} onClick={() => { setGroup(null); setMenu(m => !m); }}>
          <span>{fit.merged ? t('fgrp.all') : `» ${overflow.length}`}</span>
          {overflowCount > 0 && <span className="fa-fg-n">{overflowCount}</span>}
          {fit.merged && <span className="fa-fg-caret" aria-hidden>▾</span>}
        </button>
      )}
      <PersonaBarChips />
      {chips.length > 0 && <button type="button" className="fa-fb-clear fa-fg-clear" data-testid="filter-clear-all" data-icon={fit.clearIcon} aria-label={t('fgroup.clearAll')} title={`${t('fgroup.clearAll')} · ${shortcutText('⌘⌫')}`} onClick={clearAllFilters}><span aria-hidden>✕</span><span className="fa-fg-cleartext">{t('fgroup.clearAll')}</span></button>}
      {menu && (
        <FilterPopover key="overflow" bar={bar} anchor='[data-group="overflow"]' inside=".fa-fgroups" testId="overflow-menu" type="overflow" label={t('fgrp.all')} width={220}
          onClose={focus => { if (focus) bar.current?.querySelector<HTMLElement>('[data-group="overflow"]')?.focus(); setMenu(false); }}>
          <ul className="fa-fg-overflow">
            {overflow.map(id => (
              <li key={id}><button type="button" data-testid={`overflow-${id}`} data-set={groupCount(id) > 0} onClick={() => { setMenu(false); setGroup(id); }}>
                <span>{nameOf(id)}</span>{groupCount(id) > 0 && <span className="fa-fg-n">{groupCount(id)}</span>}
              </button></li>
            ))}
          </ul>
        </FilterPopover>
      )}
      {/* Số kết quả đã hiện cạnh tiêu đề; ở đây chỉ đọc cho trình đọc màn hình sau khi số đứng yên. */}
      <span className="fa-sr-only" role="status" data-testid="fbar-announce">{announced}</span>
      {open && (
        <FilterPopover key={open} bar={bar} anchor={`[data-group="${isOut(open) ? 'overflow' : open}"]`} inside=".fa-fgroups" testId="group-popover" type={open}
          label={open.startsWith('pin:') ? typeLabel(open.slice(4)) : t(LABEL[open as GroupId])} width={open.startsWith('pin:') ? 300 : WIDTH[open as GroupId]} onClose={close}
          footer={open.startsWith('pin:') ? undefined : chips.length ? (
            <div className="fa-fg-footer">
              {chips.some(c => groupOfChip(c.id) === open) ? <ul className="fa-fg-active" aria-label={t('fgrp.active')} data-testid="group-active">
                {chips.filter(c => groupOfChip(c.id) === open).map(c => <li key={c.id}><span>{c.label}</span><button type="button" data-chip-remove={c.id} aria-label={t('fbar.remove', { name: c.label })} onClick={() => remove(c)}>×</button></li>)}
              </ul> : <span />}
              <SaveAsSmartSet />
            </div>) : null}>
          {open.startsWith('pin:')
            ? <Section api={api} id={open.slice(4)} />
            : <>
              <div className="fa-fg-head">
                <h3>{t(open === 'google' ? 'gft.title' : LABEL[open as GroupId])}{open === 'google' && <NoteMark kind="info" inline text={t('gft.title.tip')} />}</h3>
                <button type="button" className="fa-fb-clear" data-testid="group-reset" disabled={!chips.some(c => groupOfChip(c.id) === open)} onClick={() => reset(open as GroupId)}>{t('fgrp.reset')}</button>
              </div>
              <GroupPanel key={epoch} api={api} group={open as GroupId} />
            </>}
        </FilterPopover>
      )}
    </div>
  );
}
