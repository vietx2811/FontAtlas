// Nội dung popover của một chip: chỉ chỉnh đúng loại filter đó.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Api, ClassFacetDto } from '../../api';
import { t } from '../../i18n';
import { toMetadataQuery, useUiStore, type LibraryFilters } from '../../store/ui';
import { useScanStore } from '../../store/scan';
import { useSourcesStore } from '../../store/sources';
import { useTagsStore } from '../../store/tags';
import { TermTip, classTermKey, subclassTermKey } from '../ui/terms';
import { CLASS_ORDER, classLabel, subclassLabel } from '../main/classLabels';
import { LICENSE_OPTIONS, VI_OPTIONS, forcedFacets } from '../main/filterOptions';
import { Tooltip } from '../ui/Tooltip';
import { roundedValue } from '../detail/tabs/measurements';
import { AxisRow } from './AxisRow';
import { AnatomyEditor } from './AnatomyEditor';
import { Histogram } from './Histogram';
import { LangPicker } from './LangPicker';
import { WEIGHT_TICKS, WIDTH_TICKS, weightName, widthName } from './classNames';
import { HISTOGRAM_DEBOUNCE_MS, useAxisHistograms } from './useAxisHistograms';
import { isAxisType } from './filterTypes';
import { useFilterBar } from '../../store/filterBar';

function patch(next: Partial<LibraryFilters>): void {
  const merged = { ...useUiStore.getState().filters, ...next } as Record<string, unknown>;
  // "Gồm cả font lai" chỉ có nghĩa khi có class/subclass được chọn: bỏ chọn hết thì cờ cũng đi.
  if (!(merged.classes as unknown[] | undefined)?.length && !(merged.subclasses as unknown[] | undefined)?.length) delete merged.includeSecondary;
  // "Font Variable cũng khớp" chỉ có nghĩa khi có khoảng weight/width; không còn khoảng thì cờ cũng đi (không chip nào hiện để gỡ).
  if (!merged.weightClass && !merged.widthClass) delete merged.varAxisMatch;
  for (const k of Object.keys(merged)) if (merged[k] === undefined || (Array.isArray(merged[k]) && (merged[k] as unknown[]).length === 0)) delete merged[k];
  useUiStore.getState().setFilters(merged as LibraryFilters);
}
function toggle(key: 'license' | 'classes' | 'sourceIds' | 'tagIds', v: string | number, on: boolean): void {
  const cur = (useUiStore.getState().filters[key] ?? []) as Array<string | number>;
  patch({ [key]: on ? [...cur, v] : cur.filter(x => x !== v) } as Partial<LibraryFilters>);
}

function useQuery() {
  const ui = useUiStore(useShallow(s => ({ view: s.view, query: s.query, viOnly: s.viOnly, filters: s.filters })));
  return useMemo(() => toMetadataQuery(ui), [ui.view, ui.query, ui.viOnly, ui.filters]); // eslint-disable-line react-hooks/exhaustive-deps
}

function AnatomyHost({ api }: { api: Api }): React.JSX.Element { return <AnatomyEditor api={api} query={useQuery()} />; }

export function FilterEditor({ api, type }: { api: Api; type: string }): React.JSX.Element {
  if (type === 'class') return <ClassEditor api={api} />;
  if (type === 'lang') return <LangEditor api={api} />;
  if (type === 'anatomy') return <AnatomyHost api={api} />;
  if (isAxisType(type)) return <AxisEditor api={api} axis={type} />;
  return <ListEditor type={type} />;
}

