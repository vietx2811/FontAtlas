import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '../../../i18n';
import { signalReason, topSignals } from '../classSignals';

const sig = (key: string | undefined, args: number[] | undefined, detail = 'serif_foot 1.00 < 1,2', weight = 1) => ({ source: 'measure', detail, vote: 'sans', weight, key, args });

describe('signalReason', () => {
  afterEach(() => setLocale('vi'));
  it('translates by key with locale-correct numbers and no variable names', () => {
    setLocale('vi');
    expect(signalReason(sig('contrast_high', [4.89]))).toBe('Nét dày mỏng chênh lệch rõ (4,9×)');
    setLocale('en');
    expect(signalReason(sig('contrast_high', [4.89]))).toBe('Strong thick–thin contrast (4.9×)');
    expect(signalReason(sig('foot_low', [1.0]))).not.toMatch(/serif_foot|1,2|1\.00/);
  });
  it('rounds angles and percentages', () => {
    setLocale('en');
    expect(signalReason(sig('slant', [12.4]))).toBe('Slanted 12°');
    expect(signalReason(sig('connect_high', [83.6]))).toBe('84% of a–z letters join up');
  });
  it('falls back to detail without a key or with an unknown key', () => {
    expect(signalReason(sig(undefined, undefined, 'panose 3'))).toBe('panose 3');
    expect(signalReason(sig('brand_new_key', [1], 'raw'))).toBe('raw');
  });
});

describe('topSignals', () => {
  it('keeps the 3 strongest', () => {
    const r = topSignals([sig('a', [], 'a', 0.2), sig('b', [], 'b', 2), sig('c', [], 'c', 1), sig('d', [], 'd', 1.5)]);
    expect(r.map(s => s.detail)).toEqual(['b', 'd', 'c']);
  });
});
