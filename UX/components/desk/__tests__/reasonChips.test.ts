import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '../../../i18n';
import { basisChips, reasonChips } from '../reasonChips';

describe('reasonChips', () => {
  afterEach(() => setLocale('vi'));
  it('maps codes to icon + number + localized label', () => {
    setLocale('en');
    const [a, b, c] = reasonChips([
      { code: 'xheight_mismatch', params: [{ key: 'delta', value: 0.104 }] },
      { code: 'weight_contrast', params: [{ key: 'delta', value: 300 }] },
      { code: 'serif_vs_sans', params: [] },
    ]);
    expect(a).toMatchObject({ icon: 'sliders', value: '10%' });
    expect(b).toMatchObject({ icon: 'compare', value: '300' });
    expect(c).toMatchObject({ icon: 'pair', value: undefined });
  });
  it('keeps unknown codes as an info chip with the raw code', () => {
    expect(reasonChips([{ code: 'brand_new_code', params: [] }])[0]).toMatchObject({ icon: 'info', text: 'brand_new_code', code: 'brand_new_code' });
  });
  it('formats counts by locale', () => {
    setLocale('vi');
    expect(reasonChips([{ code: 'missing_vietnamese', params: [{ key: 'count', value: 1234 }] }])[0].value).toBe('1.234');
  });
});

describe('basisChips', () => {
  afterEach(() => setLocale('vi'));
  it('renders measured basis reasons with their units', () => {
    setLocale('en');
    const r = basisChips([{ code: 'x_height_delta', value: 4.3, unit: 'pct' }, { code: 'weight_delta', value: 300, unit: 'units' }, { code: 'serif_vs_sans', value: 1, unit: 'bool' }, { code: 'vi_coverage', value: 0, unit: 'count' }]);
    expect(r.map(x => x.value)).toEqual(['4.3%', '300', undefined, '0']);
    expect(r[0]).toMatchObject({ icon: 'sliders', text: 'x-height difference' });
    expect(r[3].icon).toBe('lang');
  });
});
