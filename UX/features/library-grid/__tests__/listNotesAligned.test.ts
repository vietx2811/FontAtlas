import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../libraryGrid.css'), 'utf8');
const rule = (sel: string) => css.split('}').map(b => b.trim()).filter(b => b.includes(sel) && b.includes('{')).join(' ');

// Dạng Danh sách hai tầng: dấu ghi chú (đám mây, "!", sách) là phần tử trong dòng 2 của cụm info, không lơ lửng.
describe('Danh sách: cụm info hai tầng, dấu ghi chú nằm trong dòng 2', () => {
  it('dấu ghi chú là phần tử thường (static) trong .fa-meta-r2', () => {
    const r = rule('.fa-meta-r2 > [class*="fa-note"]');
    expect(r).toMatch(/position:\s*static/);
    expect(r).toMatch(/margin:\s*0/);
  });
  it('cột info 248px, mép trái chữ mẫu thẳng cột; cụm info căn giữa dọc', () => {
    const r = rule('.fa-cell[data-layout="list"] .fa-meta');
    expect(r).toMatch(/width:\s*248px/);
    expect(r).toMatch(/flex-direction:\s*column/);
    expect(r).toMatch(/justify-content:\s*center/);
  });
  it('khung chữ mẫu cao đúng dòng và căn giữa; không còn padding dọc ở dòng', () => {
    expect(rule('.fa-cell[data-layout="list"] .fa-spec')).toMatch(/align-items:\s*center/);
    expect(rule('.fa-cell[data-layout="list"] .fa-spec')).toMatch(/align-self:\s*stretch/);
    expect(rule('.fa-cell[data-layout="list"] {')).toMatch(/padding:\s*0 28px 0 16px/);
  });
});
