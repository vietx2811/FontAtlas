import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// jsdom không dàn trang: kiểm hợp đồng CSS — các điều khiển nằm trong dải góc trên (padding-top của thẻ), không chạm hàng tên/chữ mẫu.
const css = readFileSync(resolve(process.cwd(), 'components/desk/desk.css'), 'utf8');
/** Giá trị thuộc tính cuối cùng (thắng theo thứ tự) trong các luật có selector chứa `sel`. */
const last = (sel: string, prop: string): string | null => {
  let v: string | null = null;
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!m[1].includes(sel)) continue;
    const d = m[2].match(new RegExp(`(?:^|;|\\s)${prop}:\\s*([^;]+)`));
    if (d) v = d[1].trim();
  }
  return v;
};
const px = (v: string | null): number => (v === 'auto' || v === null ? NaN : parseFloat(v));

describe('góc thẻ ứng viên: tick / sao / "!" không đè tên và chữ mẫu', () => {
  const strip = px(last('.fa-tray ul.fa-desk-cands > li:not(.fa-tech-group)', 'padding')?.split(/\s+/)[0] ?? null);
  it('the top strip is reserved by the card padding', () => { expect(strip).toBeGreaterThanOrEqual(20); });
  it('tick sits in the top strip (top set, bottom auto, 18px box fits)', () => {
    expect(last('> .fa-desk-cand-tick', 'bottom')).toBe('auto');
    expect(px(last('> .fa-desk-cand-tick', 'top')) + 18).toBeLessThanOrEqual(strip + 2);
  });
  it('pin and "!" sit in the top strip, on the right', () => {
    expect(last('.fa-desk-cand-pin', 'bottom')).toBe('auto');
    expect(px(last('.fa-desk-cand-pin', 'top')) + 24).toBeLessThanOrEqual(strip + 4);
    expect(last('> .fa-desk-cand-warn', 'bottom')).toBe('auto');
    expect(px(last('> .fa-desk-cand-warn', 'top')) + 14).toBeLessThanOrEqual(strip + 2);
  });
  it('the name keeps the full card width (no side inset for tick/pin)', () => {
    expect(last('.fa-desk-cand-name', 'left')).toBe('12px'); expect(last('.fa-desk-cand-name', 'right')).toBe('12px');
  });
});
