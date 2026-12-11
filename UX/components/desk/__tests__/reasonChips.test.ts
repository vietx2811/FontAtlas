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
    expect(reasonChips([w('serif_vs_sans')], { viMissing: 0 }).at(-1)).toMatchObject({ code: 'vi_ok', text: '✓ VI', bad: false });
    expect(reasonChips([w('serif_vs_sans')], { viMissing: 3 }).at(-1)).toMatchObject({ code: 'missing_vietnamese', text: 'VI −3', bad: true });
  });
  it('shows an axis chip only with a real number (Δx-height 6%, Δweight 300); never a bare label', () => {
    const num = (code: string, v: string) => ({ code, params: [{ key: 'delta', value: v }] });
    const c = reasonChips([num('x_height_ok', '6'), num('weight_contrast', '300')], { viMissing: 0 });
    expect(c.slice(0, 2).map(x => x.text)).toEqual(['Δx-height 6%', 'Δ\u0110\u1ed9 \u0111\u1eadm 300']);
  });
  it('drops codes with no icon rule instead of showing raw codes', () => {
    expect(reasonChips([w('totally_unknown')], { viMissing: 0 }).map(x => x.code)).toEqual(['vi_ok']);
  });
});
