import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../sidebar.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim(), body: m[2] }));
const find = (part: string, prop: string) => rules.find(r => r.sel.includes(part) && r.body.includes(prop));

describe('chân sidebar: nút phẳng (sidebar đã là lớp kính, không chồng kính lên kính)', () => {
  it('nút icon không nền, không viền, không bóng khi nghỉ', () => {
    const r = find('.fa-foot-actions .fa-iconbtn', 'box-shadow: none')!;
    expect(r.body).toContain('background: transparent');
    expect(r.body).toContain('border-color: transparent');
  });
  it('chỉ hiện nền khi hover / nhấn giữ trạng thái bật', () => {
    expect(find('.fa-foot-actions .fa-iconbtn:hover', 'background: var(--nav-hover)')).toBeDefined();
    expect(find('.fa-foot-actions .fa-iconbtn[aria-pressed="true"]', 'background: var(--nav-active)')).toBeDefined();
  });
  it('hàng nút thẳng lề trong của sidebar (không đệm thêm)', () => {
    expect(rules.find(r => r.sel === '.fa-foot-actions')!.body).toContain('padding: 0;');
  });
});
