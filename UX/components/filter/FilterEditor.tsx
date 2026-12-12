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
import { CLASS_ORDER, classLabel, subclassLabel, traitLabel } from '../main/classLabels';
import { formatNumber } from '../../i18n';
import { OT_FEATURES, otName } from './otFeatures';
import { ALL_TRAITS, BACKSLANT, CONTRAST_TRAITS, STYLE_RANGES, TRAITS, WEIGHT_PRESETS, WIDTH_PRESETS, XHEIGHT_PRESETS, styleRangeLabel, type Preset } from './presets';
import { useFilterFacets } from './useFilterFacets';
import { LICENSE_OPTIONS, VI_OPTIONS, forcedFacets } from '../main/filterOptions';
import { Tooltip } from '../ui/Tooltip';
import { NoteMark } from '../ui/noteMark';
import { plainAxisValue, roundedValue } from '../detail/tabs/measurements';
import { PLAIN_AXIS_NAMES } from '../ui/termNames';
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
  if (!(merged.classes as unknown[] | undefined)?.length && !(merged.subclasses as unknown[] | undefined)?.length) { delete merged.includeSecondary; delete merged.certainOnly; }
  // "Font Variable cũng khớp" chỉ có nghĩa khi có khoảng weight/width; không còn khoảng thì cờ cũng đi (không chip nào hiện để gỡ).
  if (!merged.weightClass && !merged.widthClass) delete merged.varAxisMatch;
  if (((merged.otFeatures as unknown[] | undefined)?.length ?? 0) < 2) delete merged.otMode;
  for (const k of Object.keys(merged)) if (merged[k] === undefined || (Array.isArray(merged[k]) && (merged[k] as unknown[]).length === 0)) delete merged[k];
  useUiStore.getState().setFilters(merged as LibraryFilters);
}
function toggle(key: 'license' | 'classes' | 'sourceIds' | 'tagIds' | 'traits' | 'otFeatures' | 'formats', v: string | number, on: boolean): void {
  const cur = (useUiStore.getState().filters[key] ?? []) as Array<string | number>;
  patch({ [key]: on ? [...cur, v] : cur.filter(x => x !== v) } as Partial<LibraryFilters>);
}

function useQuery() {
  const ui = useUiStore(useShallow(s => ({ view: s.view, query: s.query, viOnly: s.viOnly, filters: s.filters })));
  return useMemo(() => toMetadataQuery(ui), [ui.view, ui.query, ui.viOnly, ui.filters]); // eslint-disable-line react-hooks/exhaustive-deps
}

function AnatomyHost({ api }: { api: Api }): React.JSX.Element { return <AnatomyEditor api={api} query={useQuery()} />; }

export function FilterEditor({ api, type }: { api: Api; type: string }): React.JSX.Element {
  const catalog = useUiStore(s => s.view === 'gf');
  if (type === 'class') return <ClassEditor api={api} />;
  if (type === 'ot') return <OtEditor api={api} />;
  if (type === 'tech' || type === 'color') return <TechEditor api={api} />;
  if (type === 'format') return <FormatEditor api={api} />;
  if (type === 'styles') return <StylesEditor />;
  if (type === 'traits') return <TraitsEditor />;
  if (type === 'contrast') return <>{!catalog && <AxisEditor api={api} axis={type} />}<ContrastQuick /></>;
  if (type === 'slant_deg') return <><SlantQuick />{!catalog && <AxisEditor api={api} axis={type} />}</>;
  if (type === 'lang') return <LangEditor api={api} />;
  if (type === 'anatomy') return <AnatomyHost api={api} />;
  if (isAxisType(type)) return <AxisEditor api={api} axis={type} />;
  return <ListEditor type={type} />;
}

