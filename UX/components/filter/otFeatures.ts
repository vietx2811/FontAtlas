// Tính năng OpenType người dùng chọn được. Tên là thuật ngữ typo (giữ tiếng Anh); mẫu chữ chỉ để gợi hình.
export type OtDef = { tag: string; name: string; sample: string; css?: React.CSSProperties };
const f = (tag: string): React.CSSProperties => ({ fontFeatureSettings: `"${tag}"` });
const BASE: OtDef[] = [
  { tag: 'liga', name: 'Ligatures', sample: 'ﬁ' },
  { tag: 'dlig', name: 'Discretionary ligatures', sample: 'ct', css: f('dlig') },
  { tag: 'calt', name: 'Contextual alternates', sample: '->' },
  { tag: 'salt', name: 'Stylistic alternates', sample: 'a/ɑ' },
  { tag: 'swsh', name: 'Swash', sample: 'Q', css: { fontStyle: 'italic' } },
  { tag: 'smcp', name: 'Small caps', sample: 'Ab', css: { fontVariantCaps: 'small-caps' } },
  { tag: 'c2sc', name: 'Caps to small caps', sample: 'AB', css: { fontVariantCaps: 'all-small-caps' } },
  { tag: 'onum', name: 'Oldstyle figures', sample: '129', css: f('onum') },
  { tag: 'lnum', name: 'Lining figures', sample: '129', css: f('lnum') },
  { tag: 'tnum', name: 'Tabular figures', sample: '1|1' },
  { tag: 'pnum', name: 'Proportional figures', sample: '11' },
  { tag: 'frac', name: 'Fractions', sample: '½' },
  { tag: 'zero', name: 'Slashed zero', sample: '0̸' },
  { tag: 'sups', name: 'Superscript', sample: 'x²' },
  { tag: 'subs', name: 'Subscript', sample: 'x₂' },
  { tag: 'case', name: 'Case-sensitive forms', sample: '(H)' },
  { tag: 'kern', name: 'Kerning', sample: 'AV' },
];
export const OT_FEATURES: OtDef[] = [...BASE, ...Array.from({ length: 20 }, (_, i) => {
  const n = String(i + 1).padStart(2, '0');
  return { tag: `ss${n}`, name: `Stylistic set ${i + 1}`, sample: `ss${i + 1}` };
})];
export const otName = (tag: string): string => OT_FEATURES.find(x => x.tag === tag)?.name ?? tag;
