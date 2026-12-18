// Popover lọc theo tag Google Fonts: ba cột Cảm xúc | Kiểu (Sans/Serif/Slab/Script) | Chủ đề + Theo mùa (thu gọn).
import { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Api } from '../../api';
import { GF_TAG_GROUPS, type GfGroupId, type GfTag } from '../../features/gf-tags/gfTags';
import { t, tn, formatNumber } from '../../i18n';
import { useScanStore } from '../../store/scan';
import { toMetadataQuery, useUiStore } from '../../store/ui';
import { useTagsStore } from '../../store/tags';
import { GfTagTip } from '../ui/GfTagTip';
import { NoteMark } from '../ui/noteMark';
import { classTermKey, TermTip } from '../ui/terms';
import { Tooltip } from '../ui/Tooltip';
import { HISTOGRAM_DEBOUNCE_MS } from './useAxisHistograms';
import './gfTags.css';

const tagsOf = (id: GfGroupId): readonly GfTag[] => GF_TAG_GROUPS.find(g => g.id === id)!.tags;
const SUBS = ['Sans', 'Serif', 'Slab', 'Script'] as const;

/** Tên nhóm tiếng Anh, nghĩa ở tooltip. */
const GroupTitle = ({ id }: { id: GfGroupId }): React.JSX.Element => <h4><Tooltip label={t(`gft.group.${id}.tip`)}><span tabIndex={0}>{t(`gft.group.${id}`)}</span></Tooltip></h4>;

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

/** Số font không có tag GF theo bộ lọc hiện tại; chỉ hỏi khi đang lọc tag, null khi chưa về hoặc lỗi. */
function useGfUntagged(api: Api, on: boolean): number | null {
  const ui = useUiStore(useShallow(s => ({ view: s.view, query: s.query, viOnly: s.viOnly, filters: s.filters })));
  const query = useMemo(() => toMetadataQuery(ui), [ui.view, ui.query, ui.viOnly, ui.filters]); // eslint-disable-line react-hooks/exhaustive-deps
  const version = useScanStore(s => s.version);
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    if (!on) { setN(null); return; }
    let alive = true;
    const timer = setTimeout(() => { api.gfUntaggedCount(query).then(r => { if (alive) setN(r); }, () => { if (alive) setN(null); }); }, HISTOGRAM_DEBOUNCE_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [api, on, query, version]);
  return n;
}

/** Khi đang lọc theo tag: số font không phải Google Fonts (không có tag) bị ẩn. Icon + số, motif "!" xám; ẩn khi 0 hoặc chưa biết. */
export function GfHiddenNote({ n }: { n: number | null }): React.JSX.Element | null {
  if (!n) return null;
  return <p className="fa-gft-hidden" data-testid="gft-hidden"><NoteMark kind="warn" inline text={t('gft.hidden.tip', { n: formatNumber(n) })} /><span>{tn('gft.hidden.line', { n })}</span></p>;
}

/** Tag của người dùng (kể cả tag nhập từ FEX): cùng kiểu chip với tag có sẵn; số = số face gắn tag. Tag sinh tự động từ danh mục không lặp ở đây (nằm ở ba cột kia). */
function MineColumn(): React.JSX.Element | null {
  const all = useTagsStore(s => s.tags);
  const selected = useUiStore(s => s.filters.tagIds);
  const mine = all.filter(x => x.source !== 'google');
  if (!mine.length) return null;
  const toggle = (id: number) => {
    const { filters, setFilters } = useUiStore.getState();
    const next = filters.tagIds?.includes(id) ? filters.tagIds.filter(x => x !== id) : [...(filters.tagIds ?? []), id];
    const { tagIds: _, ...rest } = filters;
    setFilters(next.length ? { ...rest, tagIds: next } : rest);
  };
  return (
    <section data-testid="mine-tags">
      <h4><Tooltip label={t('gft.mine.tip')}><span tabIndex={0}>{t('gft.mine')}</span></Tooltip></h4>
      <div className="fa-gft-chips">
        {mine.map(x => {
          const on = !!selected?.includes(x.id);
          return (
            <button key={x.id} type="button" className="fa-gft-chip" data-testid={`mytag-${x.id}`} aria-pressed={on} onClick={() => toggle(x.id)}>
              <span>{x.name}</span><span className="fa-gft-n">{formatNumber(x.faceCount ?? 0)}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function GfTagsPanel({ api }: { api: Api }): React.JSX.Element {
  const selected = useUiStore(s => s.filters.gfTags);
  const hasMine = useTagsStore(s => s.tags.some(x => x.source !== 'google'));
  const counts = useGfTagCounts(api);
  const hiddenNoData = useGfUntagged(api, !!selected?.length);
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
      {!!selected?.length && <GfHiddenNote n={hiddenNoData} />}
      {counts?.size === 0 && !selected?.length && <p className="fa-gft-empty" data-testid="gft-empty">{t('gft.empty')}</p>}
      <div className="fa-gft-cols" data-mine={hasMine || undefined}>
        <MineColumn />
        <section><GroupTitle id="feeling" />{chips(tagsOf('feeling'))}</section>
        <section>
          <GroupTitle id="style" />
          {SUBS.map(sub => {
            const tags = style.filter(tag => tag.path.startsWith(`/${sub}/`));
            return tags.length ? <div key={sub} className="fa-gft-sub" data-gft-sub={sub}><TermTip term={classTermKey(sub.toLowerCase())}><span tabIndex={0}>{sub}</span></TermTip>{chips(tags)}</div> : null;
          })}
        </section>
        <section>
          <GroupTitle id="theme" />{chips(tagsOf('theme'))}
          <Tooltip label={t('gft.group.seasonal.tip')}><button type="button" className="fa-gft-more" data-testid="gft-seasonal" aria-expanded={seasonal} onClick={() => setSeasonal(v => !v)}><span aria-hidden>{seasonal ? '▾' : '▸'}</span>{t('gft.group.seasonal')}</button></Tooltip>
          {seasonal && chips(tagsOf('seasonal'))}
        </section>
      </div>
    </>
  );
}
