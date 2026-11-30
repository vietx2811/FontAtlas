// MOCK (bước 1, chờ owner duyệt hướng): hàng chip lọc dưới Top Bar. Chỉ bật với ?chips trên URL; chưa test, chưa thay AdvancedSheet.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useShallow } from 'zustand/react/shallow';
import { create } from 'zustand';
import type { Api, ClassFacetDto } from '../../api';
import { t } from '../../i18n';
import { toMetadataQuery, useUiStore, type LibraryFilters } from '../../store/ui';
import { useScanStore } from '../../store/scan';
import { useSourcesStore } from '../../store/sources';
import { filterChips } from '../main/FilterChips';
import { LICENSE_OPTIONS, VI_OPTIONS } from '../main/filterOptions';
import { classLabel } from '../main/classLabels';
import { Menu, type MenuAnchor, type MenuEntry } from '../ui/Menu';
import { termName, TermTip, termKey } from '../ui/terms';
import { AXIS_GROUPS } from './axisGroups';
import { AxisRow } from './AxisRow';
import { Histogram } from './Histogram';
import { LangPicker } from './LangPicker';
import { WEIGHT_TICKS, WIDTH_TICKS, weightName, widthName } from './classNames';
import { useAxisHistograms } from './useAxisHistograms';
import { roundedValue } from '../detail/tabs/measurements';
import './filterBar.css';

export const CHIPS_MOCK = typeof location !== 'undefined' && new URLSearchParams(location.search).has('chips');

const BASE_TYPES = ['class', 'style', 'vi', 'lang', 'library', 'license'] as const;
const BASE_LABEL: Record<string, () => string> = {
  class: () => t('adv.class'), style: () => t('adv.style'), vi: () => t('adv.vi'), lang: () => t('adv.lang'), library: () => t('adv.library'), license: () => t('adv.license'),
};
const typeLabel = (id: string): string => BASE_LABEL[id]?.() ?? termName(id);
/** Loại filter của một chip đang bật (id của filterChips). */
const typeOfChip = (id: string): string => {
  if (id.startsWith('class:') || id.startsWith('subclass:')) return 'class';
  if (id === 'variable' || id === 'italic') return 'style';
  if (id === 'vi') return 'vi';
  if (id.startsWith('lang:')) return 'lang';
  if (id.startsWith('source:') || id === 'favorites') return 'library';
  if (id.startsWith('license:')) return 'license';
  if (id === 'weightClass') return 'weight_class';
  if (id === 'widthClass') return 'width_class';
  if (id.startsWith('axis:')) return id.slice(5);
  return id;
};

/** Filter đã "thêm" nhưng có thể chưa đặt giá trị. */
export const useFilterBar = create<{ added: string[]; open: string | null; add(id: string): void; remove(id: string): void; clear(): void; setOpen(id: string | null): void; keep(ids: string[]): void }>()(set => ({
  added: [], open: null,
  add: id => set(s => ({ added: s.added.includes(id) ? s.added : [...s.added, id], open: id })),
  remove: id => set(s => ({ added: s.added.filter(x => x !== id), open: s.open === id ? null : s.open })),
  clear: () => set({ added: [], open: null }),
  setOpen: open => set({ open }),
  // Filter đặt từ nơi khác cũng nhận một vị trí cố định: thêm chip mới không làm các chip cũ đổi chỗ.
  keep: ids => set(s => ids.every(i => s.added.includes(i)) ? s : { added: [...s.added, ...ids.filter(i => !s.added.includes(i))] }),
}));

function useChipTypes(): { ids: string[]; labels: Map<string, string[]> } {
  const filters = useUiStore(s => s.filters);
  const view = useUiStore(s => s.view);
  const sources = useSourcesStore(s => s.sources);
  const added = useFilterBar(s => s.added);
  const labels = new Map<string, string[]>();
  for (const c of filterChips(filters, sources, view)) {
    const ty = typeOfChip(c.id);
    // Weight/Width: bỏ tên trục lặp trong giá trị chip.
    labels.set(ty, [...(labels.get(ty) ?? []), c.label.replace(new RegExp(`^(Weight|Width|${typeLabel(ty)}) `), '')]);
  }
  const ids = [...added, ...[...labels.keys()].filter(k => !added.includes(k))];
  const keys = [...labels.keys()].join('|');
  useEffect(() => { if (keys) useFilterBar.getState().keep(keys.split('|')); }, [keys]);
  return { ids, labels };
}

