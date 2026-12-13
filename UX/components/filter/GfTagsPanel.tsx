// Popover lọc theo tag Google Fonts: ba cột Cảm xúc | Kiểu (Sans/Serif/Slab/Script) | Chủ đề + Theo mùa (thu gọn).
import { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Api } from '../../api';
import { GF_TAG_GROUPS, type GfGroupId, type GfTag } from '../../features/gf-tags/gfTags';
import { t, formatNumber } from '../../i18n';
import { useScanStore } from '../../store/scan';
import { toMetadataQuery, useUiStore } from '../../store/ui';
import { GfTagTip } from '../ui/GfTagTip';
import { HISTOGRAM_DEBOUNCE_MS } from './useAxisHistograms';
import './gfTags.css';

const tagsOf = (id: GfGroupId): readonly GfTag[] => GF_TAG_GROUPS.find(g => g.id === id)!.tags;
const SUBS = ['Sans', 'Serif', 'Slab', 'Script'] as const;

/** Số đếm theo tag; null khi chưa về hoặc backend lỗi. */
function useGfTagCounts(api: Api): Map<string, number> | null {
  const ui = useUiStore(useShallow(s => ({ view: s.view, query: s.query, viOnly: s.viOnly, filters: s.filters })));
  const query = useMemo(() => toMetadataQuery(ui), [ui.view, ui.query, ui.viOnly, ui.filters]); // eslint-disable-line react-hooks/exhaustive-deps
  const version = useScanStore(s => s.version);
  const [counts, setCounts] = useState<Map<string, number> | null>(null);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => { api.gfTagFacets(query).then(r => { if (alive) setCounts(new Map(r.map(c => [c.path, c.count]))); }, () => { if (alive) setCounts(null); }); }, HISTOGRAM_DEBOUNCE_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [api, query, version]);
  return counts;
}

export function GfTagsPanel({ api }: { api: Api }): React.JSX.Element {
  const selected = useUiStore(s => s.filters.gfTags);
  const counts = useGfTagCounts(api);
  const seasonalOn = tagsOf('seasonal').some(tag => selected?.includes(tag.path));
  const [seasonal, setSeasonal] = useState(seasonalOn);
  const toggle = (path: string) => {
    const { filters, setFilters } = useUiStore.getState();
    const next = filters.gfTags?.includes(path) ? filters.gfTags.filter(p => p !== path) : [...(filters.gfTags ?? []), path];
    const { gfTags: _, ...rest } = filters;
    setFilters(next.length ? { ...rest, gfTags: next } : rest);
  };
  const chips = (tags: readonly GfTag[]) => (
    <div className="fa-gft-chips">
      {tags.map(tag => {
        const n = counts ? counts.get(tag.path) ?? 0 : null;
        const on = !!selected?.includes(tag.path);
        return (
          <GfTagTip key={tag.path} tag={tag}>
            <button type="button" className="fa-gft-chip" data-testid={`gftag-${tag.path}`} data-zero={n === 0 && !on ? 'true' : undefined} aria-pressed={on} onClick={() => toggle(tag.path)}>
              <span>{tag.label}</span>{n !== null && <span className="fa-gft-n">{formatNumber(n)}</span>}
            </button>
          </GfTagTip>
        );
      })}
    </div>
  );
  const style = tagsOf('style');
  return (
    <>
      {counts?.size === 0 && !selected?.length && <p className="fa-gft-empty" data-testid="gft-empty">{t('gft.empty')}</p>}
      <div className="fa-gft-cols">
        <section><h4>{t('gft.group.feeling')}</h4>{chips(tagsOf('feeling'))}</section>
        <section>
          <h4>{t('gft.group.style')}</h4>
          {SUBS.map(sub => {
            const tags = style.filter(tag => tag.path.startsWith(`/${sub}/`));
            return tags.length ? <div key={sub} className="fa-gft-sub" data-gft-sub={sub}><span>{sub}</span>{chips(tags)}</div> : null;
          })}
        </section>
        <section>
          <h4>{t('gft.group.theme')}</h4>{chips(tagsOf('theme'))}
          <button type="button" className="fa-gft-more" data-testid="gft-seasonal" aria-expanded={seasonal} onClick={() => setSeasonal(v => !v)}><span aria-hidden>{seasonal ? '▾' : '▸'}</span>{t('gft.group.seasonal')}</button>
          {seasonal && chips(tagsOf('seasonal'))}
        </section>
      </div>
    </>
  );
}
