import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../../index.css'), 'utf8');
const block = (start: string) => { const i = css.indexOf(start); expect(i).toBeGreaterThanOrEqual(0); return css.slice(i, css.indexOf('}', i)); };
const rgba = (b: string, name: string) => { const m = b.match(new RegExp(`--${name}: rgba\\(([^)]+)\\)`)); expect(m, name).toBeTruthy(); return m![1].split(',').map(Number); };
const hex = (b: string) => { const h = b.match(/--fg: #([0-9A-Fa-f]{6})/)![1]; return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
const lum = (c: number[]) => { const [r, g, b] = c.map(v => { const s = v / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };

describe('kính của nút', () => {
  for (const [name, start] of [['sáng', ':root {'], ['tối', ':root[data-theme="dark"], .dark {'], ['tối theo hệ thống', ':root:not([data-theme="light"]) {']] as const) {
    it(`${name}: chữ đạt AA kể cả khi sau kính là đen tuyền hoặc trắng tuyền`, () => {
      const b = block(start), fg = hex(b);
      for (const token of ['glass-hi', 'glass-lo']) {
        const [r, g, bl, a] = rgba(b, token);
        for (const behind of [0, 255]) {
          const mixed = [r, g, bl].map(v => v * a + behind * (1 - a));
          expect(ratio(fg, mixed), `${token} trên ${behind}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }
  it('Reduce Transparency (cờ từ macOS hoặc media query) → nền đặc, không blur', () => {
    for (const start of [':root[data-reduce-transparency] {', ':root:root {']) {
      const b = block(start);
      expect(b).toContain('--glass-hi: var(--card)');
      expect(b).toContain('--glass-lo: var(--card)');
      expect(b).toContain('--glass-blur: none');
    }
  });
});