function ListEditor({ type }: { type: string }): React.JSX.Element {
  const filters = useUiStore(s => s.filters);
  const view = useUiStore(s => s.view);
  const allSources = useSourcesStore(s => s.sources);
  const sources = view === 'gf' ? [] : allSources; // thư mục máy không chứa họ của danh mục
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

  const catalog = useUiStore(s => s.view === 'gf');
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
  const picked = (c: string) => filters.classes?.includes(c) ?? false;
  // Ô Unknown = uncertain + unclassified (theo mock đã duyệt).
  const UNKNOWN = ['uncertain', 'unclassified'];
  const unknownRows = rows.filter(r => UNKNOWN.includes(r.class));
  const tiles: ClassFacetDto[] = [
    ...rows.filter(r => !UNKNOWN.includes(r.class)),
    ...(unknownRows.length ? [{ class: 'uncertain', count: unknownRows.reduce((n, r) => n + r.count, 0), subclasses: [] }] : []),
  ];
  const tileOn = (c: string) => (c === 'uncertain' ? UNKNOWN.some(picked) : picked(c));
  const toggleTile = (f: ClassFacetDto, on: boolean) => {
    if (f.class !== 'uncertain') return toggleClass(f, on);
    const rest = (useUiStore.getState().filters.classes ?? []).filter(c => !UNKNOWN.includes(c));
    patch({ classes: on ? [...rest, ...UNKNOWN] : rest });
  };
  const subs = rows.filter(f => picked(f.class) && f.subclasses.length > 0);
  return (
    <div role="group" aria-label={t('adv.class')}>
      <div className="fa-fg-tiles">
        {tiles.map(f => {
          const unknown = f.class === 'uncertain';
          return (
            <TermTip key={f.class} term={classTermKey(f.class)}>
              <label className="fa-fg-tile" data-on={tileOn(f.class)} data-class={f.class}>
                <input type="checkbox" className="fa-sr-only" data-testid={`class-facet-${f.class}`} checked={tileOn(f.class)} onChange={e => toggleTile(f, e.target.checked)} />
                <span className="fa-fg-ag" aria-hidden>{f.class === 'symbol' ? '★❖' : unknown ? '?' : 'Ag'}</span>
                <span className="fa-fg-tname">{unknown ? t('fgrp.unknown') : classLabel(f.class)}</span>
                <span className="fa-count">{formatNumber(f.count)}</span>
              </label>
            </TermTip>
          );
        })}
      </div>
      {subs.map(f => (
        <div key={f.class} className="fa-sub-opts">
          {f.subclasses.map(sc => <TermTip key={sc.subclass} term={subclassTermKey(sc.subclass)}>
            <label><input type="checkbox" checked={filters.subclasses?.includes(sc.subclass) ?? false} onChange={e => toggleSub(sc.subclass, e.target.checked)} />{subclassLabel(sc.subclass)} <span className="fa-count">{sc.count}</span></label>
          </TermTip>)}
        </div>
      ))}
      {catalog && <p className="fa-class-source"><NoteMark inline kind="info" testId="gf-class-note" text={t('on.class.note')} /></p>}
      <div className="fa-class-switches">
        <TermTip term="hybrid"><label data-disabled={!hasClassSel || undefined}><input type="checkbox" data-testid="adv-hybrid" aria-disabled={!hasClassSel} aria-describedby={hasClassSel ? undefined : 'adv-hybrid-need'} checked={hasClassSel && filters.includeSecondary === true}
          onChange={e => { if (hasClassSel) patch({ includeSecondary: e.target.checked ? true : undefined }); }} />{t('filter.hybrid')}</label></TermTip>
        {!hasClassSel && <small id="adv-hybrid-need" className="fa-class-need" data-testid="adv-hybrid-need">{t('filter.hybrid.need')}</small>}
        <Tooltip label={t('filter.certain.tip')}><label data-disabled={!hasClassSel || undefined}><input type="checkbox" data-testid="adv-certain" aria-disabled={!hasClassSel} checked={hasClassSel && filters.certainOnly === true} onChange={e => { if (hasClassSel) patch({ certainOnly: e.target.checked ? true : undefined }); }} />{t('filter.certain')}</label></Tooltip>
        <Tooltip label={t('filter.confident.tip')}><label><input type="checkbox" data-testid="adv-confident" checked={filters.confidentOnly === true} onChange={e => patch({ confidentOnly: e.target.checked ? true : undefined })} />{t('filter.confident')}</label></Tooltip>
      </div>
    </div>
  );
}

