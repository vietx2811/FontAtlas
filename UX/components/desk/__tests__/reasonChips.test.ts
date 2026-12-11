import { describe, expect, it } from 'vitest';
import { reasonChips } from '../reasonChips';

const w = (code: string) => ({ code, params: [] });

describe('reasonChips', () => {
  it('turns reason codes into icon + short label, matches before warnings, deduped, capped', () => {
    const c = reasonChips([w('serif_vs_sans'), w('x_height_ok'), w('weight_contrast'), w('same_era'), w('pair_clash')], { viMissing: 0 });
    expect(c.map(x => x.icon)).toEqual(['pair', 'clock', 'check']); // x-height/weight không có số thật → ẩn
    expect(c[0].text).toBe('Serif + Sans');
    expect(c.every(x => x.tip.length > 0)).toBe(true);
  });
  it('adds a VI ok chip when nothing is missing and a count chip (bad) when characters are missing', () => {
    expect(reasonChips([w('serif_vs_sans')], { viMissing: 0 }).at(-1)).toMatchObject({ code: 'vi_ok', text: 'VI', bad: false });
    expect(reasonChips([w('serif_vs_sans')], { viMissing: 3 }).at(-1)).toMatchObject({ code: 'missing_vietnamese', text: 'VI −3', bad: true });
  });
  it('shows an axis chip only with a real number (Δx-height 6%, Δweight 300); never a bare label', () => {
    const num = (code: string, v: number) => ({ code, params: [{ key: 'delta', value: v }] });
    const c = reasonChips([num('x_height_ok', 6), num('weight_contrast', 300)], { viMissing: 0 });
    expect(c.slice(0, 2).map(x => x.text)).toEqual(['Δx-height 6%', 'Δ\u0110\u1ed9 \u0111\u1eadm 300']);
  });
  it('drops codes with no icon rule instead of showing raw codes', () => {
    expect(reasonChips([w('totally_unknown')], { viMissing: 0 }).map(x => x.code)).toEqual(['vi_ok']);
  });
});

import { basisChips } from '../reasonChips';
describe('basisChips', () => {
  it('shows only meaningful measured chips: Serif+Sans, Δx-height %, Δweight units, VI; drops unknown codes', () => {
    const c = basisChips([
      { code: 'serif_vs_sans', value: 1, unit: 'bool' }, { code: 'x_height_delta', value: 6.2, unit: 'pct' },
      { code: 'weight_delta', value: 300, unit: 'units' }, { code: 'vi_coverage', value: 0, unit: 'count' }, { code: 'mystery', value: 1, unit: 'bool' },
    ]);
    expect(c.map(x => x.text)).toEqual(['Serif + Sans', 'Δx-height 6.2%', 'ΔĐộ đậm 300', 'VI']);
    expect(basisChips([{ code: 'vi_coverage', value: 3, unit: 'count' }])[0]).toMatchObject({ text: 'VI −3', bad: true });
    expect(basisChips([{ code: 'serif_vs_sans', value: 0, unit: 'bool' }])).toEqual([]);
  });
});
