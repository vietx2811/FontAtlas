import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { createPortal } from 'react-dom';
import type { Api } from '../../api';
import { t, type I18nKey } from '../../i18n';
import { SORT_FIELDS, effectiveSort, isDefaultPrefs, isPersonalitySort, type SortField } from '../../store/sortPrefs';
import { usePersonalityDims } from '../../store/personality';
import { dimName } from '../../features/personality/personality';
import { activeSort, useUiStore } from '../../store/ui';
import { CARD_FIELD_ORDER, DEFAULT_CARD_DENSITY, DEFAULT_CARD_FIELDS, useCardFields, type CardField } from '../../store/cardFields';
import { Icon } from '../sidebar/icons';
import { shortcutBlocked } from './SelectionPill';
import { Tooltip } from '../ui/Tooltip';
import { NoteMark } from '../ui/noteMark';
import './viewOptions.css';
import { isMac, modKey, shortcutText } from '../../platform';

const label = (k: CardField) => t(`view.field.${k}` as I18nKey);
const gloss = (k: CardField) => t(`view.field.${k}.gloss` as I18nKey);

/** Nút "Hiển thị" trên Top Bar + popover chọn thông tin hiện trên thẻ. ⌘J bật/tắt; Esc đóng và trả focus về nút. */
/** Nguồn trực tuyến: cách sắp xếp riêng (lưới luôn theo họ nên không có mục gộp). */
export type SourceSort = { by: string; desc: boolean; options: Array<{ id: string; label: string; asc: string; desc: string }>; set(by: string, desc: boolean): void; reset(): void; changed: boolean };

