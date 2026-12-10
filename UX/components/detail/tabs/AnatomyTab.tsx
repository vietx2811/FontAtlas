import type { CSSProperties } from 'react';
import type { Api, AxisReadingDto, FaceDetailDto } from '../../../api';
import { TraitCell, TraitSkeleton, useFaceAnatomy } from './AnatomyTraits';
import { ANATOMY_GROUPS, LEGACY_OF, OTHER_GROUP } from './anatomyGroups';
import './anatomyTraits.css';
import { t } from '../../../i18n';
import { useGuides } from '../../ui/inkLines';
import { AxisIcon } from './axisIcons';
import { TermTip, termKey, termName } from '../../ui/terms';

import { AXIS_META, numberText, unitText } from './measurements';
import { Tooltip } from '../../ui/Tooltip';
import { NoteMark } from '../../ui/noteMark';
export { AXIS_META } from './measurements';

const categoryText = (key: string, value: string): string | undefined => ({
  a_storeys: { '1': t('anat.a1'), '2': t('anat.a2') }, g_storeys: { '1': t('anat.g1'), '2': t('anat.g2') },
  serif_foot: { sans: t('anat.sf.sans'), serif: t('anat.sf.serif'), uncertain: t('anat.sf.uncertain') },
} as Record<string, Record<string, string>>)[key]?.[value];
const reasonText = (r: string): string | undefined => ({
  no_latin_lowercase: t('anat.r.no_latin_lowercase'), not_applicable: t('anat.r.not_applicable'), missing_glyph: t('anat.r.missing_glyph'), no_outlines: t('anat.r.no_outlines'), low_contrast: t('anat.r.low_contrast'), degenerate: t('anat.r.degenerate'),
} as Record<string, string>)[r];

export function percentileWord(p: number): string {
  return p < .2 ? t('anat.p.vlow') : p < .4 ? t('anat.p.low') : p < .6 ? t('anat.p.mid') : p < .8 ? t('anat.p.high') : t('anat.p.vhigh');
}

export type GuideLine = { id: 'cap' | 'x' | 'baseline'; y: number };
/** Đường dẫn của glyph Hxg: chỉ vẽ đường có số đo thật (không đoán). `size` = cỡ chữ SVG, `baseline` = toạ độ y của đường nền. */
export function glyphLines(axes: AxisReadingDto[], size: number, baseline: number): GuideLine[] {
  const v = (key: string) => { const a = axes.find(x => x.key === key); return a && a.quality !== 'failed' && typeof a.rawValue === 'number' && Number.isFinite(a.rawValue) ? a.rawValue : null; };
  const out: GuideLine[] = [];
  const cap = v('cap_height_em'); const x = v('x_height_em');
  if (cap !== null) out.push({ id: 'cap', y: baseline - cap * size });
  if (x !== null) out.push({ id: 'x', y: baseline - x * size });
  out.push({ id: 'baseline', y: baseline });
  return out;
}
const lineLabel = (id: 'cap' | 'x' | 'baseline'): string => (id === 'baseline' ? t('anat.line.base') : id);

function AxisRow({ a }: { a: AxisReadingDto }): React.JSX.Element {
  const meta = AXIS_META[a.key] ?? { label: a.key };
  const failed = a.quality === 'failed';
  const na = failed && a.reason === 'not_applicable'; // không phải lỗi đo: đặc trưng vô nghĩa với kiểu chữ này
  const numeric = !failed && !['a_storeys', 'g_storeys'].includes(a.key) && a.rawValue !== null && Number.isFinite(a.rawValue);
  const category = categoryText(a.key, String(a.value));
  const estimated = a.quality === 'estimated';
  const missing = !numeric && !category;
  const noRaw = a.key === 'serif_foot' && !numeric && !failed;
  const pct = !failed && !missing && a.percentile !== null ? `P${Math.round(a.percentile * 100)} · ${percentileWord(a.percentile)}` : null;
  const noteText = failed ? reasonText(a.reason ?? '') ?? a.reason ?? t('anat.reasonUnknown')
    : [missing ? t('anat.noData') : noRaw ? t('anat.noRaw') : estimated ? t('anat.estimated') : category && numeric ? category : null, pct && `${pct} (${t('anat.percentileTip')})`].filter(Boolean).join(' · ');
  return (
    <Tooltip label={[a.method, a.rawValue === null ? null : t('anat.rawValue', { v: a.rawValue })].filter(Boolean).join(' · ')}>
    <li className="fa-axis" data-testid="axis-row" data-axis={a.key} data-quality={a.quality}>
      <span className="fa-axis-ico"><AxisIcon name={a.key} /></span>
      <TermTip term={a.key}><span className="fa-axis-name" data-term={termKey(a.key)}>{meta.label}</span></TermTip>
      <span className="fa-axis-value">{na ? t('anat.notApplicable') : failed ? t('anat.failed') : numeric ? <>{numberText(a.rawValue!, a.unit)} <small>{unitText(a.unit)}</small></> : category ?? t('anat.unmeasured')}</span>
      {noteText && <NoteMark inline kind={failed && !na ? 'warn' : 'info'} text={noteText} />}
    </li>
    </Tooltip>
  );
}

const axisEm = (axes: AxisReadingDto[], key: string): number | null => { const a = axes.find(x => x.key === key); return a && a.quality !== 'failed' && typeof a.rawValue === 'number' && Number.isFinite(a.rawValue) ? a.rawValue : null; };