function ListEditor({ type }: { type: string }): React.JSX.Element {
  const filters = useUiStore(s => s.filters);
  const view = useUiStore(s => s.view);
  const sources = useSourcesStore(s => s.sources);
  const tags = useTagsStore(s => s.tags);
  const forced = forcedFacets(view);
  if (type === 'style') return (
    <div role="group" aria-label={t('adv.style')}>
      <label className="fa-fb-opt" title={t('filter.variable.gloss')}><input type="checkbox" checked={filters.variable === true} onChange={e => patch({ variable: e.target.checked ? true : undefined })} />{t('filter.variable')}</label>
      <label className="fa-fb-opt" title={t('filter.italic.gloss')}><input type="checkbox" checked={filters.italic === true} onChange={e => patch({ italic: e.target.checked ? true : undefined })} />{t('filter.italic')}</label>
    </div>
  );
  if (type === 'vi') return (
    <div role="radiogroup" aria-label={t('adv.vi')}>
      {VI_OPTIONS.map(([v, k]) => <label key={v} className="fa-fb-opt"><input type="radio" name="fa-fb-vi" checked={filters.vi === v} onChange={() => patch({ vi: v })} />{t(k)}</label>)}
      {filters.vi && <button type="button" className="fa-fb-link" onClick={() => patch({ vi: undefined })}>{t('filter.vi.clear')}</button>}
    </div>
  );
  if (type === 'license') return (
    <div role="group" aria-label={t('adv.license')}>
      {LICENSE_OPTIONS.map(([v, k]) => <label key={v} className="fa-fb-opt"><input type="checkbox" checked={filters.license?.includes(v) ?? false} onChange={e => toggle('license', v, e.target.checked)} />{t(k)}</label>)}
    </div>
  );
  if (type === 'tags') return (
    <div role="group" aria-label={t('fgroup.tags')}>
      {tags.map(x => <label key={x.id} className="fa-fb-opt"><input type="checkbox" checked={filters.tagIds?.includes(x.id) ?? false} onChange={e => toggle('tagIds', x.id, e.target.checked)} />{x.name}</label>)}
    </div>
  );
  return (
    <div role="group" aria-label={t('adv.library')}>
      <label className="fa-fb-opt"><input type="checkbox" disabled={forced.favorites} checked={!!filters.favoritesOnly || forced.favorites} onChange={e => patch({ favoritesOnly: e.target.checked ? true : undefined })} />{t('filter.favorites')}</label>
      {sources.map(s => <label key={s.id} className="fa-fb-opt"><input type="checkbox" disabled={forced.source} checked={filters.sourceIds?.includes(s.id) ?? false} onChange={e => toggle('sourceIds', s.id, e.target.checked)} />{s.name}</label>)}
    </div>
  );
}

function LangEditor({ api }: { api: Api }): React.JSX.Element {
  const query = useQuery();
  const version = useScanStore(s => s.version);
  return <LangPicker api={api} query={query} refreshKey={version} />;
}

