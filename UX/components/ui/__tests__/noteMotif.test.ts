import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const rule = (file: string, selector: string) => {
  const css = readFileSync(resolve(__dirname, file), 'utf8');
  const at = css.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
};

describe('motif "!": vòng viền mảnh, không tô nền đặc (owner chốt 2026-12-07)', () => {
  it.each([['../noteMark.css', '.fa-note'], ['../../main/selectionPill.css', '.fa-narrow-tag b']])('%s %s', (file, selector) => {
    const body = rule(file, selector);
    expect(body).toContain('background: transparent');
    expect(body).toContain('box-shadow: inset 0 0 0 1px');
  });
});

const css = readFileSync(resolve(__dirname, '../../../index.css'), 'utf8');
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const lum = (hex: string) => { const [r, g, b] = rgb(hex).map(v => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
const contrast = (a: string, b: string) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi! + 0.05) / (lo! + 0.05); };
const all = (name: string) => [...css.matchAll(new RegExp(`${name}: (#[0-9A-Fa-f]{6})`, 'g'))].map(m => m[1]!);

describe('màu "!": xám trung tính, đọc được ở cả hai theme (owner 2026-12-08)', () => {
  const notes = all('--note');
  const cards = all('--card');
  it('mỗi khối theme khai một --note, thẻ tương ứng', () => { expect(notes).toHaveLength(3); expect(cards).toHaveLength(3); });
  it.each([0, 1, 2])('khối theme %i', i => {
    const channels = rgb(notes[i]!);
    expect(Math.max(...channels) - Math.min(...channels)).toBeLessThanOrEqual(16);
    expect(contrast(notes[i]!, cards[i]!)).toBeGreaterThanOrEqual(4.5);
  });
  it('vòng "!" không bị làm mờ thêm (giữ đúng tương phản của token)', () => { expect(rule('../noteMark.css', '.fa-note')).not.toMatch(/opacity: \.\d/); });
});