export function AddFilterButton({ compact = false }: { compact?: boolean }): React.JSX.Element {
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const { ids } = useChipTypes();
  const add = useFilterBar(s => s.add);
  const item = (id: string): MenuEntry => ({ id, label: typeLabel(id), checked: ids.includes(id), onSelect: () => add(id) });
  const entries: MenuEntry[] = [
    ...BASE_TYPES.map(item), { type: 'sep' },
    ...AXIS_GROUPS.map(g => ({ id: `g-${g.id}`, label: g.title, items: g.axes.map(item) }) as MenuEntry),
  ];
  return (
    <>
      <button type="button" className={compact ? 'fa-fb-addmini' : 'fa-fb-add'} aria-haspopup="menu" aria-label={t('fbar.add')} onClick={e => setAnchor({ rect: e.currentTarget.getBoundingClientRect() })}>
        <span aria-hidden>＋</span>{compact ? null : <span>{t('fbar.addShort')}</span>}
      </button>
      {anchor && <Menu entries={entries} anchor={anchor} label={t('fbar.add')} onClose={() => setAnchor(null)} />}
    </>
  );
}

export function FilterBar({ api, count }: { api: Api; count: number | null }): React.JSX.Element | null {
  const { ids, labels } = useChipTypes();
  const open = useFilterBar(s => s.open);
  const setOpen = useFilterBar(s => s.setOpen);
  const removeAdded = useFilterBar(s => s.remove);
  const clear = useFilterBar(s => s.clear);
  const setFilters = useUiStore(s => s.setFilters);
  const filters = useUiStore(s => s.filters);
  const view = useUiStore(s => s.view);
  const sources = useSourcesStore(s => s.sources);
  const chipEls = useRef(new Map<string, HTMLElement>());
  if (!ids.length) return null;

  const remove = (id: string) => {
    let next: LibraryFilters = filters;
    for (const c of filterChips(filters, sources, view)) if (typeOfChip(c.id) === id) next = c.remove(next);
    setFilters(next); removeAdded(id);
  };
  const value = (id: string) => { const v = labels.get(id); if (!v) return t('fbar.any'); return v.length > 2 ? `${v.slice(0, 2).join(', ')} +${v.length - 2}` : v.join(', '); };

  return (
    <div className="fa-fbar" role="toolbar" aria-label={t('fbar.bar')} data-testid="filter-bar">
      <div className="fa-fb-scroll">
        {ids.map(id => (
          <span key={id} className="fa-fb-chip" data-set={labels.has(id)} data-open={open === id}>
            <button type="button" className="fa-fb-main" ref={el => { if (el) chipEls.current.set(id, el); }} aria-haspopup="dialog" aria-expanded={open === id}
              onClick={() => setOpen(open === id ? null : id)}
              onKeyDown={e => { if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(id); } }}>
              <span className="fa-fb-name">{typeLabel(id)}</span><span className="fa-fb-value">{value(id)}</span><span className="fa-fb-caret" aria-hidden>▾</span>
            </button>
            <button type="button" className="fa-fb-x" aria-label={t('fbar.remove', { name: typeLabel(id) })} onClick={() => remove(id)}>×</button>
          </span>
        ))}
        <AddFilterButton compact />
      </div>
      <div className="fa-fb-end">
        <span className="fa-fb-count" data-testid="fbar-count">{count === null ? '…' : t('fbar.count', { n: count })}</span>
        <button type="button" className="fa-fb-clear" onClick={() => { setFilters({}); clear(); }}>{t('fgroup.clearAll')}</button>
      </div>
      {open && chipEls.current.get(open) && <ChipPopover api={api} id={open} anchor={chipEls.current.get(open)!} onClose={() => { chipEls.current.get(open)?.focus(); setOpen(null); }} />}
    </div>
  );
}

function ChipPopover({ api, id, anchor, onClose }: { api: Api; id: string; anchor: HTMLElement; onClose(): void }): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => { const r = anchor.getBoundingClientRect(); setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - 292)), top: r.bottom + 6 }); }, [anchor, id]);
  useEffect(() => {
    root.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } };
    const down = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node) && !(e.target as Element).closest?.('.fa-fbar')) useFilterBar.getState().setOpen(null); };
    document.addEventListener('keydown', key, true); document.addEventListener('pointerdown', down, true);
    return () => { document.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', down, true); };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return createPortal(
    <div ref={root} className="fa-fb-pop" role="dialog" aria-label={typeLabel(id)} tabIndex={-1} data-testid="chip-popover" style={pos}>
      <Editor api={api} id={id} />
    </div>, document.body);
}