function ClassEditor({ api }: { api: Api }): React.JSX.Element {
  const filters = useUiStore(s => s.filters);
  const query = useQuery();
  const version = useScanStore(s => s.version);
  const [facets, setFacets] = useState<ClassFacetDto[]>([]);
  useEffect(() => {
    let alive = true;
    const { classes: _c, subclasses: _s, ...rest } = query;
    const timer = setTimeout(() => { api.classFacets(rest).then(f => { if (alive) setFacets(f); }, () => { if (alive) setFacets([]); }); }, HISTOGRAM_DEBOUNCE_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [api, query, version]);

  const hasClassSel = !!filters.classes?.length || !!filters.subclasses?.length;
  const rank = (c: string) => { const i = (CLASS_ORDER as readonly string[]).indexOf(c); return i < 0 ? CLASS_ORDER.length : i; };
  // Class đang chọn vẫn hiện (kể cả đếm 0 hoặc facet chưa tải) để bỏ chọn được.
  const rows: ClassFacetDto[] = [
    ...facets.filter(f => f.count > 0 || filters.classes?.includes(f.class)),
    ...(filters.classes ?? []).filter(c => !facets.some(f => f.class === c)).map(c => ({ class: c, count: 0, subclasses: [] })),
  ].sort((a, b) => rank(a.class) - rank(b.class));
  const toggleClass = (f: ClassFacetDto, on: boolean) => {
    const cur = useUiStore.getState().filters;
    const classes = on ? [...(cur.classes ?? []), f.class] : (cur.classes ?? []).filter(c => c !== f.class);
    const subclasses = on ? cur.subclasses : (cur.subclasses ?? []).filter(x => !f.subclasses.some(sc => sc.subclass === x));
    patch({ classes, subclasses });
  };
  const toggleSub = (sub: string, on: boolean) => {
    const cur = useUiStore.getState().filters.subclasses ?? [];
    patch({ subclasses: on ? [...cur, sub] : cur.filter(x => x !== sub) });
  };
  return (
    <div role="group" aria-label={t('adv.class')}>
      {rows.map(f => (
        <div key={f.class} className="fa-class-opt">
          <TermTip term={classTermKey(f.class)}>
            <label><input type="checkbox" data-testid={`class-facet-${f.class}`} checked={filters.classes?.includes(f.class) ?? false} onChange={e => toggleClass(f, e.target.checked)} />{classLabel(f.class)} <span className="fa-count">{f.count}</span></label>
          </TermTip>
          {filters.classes?.includes(f.class) && f.subclasses.length > 0 && <div className="fa-sub-opts">
            {f.subclasses.map(sc => <TermTip key={sc.subclass} term={subclassTermKey(sc.subclass)}>
              <label><input type="checkbox" checked={filters.subclasses?.includes(sc.subclass) ?? false} onChange={e => toggleSub(sc.subclass, e.target.checked)} />{subclassLabel(sc.subclass)} <span className="fa-count">{sc.count}</span></label>
            </TermTip>)}
          </div>}
        </div>
      ))}
      <div className="fa-class-switches">
        <TermTip term="hybrid"><label data-disabled={!hasClassSel || undefined}><input type="checkbox" data-testid="adv-hybrid" aria-disabled={!hasClassSel} aria-describedby={hasClassSel ? undefined : 'adv-hybrid-need'} checked={hasClassSel && filters.includeSecondary === true}
          onChange={e => { if (hasClassSel) patch({ includeSecondary: e.target.checked ? true : undefined }); }} />{t('filter.hybrid')}</label></TermTip>
        {!hasClassSel && <small id="adv-hybrid-need" className="fa-class-need" data-testid="adv-hybrid-need">{t('filter.hybrid.need')}</small>}
        <Tooltip label={t('filter.confident.tip')}><label><input type="checkbox" data-testid="adv-confident" checked={filters.confidentOnly === true} onChange={e => patch({ confidentOnly: e.target.checked ? true : undefined })} />{t('filter.confident')}</label></Tooltip>
      </div>
    </div>
  );
}

/** Chip của loại này vừa bị gỡ (hay xoá tất cả) thì giá trị còn treo của thanh trượt bị bỏ. */
const removed = (axis: string): boolean => { const d = useFilterBar.getState().dropped; return d === axis || d === '*'; };

const stepFor = (unit: string): number => unit === 'deg' ? 0.1 : 0.001;

function AxisEditor({ api, axis }: { api: Api; axis: string }): React.JSX.Element {
  const filters = useUiStore(s => s.filters);
  const query = useQuery();
  const version = useScanStore(s => s.version);
  const { data: hist, extent, loading, error, retry } = useAxisHistograms(api, query, true, version);
  const h = hist.get(axis);
  // Miền hiển thị chốt ở lần tải đầu của popover: bộ lọc đổi trong lúc kéo không được làm thanh co giãn dưới con trỏ.
  const domain = useRef<{ lo: number; hi: number } | null>(null);
  if (!domain.current && h && !h.empty) domain.current = { lo: h.lo, hi: h.hi };
  const body = (() => {
    if (axis === 'weight_class' || axis === 'width_class') {
      const isW = axis === 'weight_class';
      const which = isW ? 'wght' : 'wdth';
      const varMatch = { wght: true, wdth: true, ...(filters.varAxisMatch ?? {}) };
      const hasRange = !!(isW ? filters.weightClass : filters.widthClass);
      const setVar = (on: boolean) => { const next = { ...varMatch, [which]: on }; patch({ varAxisMatch: next.wght && next.wdth ? undefined : next }); };
      return (
        <AxisRow axis={axis} source={t('adv.osClass')} min={isW ? 100 : 1} max={isW ? 900 : 9} step={isW ? 100 : 1} ticks={isW ? WEIGHT_TICKS : WIDTH_TICKS}
          value={((isW ? filters.weightClass : filters.widthClass) ?? null) as [number, number] | null} format={isW ? weightName : widthName} count={h?.count}
          onChange={r => { if (!removed(axis)) patch(isW ? { weightClass: r ?? undefined } : { widthClass: r ?? undefined }); }}
          extra={<button type="button" className="fa-varbtn" data-testid={`varmatch-${which}`} aria-pressed={varMatch[which]} aria-disabled={!hasRange} title={t('adv.varMatch', { axis: which })} onClick={() => { if (hasRange) setVar(!varMatch[which]); }}>{which}</button>}>
          {h && <Histogram hist={h} />}
        </AxisRow>
      );
    }
    const sel = filters.rawAxisRanges?.find(r => r.axis === axis)?.range ?? null;
    // Miền của trục đo lấy từ thư viện: chưa về thì không vẽ thanh "0–1" giả (người dùng và QA sẽ tưởng đó là số thật).
    if (!h) return <p className="fa-fb-wait" role="status" aria-label={t('fbar.loading')}>…</p>;
    const unit = h?.unit ?? '';
    const ext = extent.get(axis);
    return (
      <AxisRow axis={axis} source={t('adv.measured')} min={domain.current?.lo ?? 0} max={domain.current?.hi ?? 1} step={stepFor(unit)} digits={unit === 'deg' ? 1 : 3}
        fullMin={ext?.min != null ? roundedValue(ext.min, unit, 'down') : undefined} fullMax={ext?.max != null ? roundedValue(ext.max, unit, 'up') : undefined}
        value={sel as [number, number] | null} empty={!!h && h.empty && !sel} count={h?.count}
        onChange={r => { if (removed(axis)) return; const others = (useUiStore.getState().filters.rawAxisRanges ?? []).filter(a => a.axis !== axis); patch({ rawAxisRanges: r ? [...others, { axis, range: r }] : others }); }}>
        {h && <Histogram hist={h} />}
      </AxisRow>
    );
  })();
  return (
    <div aria-busy={loading}>
      {error && <p role="alert" className="fa-fb-err">{t('adv.error', { msg: error })} <button type="button" onClick={retry}>{t('adv.retry')}</button></p>}
      {body}
    </div>
  );
}