/** Chip của loại này vừa bị gỡ (hay xoá tất cả) thì giá trị còn treo của thanh trượt bị bỏ. */
const removed = (axis: string): boolean => { const d = useFilterBar.getState().dropped; return d === axis || d === '*'; };

const stepFor = (unit: string): number => unit === 'deg' ? 0.1 : 0.001;

/** Nút chọn nhanh một giá trị/trait: aria-pressed, bấm lại thì bỏ. */
function Opt({ on, onClick, children, count, testId }: { on: boolean; onClick(): void; children: React.ReactNode; count?: number; testId?: string }): React.JSX.Element {
  return <button type="button" className="fa-fg-opt" aria-pressed={on} data-testid={testId} onClick={onClick}>{children}{count !== undefined && <span className="fa-count">{formatNumber(count)}</span>}</button>;
}

const sameRange = (a: readonly number[] | undefined, b: readonly number[]): boolean => !!a && a[0] === b[0] && a[1] === b[1];
const setAxisRange = (axis: string, range: [number, number] | null): void => {
  const others = (useUiStore.getState().filters.rawAxisRanges ?? []).filter(a => a.axis !== axis);
  patch({ rawAxisRanges: range ? [...others, { axis, range }] : others });
};

function Presets({ presets, value, onPick }: { presets: Preset[]; value: readonly number[] | undefined; onPick(r: [number, number] | null): void }): React.JSX.Element {
  return <div className="fa-fg-chips">{presets.map(p => <Opt key={p.id} testId={`preset-${p.id}`} on={sameRange(value, p.range)} onClick={() => onPick(sameRange(value, p.range) ? null : p.range)}>{p.label}</Opt>)}</div>;
}

/** Mẫu chữ minh hoạ độ tương phản (không phải chuỗi giao diện). */
const HG = 'Hg';

function ContrastQuick(): React.JSX.Element {
  const traits = useUiStore(s => s.filters.traits);
  return (
    <div className="fa-fg-chips">
      {CONTRAST_TRAITS.map(v => <Opt key={v} testId={`trait-${v}`} on={!!traits?.includes(v)} onClick={() => toggle('traits', v, !traits?.includes(v))}>
        <span className="fa-fg-hg" data-contrast={v} aria-hidden>{HG}</span>{t(v === 'monoline' ? 'filter.monoline' : 'filter.highContrast')}
      </Opt>)}
    </div>
  );
}

export function SlantQuick(): React.JSX.Element {
  const italic = useUiStore(s => s.filters.italic);
  const slant = useUiStore(s => s.filters.rawAxisRanges?.find(r => r.axis === 'slant_deg')?.range);
  const back = sameRange(slant, BACKSLANT);
  const catalog = useUiStore(s => s.view === 'gf');
  return (
    <div className="fa-fg-chips">
      <Opt testId="slant-italic" on={italic === true} onClick={() => patch({ italic: italic === true ? undefined : true })}>{t('filter.italic')}</Opt>
      <Opt testId="slant-upright" on={italic === false} onClick={() => patch({ italic: italic === false ? undefined : false })}>{t('filter.upright')}</Opt>
      {!catalog && <Tooltip label={t('filter.backslant.gloss')}><Opt testId="slant-back" on={back} onClick={() => setAxisRange('slant_deg', back ? null : BACKSLANT)}>{t('filter.backslant')}</Opt></Tooltip>}
    </div>
  );
}