export function ViewOptions({ source, api }: { source?: SourceSort; api?: Api } = {}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  // Chiều tính cách chỉ tải khi mở popover (không thêm lệnh lúc khởi động).
  useEffect(() => { if (open && api) void usePersonalityDims.getState().load(api); }, [open, api]);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ right: number; top: number } | null>(null);
  const shownDims = usePersonalityDims(s => s.dims).map(d => d.dim) as string[];
  const fields = useCardFields(s => s.fields);
  const toggle = useCardFields(s => s.toggle);
  const reset = useCardFields(s => s.reset);
  const density = useCardFields(s => s.density);
  const setDensity = useCardFields(s => s.setDensity);
  const sortPrefs = useUiStore(useShallow(activeSort));
  const view = useUiStore(s => s.view);
  const hasQuery = useUiStore(s => s.query.trim().length > 0);
  const setSortBy = useUiStore(s => s.setSortBy);
  const setSortDesc = useUiStore(s => s.setSortDesc);
  const resetSort = useUiStore(s => s.resetSort);
  const setGroup = useUiStore(s => s.setGroupByFamily);
  const grouped = !!sortPrefs.group;
  const locked = view === 'recent' || view === 'active';
  const eff = effectiveSort(sortPrefs, hasQuery);
  const by: SortField = eff.by;
  const desc = eff.desc;
  const sortChanged = !isDefaultPrefs(sortPrefs);
  const changed = (source ? source.changed : sortChanged) || density !== DEFAULT_CARD_DENSITY || fields.length !== DEFAULT_CARD_FIELDS.length || DEFAULT_CARD_FIELDS.some(k => !fields.includes(k));
  // Trả focus ĐỒNG BỘ (nút luôn còn trong DOM); rAF chỉ là dự phòng khi focus bị cướp lại ngay sau khi popover gỡ.
  const close = useCallback((refocus: boolean) => { setOpen(false); if (refocus) { btn.current?.focus(); requestAnimationFrame(() => { if (document.activeElement !== btn.current) btn.current?.focus(); }); } }, []);

  // ⌘J: bật/tắt. Mở rồi thì luôn đóng qua close(true) (trả focus về nút). Đóng → mở chỉ khi không gõ chữ / IME / hộp thoại, Compare... (shortcutBlocked).
  const openRef = useRef(open); openRef.current = open;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!modKey(e) || e.altKey || e.shiftKey || (isMac() ? e.ctrlKey : e.metaKey) || e.defaultPrevented || e.isComposing || e.repeat || !(e.code === 'KeyJ' || e.key.toLowerCase() === 'j')) return;
      if (openRef.current) { e.preventDefault(); close(true); return; }
      if (shortcutBlocked(e)) return;
      e.preventDefault(); setOpen(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => { const r = btn.current?.getBoundingClientRect(); if (r) setPos({ right: Math.max(8, Math.round(window.innerWidth - r.right)), top: Math.round(r.bottom + 6) }); };
    place(); window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    pop.current?.querySelector<HTMLElement>('h2')?.focus();
    // Bấm ra ngoài thì đóng; tooltip (portal) không phải "ngoài".
    const onDown = (e: PointerEvent) => { const el = e.target as Element; if (!pop.current?.contains(el) && !btn.current?.contains(el) && !el.closest?.('[role=tooltip]')) close(false); };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [open, close]);
  // Esc xử lý tại chỗ (không nuốt Esc của sheet/hộp thoại khác); Tab quay vòng trong popover.
  const onPopKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
    if (e.key !== 'Tab' || !pop.current) return;
    const items = [...pop.current.querySelectorAll<HTMLElement>('input:not(:disabled), button:not(:disabled), select:not(:disabled), [tabindex="0"]')];
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1], cur = document.activeElement;
    if (e.shiftKey && (cur === first || cur === pop.current.querySelector('h2'))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
  };
  // Focus rời hẳn khỏi popover (không phải về nút, không phải null do bấm vào chỗ không focus được) thì đóng.
  const onPopBlur = (e: React.FocusEvent) => {
    const to = e.relatedTarget as Node | null;
    if (to && !pop.current?.contains(to) && !btn.current?.contains(to)) close(false);
  };

  return (
    <>
      <Tooltip label={t('view.tip')} shortcut="⌘J">
        <button ref={btn} type="button" className="fa-iconbtn" data-testid="view-open" onKeyDown={e => { if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); } }} aria-label={t('view.open')} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(o => !o)}>
          <Icon name="eye" size={16} />
        </button>
      </Tooltip>
      {open && createPortal(
        <div ref={pop} className="fa-viewpop" role="dialog" aria-label={t('view.title')} data-testid="view-pop" tabIndex={-1} onKeyDown={onPopKey} onBlur={onPopBlur} style={pos ? { right: pos.right, top: pos.top } : undefined}>
          <header><h2 tabIndex={-1}>{t('view.title')}</h2><button type="button" data-testid="view-reset" aria-disabled={!changed} onClick={() => { if (changed) { reset(); if (source) source.reset(); else resetSort(); } }}>{t('view.reset')}</button></header>
          {source ? (
            <fieldset data-testid="view-sort">
              <legend>{t('view.sort')}</legend>
              <select data-testid="view-sort-by" aria-label={t('view.sort')} value={source.by} onChange={e => source.set(e.target.value, e.target.value === 'dateAdded')}>
                {source.options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
              <div className="fa-viewpop-dir" role="radiogroup" aria-label={t('view.sort.dir')}>
                {([false, true] as const).map(d => (
                  <button key={String(d)} type="button" role="radio" aria-checked={source.desc === d} data-testid={d ? 'view-sort-desc' : 'view-sort-asc'} onClick={() => source.set(source.by, d)}>{source.options.find(o => o.id === source.by)?.[d ? 'desc' : 'asc']}</button>
                ))}
              </div>
            </fieldset>
          ) : <>
          <fieldset data-testid="view-sort" aria-describedby={locked ? 'view-sort-lock' : undefined} aria-disabled={locked || undefined}>
            <legend>{t('view.sort')}</legend>
            {locked ? <p id="view-sort-lock" className="fa-viewpop-lock" data-testid="view-sort-locked">{t(view === 'recent' ? 'view.sort.locked.recent' : 'view.sort.locked.active')}</p> : <>
              <select data-testid="view-sort-by" aria-label={t('view.sort')} value={by} onChange={e => setSortBy(e.target.value as SortField)}>
                {SORT_FIELDS.filter(f => (f !== 'match' || hasQuery) && (!isPersonalitySort(f) || shownDims.includes(f) || f === by)).map(f => <option key={f} value={f}>{isPersonalitySort(f) ? t('view.sort.personality', { name: dimName(f) }) : t(`view.sort.${f}` as I18nKey)}</option>)}
              </select>
              {by !== 'match' && <div className="fa-viewpop-dir" role="radiogroup" aria-label={t('view.sort.dir')}>
                {([false, true] as const).map(d => (
                  <button key={String(d)} type="button" role="radio" aria-checked={desc === d} data-testid={d ? 'view-sort-desc' : 'view-sort-asc'} onClick={() => setSortDesc(d)}>{isPersonalitySort(by) ? t(`view.sort.personality.${d ? 'desc' : 'asc'}`) : t(`view.sort.${by}.${d ? 'desc' : 'asc'}` as I18nKey)}</button>
                ))}
              </div>}
              <p className="fa-viewpop-src" data-testid="view-sort-src">{isPersonalitySort(by) ? t('view.sort.src.personality') : t(`view.sort.src.${by}` as I18nKey)}{(by === 'released' || by === 'file_created') && <> <NoteMark inline kind={by === 'file_created' ? 'warn' : 'info'} text={t(`view.sort.note.${by}` as I18nKey)} testId="view-sort-note" /></>}</p>
            </>}
          </fieldset>
          <fieldset data-testid="view-group">
            <legend>{t('view.group')}</legend>
            <label data-field="group-family">
              <input type="checkbox" data-testid="view-group-family" checked={grouped} onChange={() => setGroup(!grouped)} />
              <Tooltip label={t('view.group.family.gloss')}><span>{t('view.group.family')}</span></Tooltip>
              <kbd className="fa-viewpop-key">{shortcutText('⌥G')}</kbd>
            </label>
          </fieldset>
          </>}
          <fieldset data-testid="view-density">
            <legend>{t('view.density')}</legend>
            <div className="fa-viewpop-dir" role="radiogroup" aria-label={t('view.density')}>
              {(['compact', 'comfortable'] as const).map(d => (
                <button key={d} type="button" role="radio" aria-checked={density === d} data-testid={`view-density-${d}`} onClick={() => setDensity(d)}>{t(`view.density.${d}`)}</button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>{t('view.info')}</legend>
            {CARD_FIELD_ORDER.map(k => (
              <label key={k} data-field={k}>
                <input type="checkbox" checked={fields.includes(k)} onChange={() => toggle(k)} />
                <Tooltip label={gloss(k)}><span>{label(k)}</span></Tooltip>
              </label>
            ))}
          </fieldset>
        </div>, document.body)}
    </>
  );
}
