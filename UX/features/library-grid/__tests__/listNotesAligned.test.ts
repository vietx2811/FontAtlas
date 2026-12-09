import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../libraryGrid.css'), 'utf8');
const rule = (sel: string) => css.split('}').map(b => b.trim()).filter(b => b.includes(sel) && b.includes('{')).join(' ');

// Dạng Danh sách: các dấu ghi chú (đám mây, "!", sách) không được lơ lửng ở mép trên dòng;
// chúng nằm giữa dòng theo chiều dọc, thành một cụm ngay sau cụm tên (dot + tên + chip).
describe('Danh sách: dấu ghi chú thẳng hàng với cụm tên', () => {
  for (const kind of ['cloud', 'clash', 'lib']) {
    it(`fa-note-${kind} nằm giữa dòng, không ở top: 6px`, () => {
      const r = rule(`.fa-cell[data-layout="list"] > .fa-note-${kind}`);
      expect(r).toMatch(/top:\s*50%/);
      expect(r).toMatch(/margin-top:\s*-8px/);
    });
  }
  it('chừa chỗ bên phải cụm tên cho ba dấu (3 × 20px)', () => {
    expect(rule('.fa-cell[data-layout="list"] .fa-meta')).toMatch(/margin-right:\s*60px/);
  });
});