function TraitsEditor(): React.JSX.Element {
  const traits = useUiStore(s => s.filters.traits);
  // Trait Contrast chỉ hiện ở đây khi đang bật (popover của chip), để còn bỏ được.
  const list = ALL_TRAITS.filter(v => (TRAITS as readonly string[]).includes(v) || traits?.includes(v));
  return (
    <div className="fa-fg-chips" role="group" aria-label={t('adv.traits')}>
      {list.map(v => {
        const gloss = (TRAITS as readonly string[]).includes(v) ? t(`filter.trait.${v}.gloss` as 'filter.trait.pixel.gloss') : undefined;
        const b = <Opt testId={`trait-${v}`} on={!!traits?.includes(v)} onClick={() => toggle('traits', v, !traits?.includes(v))}>{traitLabel(v)}</Opt>;
        return gloss ? <Tooltip key={v} label={gloss}>{b}</Tooltip> : <span key={v}>{b}</span>;
      })}
    </div>
  );
}

function OtEditor({ api }: { api: Api }): React.JSX.Element {
  const facets = useFilterFacets(api);
  const selected = useUiStore(s => s.filters.otFeatures) ?? [];
  const mode = useUiStore(s => s.filters.otMode) ?? 'all';
  const count = new Map(facets?.otFeatures.map(v => [v.value, v.count]));
  const list = OT_FEATURES.filter(d => (count.get(d.tag) ?? 0) > 0 || selected.includes(d.tag));
  return (
    <div role="group" aria-label={t('adv.ot')}>
      <div className="fa-fg-ot">
        {list.map(d => (
          <button key={d.tag} type="button" className="fa-fg-otrow" data-testid={`ot-${d.tag}`} aria-pressed={selected.includes(d.tag)} title={`${otName(d.tag)} (${d.tag})`} onClick={() => toggle('otFeatures', d.tag, !selected.includes(d.tag))}>
            <span className="fa-fg-otsample" style={d.css} aria-hidden>{d.sample}</span>
            <span className="fa-fg-otname">{d.name}</span>
            <span className="fa-count">{formatNumber(count.get(d.tag) ?? 0)}</span>
          </button>
        ))}
      </div>
      {selected.length > 1 && (
        <div className="fa-lang-mode" role="radiogroup" aria-label={t('adv.ot')}>
          {(['all', 'any'] as const).map(m => <label key={m}><input type="radio" name="fa-ot-mode" checked={mode === m} onChange={() => patch({ otMode: m === 'any' ? 'any' : undefined })} />{t(m === 'all' ? 'lang.mode.all' : 'lang.mode.any')}</label>)}
        </div>
      )}
    </div>
  );
}

function TechEditor({ api }: { api: Api }): React.JSX.Element {
  const facets = useFilterFacets(api);
  const variable = useUiStore(s => s.filters.variable);
  const color = useUiStore(s => s.filters.color);
  return (
    <div className="fa-fg-chips" role="group" aria-label={t('adv.tech')}>
      <Tooltip label={t('filter.variable.gloss')}><Opt testId="tech-variable" on={variable === true} onClick={() => patch({ variable: variable === true ? undefined : true })}>{t('filter.variable')}</Opt></Tooltip>
      {(color === true || (facets?.colorYes ?? 0) > 0) && <Tooltip label={t('filter.color.gloss')}><Opt testId="tech-color" on={color === true} count={facets?.colorYes} onClick={() => patch({ color: color === true ? undefined : true })}>{t('filter.color')}</Opt></Tooltip>}
    </div>
  );
}

function FormatEditor({ api }: { api: Api }): React.JSX.Element {
  const facets = useFilterFacets(api);
  const selected = useUiStore(s => s.filters.formats) ?? [];
  const values = [...(facets?.formats ?? []), ...selected.filter(v => !facets?.formats.some(x => x.value === v)).map(value => ({ value, count: 0 }))];
  return (
    <div className="fa-fg-chips" role="group" aria-label={t('adv.format')}>
      {values.map(v => <Opt key={v.value} testId={`format-${v.value}`} on={selected.includes(v.value)} count={v.count} onClick={() => toggle('formats', v.value, !selected.includes(v.value))}>{v.value.toUpperCase()}</Opt>)}
    </div>
  );
}

