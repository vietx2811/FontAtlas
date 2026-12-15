// Cột Personality trong popover "Thêm": mỗi chiều là một chip bật/tắt (= mức Cao) kèm số kiểu (face).
import { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Api } from '../../api';
import type { PersonalityDimInfoDto, PersonalityFacetDto } from '../../bindings';
import { dimName, personalityTip } from '../../features/personality/personality';
import { formatNumber, t } from '../../i18n';
import { useScanStore } from '../../store/scan';
import { toMetadataQuery, useUiStore } from '../../store/ui';
import { NoteMark } from '../ui/noteMark';
import { Tooltip } from '../ui/Tooltip';
import { HISTOGRAM_DEBOUNCE_MS } from './useAxisHistograms';
import '../ui/personality.css';
import './makers.css';

export function PersonalityColumn({ api }: { api: Api }): React.JSX.Element | null {
  const ui = useUiStore(useShallow(s => ({ view: s.view, query: s.query, viOnly: s.viOnly, filters: s.filters })));
  const query = useMemo(() => toMetadataQuery(ui), [ui.view, ui.query, ui.viOnly, ui.filters]); // eslint-disable-line react-hooks/exhaustive-deps
  const version = useScanStore(s => s.version);
  const selected = ui.filters.personality ?? [];
  const [dims, setDims] = useState<PersonalityDimInfoDto[]>([]);
  const [facets, setFacets] = useState<PersonalityFacetDto[]>([]);
  useEffect(() => { let alive = true; api.personalityInfo().then(r => { if (alive) setDims(r.dims); }, () => {}); return () => { alive = false; }; }, [api]);
  useEffect(() => {
    if (!dims.length) return;
    let alive = true;
    const timer = setTimeout(() => { api.personalityFacets(query).then(r => { if (alive) setFacets(r); }, () => { if (alive) setFacets([]); }); }, HISTOGRAM_DEBOUNCE_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [api, dims.length, query, version]);
  if (!dims.length) return null;
  const toggle = (dim: PersonalityDimInfoDto['dim']) => {
    const { filters, setFilters } = useUiStore.getState();
    const now = filters.personality ?? [];
    const next = now.includes(dim) ? now.filter(d => d !== dim) : [...now, dim];
    const { personality: _, ...rest } = filters;
    setFilters(next.length ? { ...rest, personality: next } : rest);
  };
  return (
    <section className="fa-maker fa-pers-col" data-testid="personality-filter">
      <div className="fa-maker-head">
        <h4>{t('per.title')}</h4><span className="fa-pers-beta">{t('per.beta')}</span>
        <NoteMark kind="info" inline text={t('per.filter.tip')} />
      </div>
      <div className="fa-pers-chips">
        {dims.map(d => {
          const n = facets.find(f => f.dim === d.dim);
          return (
            <Tooltip key={d.dim} side="right" label={<span className="fa-ptip">{personalityTip({ dim: d.dim, validated: d.validated })}</span>}>
              <button type="button" className="fa-tray-chip" data-dim={d.dim} data-validated={d.validated ? 'true' : 'false'} aria-pressed={selected.includes(d.dim)} onClick={() => toggle(d.dim)}>
                <span>{dimName(d.dim)}</span>{n && <span className="fa-maker-n">{formatNumber(n.faces)}</span>}
              </button>
            </Tooltip>
          );
        })}
      </div>
    </section>
  );
}
