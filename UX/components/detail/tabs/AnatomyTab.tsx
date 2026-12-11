import { useEffect, useState, type CSSProperties } from 'react';
import type { Api, AxisReadingDto, FaceDetailDto } from '../../../api';
import type { FaceTraitDto } from '../../../api/anatomyTypes';
import { TraitCell, TraitSkeleton, useFaceAnatomy } from './AnatomyTraits';
import { ANATOMY_GROUPS, LEGACY_OF, OTHER_GROUP } from './anatomyGroups';
import './anatomyTraits.css';
import { useUiStore } from '../../../store/ui';
import { t, formatNumber, formatDecimal, type I18nKey } from '../../../i18n';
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

/** Sáu số chính hiện sẵn; phần còn lại nằm sau "Xem tất cả". */
/** Đơn vị thực của một dòng: backend thiếu `unit` thì suy từ hậu tố khoá (…_deg = độ), để góc không trôi sang nhóm không đơn vị. */
const unitOf = (a: AxisReadingDto): string | null => a.unit ?? (a.key.endsWith('_deg') ? 'deg' : null);
export const KEY_AXES = ['x_height_em', 'contrast', 'stem', 'width', 'slant_deg', 'darkness'] as const;
/** Nhóm có tiêu đề dịch (VI chữ thường; EN giữ tên thuật ngữ). Nhóm lạ dùng tên thuật ngữ. */
const GROUP_TITLED = new Set(['proportions', 'stroke', 'counters', 'other', 'structure', 'apexes', 'figures']);
const KEY_GROUPS_HIDDEN = new Set(['proportions', 'stroke', 'counters', 'other']);

/** Số font đã đo của từng trục trong thư viện (cho tooltip "so với N font"). Lỗi hoặc không có api → rỗng. */
type AxisStat = { count: number; p33: number | null; p67: number | null };
/** Thấp / Vừa / Cao theo p33 và p67 của thư viện người dùng (v < p33 Thấp, v ≤ p67 Vừa, còn lại Cao). Thiếu ngưỡng hoặc thư viện < 30 font → null (không so với bảng tham chiếu Google Fonts). */
export const MIN_LIBRARY_N = 30;
export function levelFromQuantiles(v: number, s: AxisStat | undefined): 'low' | 'mid' | 'high' | null {
  if (!s || s.count < MIN_LIBRARY_N || s.p33 === null || s.p67 === null || !Number.isFinite(v)) return null;
  return v < s.p33 ? 'low' : v <= s.p67 ? 'mid' : 'high';
}
function useAxisCounts(api: Api | undefined): Record<string, AxisStat> {
  const [counts, setCounts] = useState<Record<string, AxisStat>>({});
  const gridRev = useUiStore(st => st.gridRev); // thư viện đổi → nạp lại; còn lại gọi một lần
  useEffect(() => {
    let alive = true;
    api?.axisStats?.()?.then(list => { if (alive) setCounts(Object.fromEntries(list.map(s => [s.axis, { count: s.count, p33: s.p33 ?? null, p67: s.p67 ?? null }]))); }).catch(() => {});
    return () => { alive = false; };
  }, [api, gridRev]);
  return counts;
}