function StylesEditor(): React.JSX.Element {
  const value = useUiStore(s => s.filters.styleCount);
  return (
    <div className="fa-fg-chips" role="group" aria-label={t('adv.styles')}>
      {STYLE_RANGES.map(r => <Opt key={r[0]} testId={`styles-${r[0]}`} on={sameRange(value, r)} onClick={() => patch({ styleCount: sameRange(value, r) ? undefined : r })}>{styleRangeLabel(r)}</Opt>)}
    </div>
  );
}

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
        <><AxisRow axis={axis} tip={`${t('adv.osClass')} · ${which}`} min={isW ? 100 : 1} max={isW ? 900 : 9} step={isW ? 100 : 1} ticks={isW ? WEIGHT_TICKS : WIDTH_TICKS}
          value={((isW ? filters.weightClass : filters.widthClass) ?? null) as [number, number] | null} format={isW ? weightName : widthName} count={h?.count}
          onChange={r => { if (!removed(axis)) patch(isW ? { weightClass: r ?? undefined } : { widthClass: r ?? undefined }); }}
          extra={<button type="button" className="fa-varbtn" data-testid={`varmatch-${which}`} aria-pressed={varMatch[which]} aria-disabled={!hasRange} title={t('adv.varMatch', { axis: which })} onClick={() => { if (hasRange) setVar(!varMatch[which]); }}>VAR</button>}>
          {h && <Histogram hist={h} />}
        </AxisRow>
        <Presets presets={isW ? WEIGHT_PRESETS : WIDTH_PRESETS} value={isW ? filters.weightClass : filters.widthClass} onPick={r => patch(isW ? { weightClass: r ?? undefined } : { widthClass: r ?? undefined })} /></>
      );
    }
    const sel = filters.rawAxisRanges?.find(r => r.axis === axis)?.range ?? null;
    // Miền của trục đo lấy từ thư viện: chưa về thì không vẽ thanh "0–1" giả (người dùng và QA sẽ tưởng đó là số thật).
    if (!h) return <p className="fa-fb-wait" role="status" aria-label={t('fbar.loading')}>…</p>;
    const unit = h?.unit ?? '';
    const plain = plainAxisValue(axis);
    const ext = extent.get(axis);
    return (
      <AxisRow axis={axis} label={PLAIN_AXIS_NAMES[axis]} plain={!!plain} format={plain ?? undefined}
        tip={axis === 'x_height_em' ? `${t('adv.measured')} · ${t('adv.unit.xheight')}` : axis === 'contrast' ? `${t('adv.measured')} · ${t('adv.unit.contrast')}` : t('adv.measured')} min={domain.current?.lo ?? 0} max={domain.current?.hi ?? 1} step={stepFor(unit)} digits={unit === 'deg' ? 1 : 3}
        fullMin={ext?.min != null ? roundedValue(ext.min, unit, 'down') : undefined} fullMax={ext?.max != null ? roundedValue(ext.max, unit, 'up') : undefined}
        value={sel as [number, number] | null} empty={!!h && h.empty && !sel} count={h?.count}
        onChange={r => { if (!removed(axis)) setAxisRange(axis, r as [number, number] | null); }}>
        {h && <Histogram hist={h} />}
      </AxisRow>
    );
  })();
  return (
    <div aria-busy={loading}>
      {error && <p role="alert" className="fa-fb-err">{t('adv.error', { msg: error })} <button type="button" onClick={retry}>{t('adv.retry')}</button></p>}
      {body}
      {axis === 'x_height_em' && <Presets presets={XHEIGHT_PRESETS} value={filters.rawAxisRanges?.find(r => r.axis === axis)?.range} onPick={r => setAxisRange(axis, r)} />}
    </div>
  );
}
