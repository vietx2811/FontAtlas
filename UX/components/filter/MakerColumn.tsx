// Cột Foundry / Designer trong popover "Thêm": tìm, chọn nhiều, "Không rõ" nằm cuối.
import { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Api } from '../../api';
import type { MakerCountDto, MakerKindDto } from '../../bindings';
import { formatNumber, t } from '../../i18n';
import { useMakersStore } from '../../store/makers';
import { useScanStore } from '../../store/scan';
import { toMetadataQuery, useUiStore } from '../../store/ui';
import { NoteMark } from '../ui/noteMark';
import { Tooltip } from '../ui/Tooltip';
import { MAKER_LABEL } from './filterTypes';
import { HISTOGRAM_DEBOUNCE_MS } from './useAxisHistograms';
import './makers.css';

const TOP = 8;
const FIELD = { foundry: 'foundries', designer: 'designers' } as const;

export function MakerColumn({ api, kind }: { api: Api; kind: MakerKindDto }): React.JSX.Element {
  const ui = useUiStore(useShallow(s => ({ view: s.view, query: s.query, viOnly: s.viOnly, filters: s.filters })));
  const query = useMemo(() => toMetadataQuery(ui), [ui.view, ui.query, ui.viOnly, ui.filters]); // eslint-disable-line react-hooks/exhaustive-deps
  const version = useScanStore(s => s.version);
  const known = useMakersStore(s => s.names);
  const selected = ui.filters[FIELD[kind]] ?? [];
  const [search, setSearch] = useState('');
  const [all, setAll] = useState(false);
  const [got, setGot] = useState<{ search: string; rows: MakerCountDto[] } | null>(null);
  useEffect(() => {
    let alive = true;
    const text = search.trim();
    const timer = setTimeout(() => {
      api.makerFacets(query, kind, text || null).then(
        rows => { if (alive) { useMakersStore.getState().remember(kind, rows); setGot({ search: text, rows }); } },
        () => { if (alive) setGot(null); });
    }, HISTOGRAM_DEBOUNCE_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [api, kind, query, search, version]);

  const rows = got?.rows ?? [];
  const named = rows.filter(r => r.key);
  const unknown = rows.find(r => !r.key);
  let shown = all || got?.search ? named : named.filter((r, i) => i < TOP || selected.includes(r.key));
  // Không tìm gì mà mục đang chọn không còn trong facet (bộ lọc khác loại hết): vẫn giữ để bỏ chọn được.
  if (got && !got.search) shown = [...shown, ...selected.filter(k => k && !named.some(r => r.key === k)).map(k => ({ key: k, name: known[`${kind}:${k}`] ?? k, faces: 0, families: 0 }))];
  const hidden = all || got?.search ? 0 : named.filter(r => !shown.includes(r)).length;
  const toggle = (key: string) => {
    const { filters, setFilters } = useUiStore.getState();
    const now = filters[FIELD[kind]] ?? [];
    const next = now.includes(key) ? now.filter(k => k !== key) : [...now, key];
    const { [FIELD[kind]]: _, ...rest } = filters;
    setFilters(next.length ? { ...rest, [FIELD[kind]]: next } : rest);
  };
  const row = (r: { key: string; faces: number; families: number }, label: string) => (
    <li key={r.key} data-maker={r.key}>
      <Tooltip side="right" label={t('maker.count', { families: formatNumber(r.families), faces: formatNumber(r.faces) })}>
        <label>
          <input type="checkbox" aria-description={t('maker.count', { families: formatNumber(r.families), faces: formatNumber(r.faces) })} checked={selected.includes(r.key)} onChange={() => toggle(r.key)} />
          <span>{label}</span>
          <span className="fa-maker-n">{formatNumber(r.faces)}</span>
        </label>
      </Tooltip>
    </li>
  );
  const name = MAKER_LABEL[kind];
  const unknownRow = unknown ?? (got && !got.search && selected.includes('') ? { key: '', faces: 0, families: 0 } : undefined);
  return (
    <section className="fa-maker" data-testid={`makers-${kind}`}>
      <div className="fa-maker-head">
        <h4>{name}</h4>
        {kind === 'foundry' && <NoteMark kind="info" inline text={t('maker.foundry.tip')} />}
      </div>
      <input type="search" className="fa-maker-search" value={search} placeholder={t('maker.search', { name })} aria-label={t('maker.search', { name })} onChange={e => setSearch(e.target.value)} />
      <ul data-all={all || undefined}>{shown.map(r => row(r, r.name))}</ul>
      {got?.search && !shown.length ? <p className="fa-maker-none">{t('maker.none')}</p> : null}
      {hidden > 0 && <button type="button" className="fa-maker-more" onClick={() => setAll(true)}>{t('maker.more', { n: formatNumber(hidden) })}</button>}
      {all && !got?.search && named.length > TOP && <button type="button" className="fa-maker-more" onClick={() => setAll(false)}>{t('maker.less')}</button>}
      {unknownRow && <ul className="fa-maker-unknown">{row(unknownRow, t('maker.unknown'))}</ul>}
    </section>
  );
}