function Editor({ api, id }: { api: Api; id: string }): React.JSX.Element {
  const filters = useUiStore(s => s.filters);
  const setFilters = useUiStore(s => s.setFilters);
  const sources = useSourcesStore(s => s.sources);
  const version = useScanStore(s => s.version);
  const ui = useUiStore(useShallow(s => ({ view: s.view, query: s.query, viOnly: s.viOnly, filters: s.filters })));
  const query = useMemo(() => toMetadataQuery(ui), [ui.view, ui.query, ui.viOnly, ui.filters]); // eslint-disable-line react-hooks/exhaustive-deps
  const axis = !(BASE_TYPES as readonly string[]).includes(id);
  const { data: hist, extent } = useAxisHistograms(api, query, axis, version);
  const [facets, setFacets] = useState<ClassFacetDto[]>([]);
  useEffect(() => { if (id !== 'class') return; const { classes: _c, subclasses: _s, ...rest } = query; void api.classFacets(rest).then(setFacets, () => {}); }, [api, id, query]);

  const patch = (next: Partial<LibraryFilters>) => {
    const merged = { ...useUiStore.getState().filters, ...next } as Record<string, unknown>;
    for (const k of Object.keys(merged)) if (merged[k] === undefined || (Array.isArray(merged[k]) && !(merged[k] as unknown[]).length)) delete merged[k];
    setFilters(merged as LibraryFilters);
  };
  const toggle = (key: 'classes' | 'license' | 'sourceIds', v: string | number, on: boolean) => {
    const cur = (useUiStore.getState().filters[key] ?? []) as Array<string | number>;
    patch({ [key]: on ? [...cur, v] : cur.filter(x => x !== v) } as Partial<LibraryFilters>);
  };
  const check = (label: string, checked: boolean, onChange: (v: boolean) => void, n?: number, key?: string) => (
    <label key={key ?? label} className="fa-fb-opt"><input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />{label}{n !== undefined && <span className="fa-fb-n">{n}</span>}</label>
  );
  if (id === 'class') return <>{facets.filter(f => f.count > 0 || filters.classes?.includes(f.class)).map(f => check(classLabel(f.class), filters.classes?.includes(f.class) ?? false, v => toggle('classes', f.class, v), f.count, f.class))}</>;
  if (id === 'style') return <>{check(t('filter.variable'), filters.variable === true, v => patch({ variable: v ? true : undefined }))}{check(t('filter.italic'), filters.italic === true, v => patch({ italic: v ? true : undefined }))}</>;
  if (id === 'vi') return <>{VI_OPTIONS.map(([v, k]) => <label key={v} className="fa-fb-opt"><input type="radio" name="fb-vi" checked={filters.vi === v} onChange={() => patch({ vi: v })} />{t(k)}</label>)}</>;
  if (id === 'license') return <>{LICENSE_OPTIONS.map(([v, k]) => check(t(k), filters.license?.includes(v) ?? false, on => toggle('license', v, on), undefined, v))}</>;
  if (id === 'library') return <>{check(t('filter.favorites'), !!filters.favoritesOnly, v => patch({ favoritesOnly: v ? true : undefined }))}{sources.map(s => check(s.name, filters.sourceIds?.includes(s.id) ?? false, on => toggle('sourceIds', s.id, on), undefined, String(s.id)))}</>;
  if (id === 'lang') return <div className="fa-fb-lang"><LangPicker api={api} query={query} refreshKey={version} /></div>;
  const h = hist.get(id);
  if (id === 'weight_class' || id === 'width_class') {
    const isW = id === 'weight_class';
    return <AxisRow axis={id} source={t('adv.osClass')} min={isW ? 100 : 1} max={isW ? 900 : 9} step={isW ? 100 : 1} ticks={isW ? WEIGHT_TICKS : WIDTH_TICKS}
      value={((isW ? filters.weightClass : filters.widthClass) ?? null) as [number, number] | null} format={isW ? weightName : widthName} count={h?.count}
      onChange={r => patch(isW ? { weightClass: r ?? undefined } : { widthClass: r ?? undefined })}>{h && <Histogram hist={h} />}</AxisRow>;
  }
  const sel = filters.rawAxisRanges?.find(r => r.axis === id)?.range ?? null;
  const unit = h?.unit ?? '';
  const ext = extent.get(id);
  return <AxisRow axis={id} source={t('adv.measured')} min={h?.lo ?? 0} max={h?.hi ?? 1} step={unit === 'deg' ? 0.1 : 0.001} digits={unit === 'deg' ? 1 : 3}
    fullMin={ext?.min != null ? roundedValue(ext.min, unit, 'down') : undefined} fullMax={ext?.max != null ? roundedValue(ext.max, unit, 'up') : undefined}
    value={sel as [number, number] | null} count={h?.count}
    onChange={r => { const others = (useUiStore.getState().filters.rawAxisRanges ?? []).filter(a => a.axis !== id); patch({ rawAxisRanges: r ? [...others, { axis: id, range: r }] : others }); }}>{h && <Histogram hist={h} />}</AxisRow>;
}
