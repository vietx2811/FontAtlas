import { useEffect, useMemo, useState } from 'react';
import type { Api, AnatomyFacetDto, AnatomyFilterDto } from '../../api';
import { formatNumber, t } from '../../i18n';
import { useUiStore } from '../../store/ui';
import { useScanStore } from '../../store/scan';
import { TermTip, termName } from '../ui/terms';
import { APEX_CODES, APEX_TRAITS, ApexGlyph, type ApexCode } from './apex';
import { HISTOGRAM_DEBOUNCE_MS } from './useAxisHistograms';
import './anatomyEditor.css';

/** Bật/tắt một mã của một đặc trưng: OR giữa mã trong cùng đặc trưng, AND giữa các đặc trưng (backend). */
export function toggleAnatomy(cur: readonly AnatomyFilterDto[], traitId: string, code: string, on: boolean): AnatomyFilterDto[] {
  const has = cur.some(a => a.traitId === traitId);
  const next = has
    ? cur.map(a => (a.traitId === traitId ? { ...a, codes: on ? [...a.codes, code] : a.codes.filter(c => c !== code) } : a))
    : on ? [...cur, { traitId, codes: [code] }] : [...cur];
  return next.filter(a => a.codes.length > 0);
}

/** Bộ lọc Anatomy: 4 dòng apex (A, M, V, W) × 3 chip (pointed / flat / round), mỗi chip glyph + số font; Beta lấy từ backend. */
export function AnatomyEditor({ api, query }: { api: Api; query: Parameters<Api['anatomyFacets']>[0] }): React.JSX.Element {
  const selected = useUiStore(s => s.filters.anatomy) ?? [];
  const version = useScanStore(s => s.version);
  const [facets, setFacets] = useState<AnatomyFacetDto[]>([]);
  const [failed, setFailed] = useState(false);
  const q = useMemo(() => { const { anatomy: _a, ...rest } = query ?? {}; return rest; }, [query]);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => { api.anatomyFacets(q).then(f => { if (alive) { setFacets(f); setFailed(false); } }, () => { if (alive) { setFacets([]); setFailed(true); } }); }, HISTOGRAM_DEBOUNCE_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [api, q, version]);
  const set = (traitId: string, code: string, on: boolean) => {
    const filters = useUiStore.getState().filters;
    const anatomy = toggleAnatomy(filters.anatomy ?? [], traitId, code, on);
    const { anatomy: _, ...rest } = filters;
    useUiStore.getState().setFilters(anatomy.length ? { ...rest, anatomy } : rest);
  };
  return (
    <div className="fa-anat" role="group" aria-label={termName('anatomy')} data-testid="anatomy-editor">
      {failed && <p className="fa-fb-err" role="alert">{t('adv.error', { msg: '' })}</p>}
      {APEX_TRAITS.map(trait => {
        const facet = facets.find(f => f.traitId === trait);
        const on = selected.find(a => a.traitId === trait)?.codes ?? [];
        return (
          <div className="fa-anat-row" key={trait} role="group" aria-label={termName(trait)} data-testid={`anat-row-${trait}`}>
            <TermTip term={trait}><span className="fa-anat-name" tabIndex={0}>{termName(trait)}</span></TermTip>
            <div className="fa-anat-chips">
              {APEX_CODES.map((code: ApexCode) => {
                const v = facet?.values.find(x => x.code === code);
                const n = v?.count ?? 0;
                const pressed = on.includes(code);
                return (
                  <TermTip key={code} term={`apex_${code}`} extra={v?.beta ? t('anat.beta.note') : t('anat.count.tip', { n })}>
                    <button type="button" className="fa-anat-chip" data-testid={`anat-${trait}-${code}`} aria-pressed={pressed} data-beta={v?.beta || undefined}
                      aria-disabled={(n === 0 && !pressed) || undefined} aria-label={t('anat.chip.aria', { trait: termName(trait), code: termName(`apex_${code}`), n })}
                      onClick={() => { if (n > 0 || pressed) set(trait, code, !pressed); }}>
                      <ApexGlyph trait={trait} code={code} />
                      <span className="fa-anat-n">{formatNumber(n)}</span>
                      {v?.beta && <i className="fa-anat-beta" aria-hidden="true">β</i>}
                    </button>
                  </TermTip>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
