import { afterEach, describe, expect, it, vi } from 'vitest';
import { countMissing } from '../missingGlyphs';

// Giả lập canvas: font "Cover" chỉ có chữ a-z; ký tự khác rơi về font dự phòng (độ rộng khác nhau giữa monospace và serif).
function stubCanvas(): void {
  let font = '';
  const ctx = { set font(v: string) { font = v; }, measureText: (ch: string) => ({ width: font.includes('"Cover"') && /[a-z]/.test(ch) ? 7 : font.includes('monospace') ? 10 : 12 }) };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
}

describe('countMissing', () => {
  afterEach(() => vi.restoreAllMocks());
  it('counts distinct characters the font lacks; spaces and a null family are ignored', () => {
    stubCanvas();
    expect(countMissing('abc def', 'Cover')).toBe(0);
    expect(countMissing('abc Привет Привет', 'Cover')).toBe(6);
    expect(countMissing('Привет', null)).toBe(0);
  });
});
