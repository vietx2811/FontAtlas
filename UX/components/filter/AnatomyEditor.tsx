import { useEffect, useMemo, useState } from 'react';
import type { Api, AnatomyFacetDto, AnatomyFilterDto } from '../../api';
import { formatNumber, t } from '../../i18n';
import { useUiStore } from '../../store/ui';
import { useScanStore } from '../../store/scan';
import { TermTip, termName } from '../ui/terms';
import { ANATOMY_ORDER, AnatomyGlyph, anatomyCodes, anatomyTerm } from './anatomyTraits';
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

/** Đang đo lại thì đọc lại số sau mỗi khoảng này. */
const REMEASURE_POLL_MS = 4000;
/** `pending` (nếu backend gửi) = face còn chờ đo; chưa có thì coi là đang đo khi đặc trưng chưa face nào ra giá trị. */
type Facet = AnatomyFacetDto & { pending?: number };
const waiting = (f: Facet): number => f.pending ?? (f.values.every(v => v.count === 0) ? f.unknown : 0);

/** Bộ lọc Anatomy: mỗi đặc trưng đã ship một dòng chip (glyph + số font); Beta lấy từ backend. */
export function AnatomyEditor({ api, query }: { api: Api; query: Parameters<Api['anatomyFacets']>[0] }): React.JSX.Element {
  const selected = useUiStore(s => s.filters.anatomy) ?? [];
  const version = useScanStore(s => s.version);
  const [facets, setFacets] = useState<Facet[]>([]);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const q = useMemo(() => { const { anatomy: _a, ...rest } = query ?? {}; return rest; }, [query]);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => { api.anatomyFacets(q).then(f => { if (alive) { setFacets(f); setFailed(false); } }, () => { if (alive) { setFacets([]); setFailed(true); } }); }, HISTOGRAM_DEBOUNCE_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [api, q, version, tick]);
  const left = Math.max(0, ...facets.map(waiting));
  useEffect(() => {
    if (!left) return;
    const timer = setTimeout(() => setTick(n => n + 1), REMEASURE_POLL_MS);
    return () => clearTimeout(timer);
  }, [left, facets]);
  const set = (traitId: string, code: string, on: boolean) => {
    const filters = useUiStore.getState().filters;
    const anatomy = toggleAnatomy(filters.anatomy ?? [], traitId, code, on);
    const { anatomy: _, ...rest } = filters;
    useUiStore.getState().setFilters(anatomy.length ? { ...rest, anatomy } : rest);
  };
  return (
    <div className="fa-anat" role="group" aria-label={termName('anatomy')} data-testid="anatomy-editor">
      {failed && <p className="fa-fb-err" role="alert">{t('adv.error', { msg: '' })}</p>}
      {left > 0 && <p className="fa-anat-wait" role="status" data-testid="anat-measuring">{t('anat.measuring', { n: formatNumber(left) })}</p>}
      {ANATOMY_ORDER.map(trait => {
        const facet = facets.find(f => f.traitId === trait);
        const on = selected.find(a => a.traitId === trait)?.codes ?? [];
        const unmeasured = !!facet && waiting(facet) > 0 && facet.values.every(v => v.count === 0);
        return (
          <div className="fa-anat-row" key={trait} role="group" aria-label={termName(trait)} data-testid={`anat-row-${trait}`}>
            <TermTip term={trait}><span className="fa-anat-name" tabIndex={0}>{termName(trait)}</span></TermTip>
            <div className="fa-anat-chips">
              {anatomyCodes(trait).map(code => {
                const v = facet?.values.find(x => x.code === code);
                const n = v?.count ?? 0;
                const pressed = on.includes(code);
                const term = anatomyTerm(trait, code);
                return (
                  <TermTip key={code} term={term} extra={v?.beta ? t('anat.beta.note') : unmeasured ? t('anat.measuring.tip') : t('anat.count.tip', { n })}>
                    <button type="button" className="fa-anat-chip" data-testid={`anat-${trait}-${code}`} aria-pressed={pressed} data-beta={v?.beta || undefined}
                      aria-disabled={(n === 0 && !pressed) || undefined} aria-label={t('anat.chip.aria', { trait: termName(trait), code: termName(term), n })}
                      onClick={() => { if (n > 0 || pressed) set(trait, code, !pressed); }}>
                      <AnatomyGlyph trait={trait} code={code} />
                      <span className="fa-anat-n">{unmeasured ? '…' : formatNumber(n)}</span>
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