function KeyMetrics({ axes, counts }: { axes: AxisReadingDto[]; counts: Record<string, AxisStat> }): React.JSX.Element | null {
  const cells = KEY_AXES.flatMap(k => { const a = axes.find(x => x.key === k); return a ? [a] : []; });
  if (!cells.length) return null;
  return (
    <ul className="fa-keys" data-testid="anat-keys" aria-label={t('anat.keys.aria')}>
      {cells.map(a => {
        const ok = a.quality !== 'failed' && a.rawValue !== null && Number.isFinite(a.rawValue);
        const st = counts[a.key];
        const lvl = ok ? levelFromQuantiles(a.rawValue!, st) : null;
        const n = st?.count;
        return (
          <li key={a.key} className="fa-key" data-testid="key-metric" data-axis={a.key}>
            <span className="fa-key-name"><AxisIcon name={a.key} /><TermTip term={a.key}><span data-term={termKey(a.key)}>{AXIS_META[a.key]?.label ?? a.key}</span></TermTip></span>
            <span className="fa-key-value">{ok ? <>{formatDecimal(a.rawValue!, unitOf(a) === 'deg' ? 1 : 2)} <small>{unitText(unitOf(a))}</small></> : t('anat.unmeasured')}</span>
            {lvl && <Tooltip label={n ? t('anat.lvl.tip', { n: formatNumber(n) }) : t('anat.lvl.tipNoN')}><span className="fa-key-lvl" data-testid="key-level" data-level={lvl}>{t(`anat.lvl.${lvl}`)}</span></Tooltip>}
          </li>
        );
      })}
    </ul>
  );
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

function AxisRow({ a, quiet = false, table = false, showUnit = true }: { a: AxisReadingDto; quiet?: boolean; /** Bảng mở rộng: 2 chữ số thập phân, đơn vị ở tiêu đề nhóm. */ table?: boolean; showUnit?: boolean }): React.JSX.Element {
  const meta = AXIS_META[a.key] ?? { label: a.key };
  const failed = a.quality === 'failed';
  const na = failed && a.reason === 'not_applicable'; // không phải lỗi đo: đặc trưng vô nghĩa với kiểu chữ này
  const numeric = !failed && !['a_storeys', 'g_storeys'].includes(a.key) && a.rawValue !== null && Number.isFinite(a.rawValue);
  const category = categoryText(a.key, String(a.value));
  const estimated = a.quality === 'estimated';
  const missing = !numeric && !category;
  const noRaw = a.key === 'serif_foot' && !numeric && !failed;
  const pct = !failed && !missing && a.percentile !== null ? `P${Math.round(a.percentile * 100)} · ${percentileWord(a.percentile)}` : null;
  // "!" chỉ cho ô có vấn đề riêng (không đo được, không áp dụng, thiếu dữ liệu, không có số gốc, ước lượng khác cả nhóm). Phân vị/phân loại nằm trong tooltip khi rê, không phải dấu "!".
  const noteText = failed ? reasonText(a.reason ?? '') ?? a.reason ?? t('anat.reasonUnknown')
    : missing ? t('anat.noData') : noRaw ? t('anat.noRaw') : estimated && !quiet ? t('anat.estimated') : '';
  const tipText = [a.method, a.rawValue === null ? null : t('anat.rawValue', { v: a.rawValue }), category && numeric ? category : null, pct && `${pct} (${t('anat.percentileTip')})`].filter(Boolean).join(' · ');
  return (
    <Tooltip label={tipText}>
    <li className="fa-axis" data-testid="axis-row" data-axis={a.key} data-quality={a.quality}>
      <span className="fa-axis-ico"><AxisIcon name={a.key} /></span>
      <TermTip term={a.key}><span className="fa-axis-name" data-term={termKey(a.key)}>{meta.label}</span></TermTip>
      <span className="fa-axis-value">{na ? t('anat.notApplicable') : failed ? t('anat.failed') : numeric ? <>{table ? formatDecimal(a.rawValue!, unitOf(a) === 'deg' ? 1 : 2) : numberText(a.rawValue!, unitOf(a))}{(!table || showUnit) && <> <small>{unitText(unitOf(a))}</small></>}</> : category ?? t('anat.unmeasured')}</span>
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

/** Mã glyph của a/g storeys cũ: 1 → single, 2 → double; không đọc được thì giữ ô số đo cũ. */
const legacyCode = (a: AxisReadingDto): 'single' | 'double' | null => (a.quality === 'failed' ? null : String(a.value) === '1' ? 'single' : String(a.value) === '2' ? 'double' : null);

/** 6 nhóm, mỗi nhóm một lưới: số đo (pipeline cũ) và hình dạng (anatomy2) cùng chỗ. a/g storeys chỉ hiện MỘT nguồn: anatomy2 khi đã có, chưa có thì số đo cũ. */
function AnatomyGroups({ detail, api }: { detail: FaceDetailDto; api?: Api }): React.JSX.Element {
  const data = useFaceAnatomy(api, { hashHex: detail.row.hashHex, faceIndex: detail.row.faceIndex });
  const counts = useAxisCounts(api);
  const [showAll, setShowAll] = useState(false);
  const known = new Set(ANATOMY_GROUPS.flatMap(g => g.axes));
  const strays = detail.axes.filter(a => !known.has(a.key));
  const groups = strays.length ? [...ANATOMY_GROUPS, { ...OTHER_GROUP, axes: strays.map(a => a.key) }] : ANATOMY_GROUPS;
  const state = (id: string) => data?.traits.find(x => x.traitId === id);
  const hasV2 = (id: string) => { const x = state(id); return !!x && x.state !== 'pending'; };
  return (
    <div className="fa-groups" data-testid="anat-groups">
      <KeyMetrics axes={detail.axes} counts={counts} />
      {data?.measuring && <p className="fa-groups-wait" role="status" data-testid="traits-measuring"><span className="fa-groups-spin" aria-hidden="true" />{t('anat.traits.measuring')}</p>}
      {groups.map(g => {
        if (!showAll && KEY_GROUPS_HIDDEN.has(g.id)) return null;
        const inGroup = detail.axes.filter(a => g.axes.includes(a.key) && !(LEGACY_OF[a.key] && hasV2(LEGACY_OF[a.key])));
        // a/g storeys cũ (đo được 1/2) vẽ cùng glyph + thuật ngữ như ô anatomy2, để nhóm Letter structure đồng nhất.
        const legacyCells = inGroup.flatMap(a => { const c = LEGACY_OF[a.key] && legacyCode(a); return c ? [<TraitCell key={`l-${a.key}`} x={{ traitId: LEGACY_OF[a.key], code: c, state: 'measured', beta: false }} />] : []; });
        const axes = inGroup.filter(a => !(LEGACY_OF[a.key] && legacyCode(a)));
        // Cả nhóm ước lượng / beta thì chỉ một "!" ở tiêu đề nhóm; ô lệch khỏi nhóm giữ "!" riêng.
        const nums = axes.filter(a => a.quality !== 'failed');
        const groupEstimated = nums.length >= 2 && nums.every(a => a.quality === 'estimated');
        const live = data ? g.traits.map(state).filter((x): x is FaceTraitDto => !!x && x.state === 'measured') : [];
        const groupBeta = live.length >= 2 && live.every(x => x.beta);
        let k = 0;
        const traits = data ? g.traits.flatMap(id => {
          // 02: face chưa đo thì traits rỗng + measuring → skeleton cho mọi ô của nhóm.
          const x = state(id) ?? (data.measuring ? { traitId: id, code: null, state: 'pending' as const, beta: false } : undefined);
          if (!x) return [];
          if (x.state === 'pending') return inGroup.some(a => LEGACY_OF[a.key] === id) ? [] : [<TraitSkeleton key={id} traitId={id} k={k++} />];
          return [<TraitCell key={id} x={x} quiet={groupBeta} />];
        }) : [];
        if (!axes.length && !traits.length && !legacyCells.length) return null;
        // Bảng mở rộng: một đơn vị chung của nhóm nằm ở tiêu đề; nhiều đơn vị thì mỗi hàng giữ đơn vị riêng.
        const table = KEY_GROUPS_HIDDEN.has(g.id);
        // Mỗi đơn vị một khối (đơn vị ở tiêu đề khối); nhóm chỉ có một đơn vị thì đơn vị nằm ngay tiêu đề nhóm.
        const blocks = new Map<string, AxisReadingDto[]>();
        if (table) for (const a of axes) { const u = unitOf(a) ?? ''; blocks.set(u, [...(blocks.get(u) ?? []), a]); }
        const groupUnit = table && blocks.size === 1 ? unitText([...blocks.keys()][0] || null) : '';
        const title = GROUP_TITLED.has(g.id) ? t(`anat.grp.${g.id}` as I18nKey) : termName(g.term);
        const rowsOf = (list: AxisReadingDto[], hideUnit: boolean) => list.map(a => <AxisRow key={a.key} a={a} quiet={groupEstimated} table showUnit={!hideUnit} />);
        return (
          <section className="fa-group" key={g.id} data-testid={`group-${g.id}`} data-group={g.id} aria-label={title}>
            <h3 className="fa-group-h"><TermTip term={g.term}><span tabIndex={0}>{title}</span></TermTip>
              {groupUnit && <small className="fa-group-unit" data-testid={`unit-${g.id}`}>{groupUnit}</small>}
              {(groupEstimated || groupBeta) && <NoteMark inline kind="info" testId={`group-note-${g.id}`} text={groupBeta ? t('anat.beta.note') : t('anat.estimated')} />}</h3>
            {table && blocks.size > 1
              ? [...blocks].map(([u, list]) => (
                <div className="fa-unit-block" key={u || '-'}>
                  {u && <small className="fa-unit-h fa-group-unit" data-testid={`unit-${g.id}-${u}`}>{unitText(u)}</small>}
                  <ul className="fa-group-table">{rowsOf(list, !!u)}</ul>
                </div>))
              : <ul className={table ? 'fa-group-table' : 'fa-group-grid'}>{legacyCells}{table ? rowsOf(axes, !!groupUnit) : axes.map(a => <AxisRow key={a.key} a={a} quiet={groupEstimated} />)}{traits}</ul>}
          </section>
        );
      })}
      <button type="button" className="fa-showall" data-testid="anat-showall" aria-expanded={showAll} onClick={() => setShowAll(v => !v)}>
        {showAll ? t('anat.showLess') : t('anat.showAll', { n: detail.axes.length })}
      </button>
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
