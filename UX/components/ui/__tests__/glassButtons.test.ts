import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8');
const css = read('../glassButtons.css').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim(), body: m[2] }));

describe('dáng kính chung của nút', () => {
  it('được nạp một lần ở App', () => { expect(read('../../../App.tsx')).toContain("./components/ui/glassButtons.css"); });
  it('phủ nút topbar, Studio, nhóm chọn và nút chính', () => {
    for (const cls of ['.fa-iconbtn', '.fa-fg-btn', '.fa-search', '.fa-desk-ibtn', '.fa-combo', '.fa-desk-combo-suggest', '.fa-tray-compare', '.fa-cstrip-btn', '.fa-modal-actions', '.fa-seg', '.fa-desk-mode', '.fa-pick-src', '.fa-seg-sm', 'button.primary', '.fa-desk-place', '.fa-desk-addrole']) expect(css, cls).toContain(cls);
  });
  it('làm mờ nền CHỈ cho nút nổi trên nội dung (thanh chọn; nút chữ mẫu dùng .fa-glass)', () => {
    const blurred = rules.filter(r => r.body.includes('backdrop-filter'));
    expect(blurred.map(r => r.sel)).toEqual([':root .fa-selpill']);
  });
  it('không áp cho thẻ font, mục sidebar, chip, ô nhập, menu', () => {
    expect(css).not.toMatch(/\.fa-fam\b|\.fa-cell\b|\.fa-nav|\.fa-chip|input|textarea|\.fa-menu/);
  });
  it('đang chọn, vô hiệu và nút chính phân biệt được; chữ nút chính trên nền accent-ink (đạt AA)', () => {
    expect(css).toContain('[aria-pressed="true"]');
    expect(css).toContain('[data-set="true"]');
    expect(css).toContain('[aria-disabled="true"]');
    const primary = rules.find(r => r.sel.includes('button.primary') && r.body.includes('background'))!;
    expect(primary.body).toContain('background: var(--accent-ink)');
    expect(primary.body).toContain('color: var(--sheet)');
  });
});