/** Đường kẻ theo mực thật của chữ đang vẽ (không theo số analyzer); chỉ vẽ đường nào đo được. Baseline luôn là nền của chữ. */
export function guideLinesFrom(g: { cap: number | null; x: number | null }, size: number, baseline: number): GuideLine[] {
  const out: GuideLine[] = [];
  if (g.cap !== null) out.push({ id: 'cap', y: baseline - g.cap * size });
  if (g.x !== null) out.push({ id: 'x', y: baseline - g.x * size });
  out.push({ id: 'baseline', y: baseline });
  return out;
}
const f3 = (v: number | null) => (v === null ? '—' : numberText(v, 'em'));

/** Hxg vẽ bằng ĐÚNG face đã đo (family của face đó, không weight/italic của style chọn, không tổng hợp đậm/nghiêng). */
export const hxgStyle = (family: string | null): CSSProperties => ({
  fontFamily: family ? `"${family}"` : undefined, fontWeight: 'normal', fontStyle: 'normal', fontSynthesis: 'none', fontVariationSettings: 'normal', opacity: family ? 1 : 0.3,
});

/** 6 nhóm, mỗi nhóm một lưới: số đo (pipeline cũ) và hình dạng (anatomy2) cùng chỗ. a/g storeys chỉ hiện MỘT nguồn: anatomy2 khi đã có, chưa có thì số đo cũ. */
function AnatomyGroups({ detail, api }: { detail: FaceDetailDto; api?: Api }): React.JSX.Element {
  const data = useFaceAnatomy(api, { hashHex: detail.row.hashHex, faceIndex: detail.row.faceIndex });
  const known = new Set(ANATOMY_GROUPS.flatMap(g => g.axes));
  const strays = detail.axes.filter(a => !known.has(a.key));
  const groups = strays.length ? [...ANATOMY_GROUPS, { ...OTHER_GROUP, axes: strays.map(a => a.key) }] : ANATOMY_GROUPS;
  const state = (id: string) => data?.traits.find(x => x.traitId === id);
  const hasV2 = (id: string) => { const x = state(id); return !!x && x.state !== 'pending'; };
  return (
    <div className="fa-groups" data-testid="anat-groups">
      {data?.measuring && <p className="fa-groups-wait" role="status" data-testid="traits-measuring"><span className="fa-groups-spin" aria-hidden="true" />{t('anat.traits.measuring')}</p>}
      {groups.map(g => {
        const axes = detail.axes.filter(a => g.axes.includes(a.key) && !(LEGACY_OF[a.key] && hasV2(LEGACY_OF[a.key])));
        let k = 0;
        const traits = data ? g.traits.flatMap(id => {
          const x = state(id);
          if (!x) return [];
          if (x.state === 'pending') return axes.some(a => LEGACY_OF[a.key] === id) ? [] : [<TraitSkeleton key={id} traitId={id} k={k++} />];
          return [<TraitCell key={id} x={x} />];
        }) : [];
        if (!axes.length && !traits.length) return null;
        return (
          <section className="fa-group" key={g.id} data-testid={`group-${g.id}`} data-group={g.id} aria-label={termName(g.term)}>
            <h3 className="fa-group-h"><TermTip term={g.term}><span tabIndex={0}>{termName(g.term)}</span></TermTip></h3>
            <ul className="fa-group-grid">{axes.map(a => <AxisRow key={a.key} a={a} />)}{traits}</ul>
          </section>
        );
      })}
    </div>
  );
}

export function AnatomyTab({ detail, family, api }: { detail: FaceDetailDto; family: string | null; api?: Api }): React.JSX.Element {
  const SIZE = 100; const BASE = 112;
  const analyzer = { cap: axisEm(detail.axes, 'cap_height_em'), x: axisEm(detail.axes, 'x_height_em') };
  const g = useGuides(family, analyzer, detail.row.faceIndex);
  const lines = g.status === 'ok' || g.status === 'mismatch' ? guideLinesFrom(g, SIZE, BASE) : [];
  return (
    <>
      <div className="fa-note-host fa-hxg-host">
      <svg className="fa-hxg" role="img" aria-label={t('anat.hxgAria')} viewBox="0 0 300 150" width="100%" data-guides={g.status}>
        {lines.map(l => (
          <g key={l.id}>
            <line data-testid="guide-line" data-line={l.id} x1="6" x2="294" y1={l.y} y2={l.y} stroke="var(--accent)" strokeWidth="0.8" strokeDasharray={l.id === 'baseline' ? undefined : '3 3'} />
            <text x="294" y={l.y - 3} textAnchor="end" fontSize="8" fill="var(--muted)" fontFamily="var(--font-ui)">{lineLabel(l.id)}</text>
          </g>
        ))}
        <text data-testid="hxg-text" x="14" y={BASE} fontSize={SIZE} fill="var(--fg)" style={hxgStyle(family)}>Hxg</text>
      </svg>
      {g.status === 'unavailable' && <NoteMark testId="guides-note" text={t('anat.guides.unavailable')} kind="info" />}
      {g.status === 'mismatch' && <NoteMark testId="guides-note" text={`${t('anat.guides.mismatch')} — ${t('anat.guides.mismatchTip', { capA: f3(g.analyzer.cap), xA: f3(g.analyzer.x), capI: f3(g.ink.cap), xI: f3(g.ink.x) })}`} />}
      </div>
      <AnatomyGroups detail={detail} api={api} />
    </>
  );
}
