// Đặc trưng giải phẫu đã ship (khớp `anatomy2::SHIPPED`) ngoài apex: mã, tên ngắn EN, hình 24×24 vẽ bằng currentColor.
import { APEX_CODES, APEX_PATHS, APEX_TRAITS, isApexTrait } from './apex';

type Code = { label: string; term: string; d: string };
const O = 'M7 12a5 7 0 1 0 10 0a5 7 0 1 0-10 0'; // số 0
const CIRCLE = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

const REST: Record<string, Record<string, Omit<Code, 'term'>>> = {
  a_storey: {
    single: { label: 'single', d: 'M17 9V20M17 14.500a5.500 5.500 0 1 0-11 0a5.500 5.500 0 1 0 11 0' },
    double: { label: 'double', d: 'M8 6c2-3 9-3 9 2v13M17 12.500c-4 0-10 0-10 4.500s7 5 10 1' },
  },
  g_storey: {
    single: { label: 'single', d: 'M16 5V18c0 5-7 5-9 2M16 9C14 3 7 4 7 10s7 7 9 1' },
    double: { label: 'double', d: `${CIRCLE(10, 7.5, 4.5)}M14 5l4-2M9 12c-4 3 0 4 5 4s6 6-2 6s-7-4-3-6` },
  },
  dot_shape: {
    round: { label: 'round', d: `${CIRCLE(12, 5, 2.6)}M12 11V21` },
    square: { label: 'square', d: 'M9.500 2.500h5v5h-5zM12 11V21' },
    other: { label: 'other', d: 'M12 1.500L15.500 5L12 8.500L8.500 5zM12 11V21' },
  },
  q_tail: {
    outside: { label: 'outside', d: `${CIRCLE(11, 10, 7)}M14 16.500L19 22` },
    crossing: { label: 'crossing', d: `${CIRCLE(11, 11, 7.5)}M11 14L19 22` },
    detached: { label: 'detached', d: `${CIRCLE(12, 9, 7)}M9 20.500H17` },
  },
  cap_i_bars: {
    yes: { label: 'with bars', d: 'M6 3H18M12 3V21M6 21H18' },
    no: { label: 'no bars', d: 'M12 3V21' },
  },
  m_legs: {
    vertical: { label: 'vertical', d: 'M5 21V3L12 15L19 3V21' },
    splayed: { label: 'splayed', d: 'M3 21L6.500 3L12 15L17.500 3L21 21' },
  },
  figures_default: {
    lining: { label: 'lining', d: 'M2 4H22M2 20H22M5 6l3-2v16M14 4h6l-4 16' },
    oldstyle: { label: 'oldstyle', d: 'M2 9H22M2 17H22M5 11l3-2v8M14 9h6l-4 13' },
  },
  zero_style: {
    plain: { label: 'plain', d: O },
    slashed: { label: 'slashed', d: `${O}M8.500 17L15.500 7` },
    dotted: { label: 'dotted', d: `${O}M12 11.500V12.500` },
  },
  one_flag: {
    flag: { label: 'flag', d: 'M7 8L13 3V21' },
    flag_foot: { label: 'flag + foot', d: 'M7 8L13 3V21M7 21H19' },
    bare: { label: 'bare', d: 'M12 3V21' },
  },
  four_top: {
    open: { label: 'open', d: 'M8 3L5 15H20M16 8V21' },
    closed: { label: 'closed', d: 'M16 21V3L5 15H20' },
  },
  seven_bar: {
    yes: { label: 'barred', d: 'M6 4H18L9 21M8 13H17' },
    no: { label: 'plain', d: 'M6 4H18L9 21' },
  },
};

export const ANATOMY_ORDER: readonly string[] = [...APEX_TRAITS, ...Object.keys(REST)];
/** Khoá thuật ngữ (tên EN + gloss) của một mã. Apex dùng chung 3 thuật ngữ cho cả A/M/V/W. */
export const anatomyTerm = (trait: string, code: string): string => (isApexTrait(trait) ? `apex_${code}` : `${trait}_${code}`);
export const anatomyCodes = (trait: string): readonly string[] => (isApexTrait(trait) ? APEX_CODES : Object.keys(REST[trait] ?? {}));
export const anatomyCodeLabel = (trait: string, code: string): string => (isApexTrait(trait) ? code : REST[trait]?.[code]?.label ?? code);

const PATH_OF_TERM: Record<string, string> = Object.fromEntries(Object.entries(REST).flatMap(([trait, codes]) => Object.entries(codes).map(([code, c]) => [`${trait}_${code}`, c.d])));
export const anatomyPathOfTerm = (term: string): string | undefined => PATH_OF_TERM[term];

export function AnatomyGlyph({ trait, code, size = 22 }: { trait: string; code: string; size?: number }): React.JSX.Element {
  const d = isApexTrait(trait) ? APEX_PATHS[trait][code as (typeof APEX_CODES)[number]] : REST[trait]?.[code]?.d;
  return (
    <svg className="fa-apex-glyph" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}
