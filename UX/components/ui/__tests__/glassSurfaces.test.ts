import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8');
const css = read('../glassSurfaces.css').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = read('../../../index.css');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim(), body: m[2] }));
const material = rules.find(r => r.body.includes('backdrop-filter: var(--material-blur)'))!;

describe('chất liệu kính cho bề mặt nổi (Liquid Glass 0.9.0)', () => {
  it('được nạp ở App sau dáng nút', () => {
    const app = read('../../../App.tsx');
    expect(app.indexOf('./components/ui/glassSurfaces.css')).toBeGreaterThan(app.indexOf('./components/ui/glassButtons.css'));
  });
  it('toast, menu, hộp thoại và popover dùng cùng một chất liệu', () => {
    for (const cls of ['.fa-toast', '.fa-menu2', '.fa-prompt', '.fa-modal', '.fa-taskpop', '.fa-fb-pop', '.fa-viewpop', '.fa-composer-pop', '.fa-aip-pop', '.fa-narrow-pop', '.fa-cloud-pop', '.fa-tray-pop', '.fa-zone-pop', '.fa-method-pop', '.cmp-picker', '.fa-ncpop'])
      expect(material.sel, cls).toContain(cls);
    expect(material.body).toContain('background: var(--material)');
  });
  it('không làm mờ thẻ font, mục sidebar hay tấm Cài đặt (nội dung không phải kính)', () => {
    expect(css).not.toMatch(/\.fa-fam\b|\.fa-cell\b|\.fa-nav|\.fa-set-sheet/);
  });
  it('menu con nằm trong menu cha nên gần như đặc (WebKit không mờ xuyên được hai lớp)', () => {
    expect(rules.find(r => r.sel.includes('.fa-sub'))!.body).toContain('var(--float)');
  });
  it('toast lỗi vẫn giữ viền cảnh báo', () => {
    expect(rules.find(r => r.sel.includes('.fa-toast.error'))!.body).toContain('var(--warn)');
  });
  it('nút trong vùng nội dung bo 8, không còn viên tròn', () => {
    const r = rules.find(x => x.body.includes('border-radius: 8px') && x.sel.includes('.fa-modal-actions'))!;
    for (const cls of ['.fa-desk-actions > button', '.fa-desk-activate', '.fa-desk-openwith', '.fa-peek-view', 'button.primary', '.fa-desk-place']) expect(r.sel, cls).toContain(cls);
    expect(r.sel).not.toMatch(/\.fa-topbar|\.fa-selpill|\.fa-glass/);
  });
  it('Reduce Transparency và Increase Contrast cho nền đặc', () => {
    expect(tokens).toMatch(/:root\[data-reduce-transparency\]\s*\{[^}]*--material: var\(--float\);[^}]*--material-blur: none/);
    expect(tokens).toMatch(/@media \(prefers-reduced-transparency: reduce\)\s*\{[^}]*\{[^}]*--material: var\(--float\)/);
    expect(tokens).toMatch(/@media \(prefers-contrast: more\)\s*\{[^}]*\{[^}]*--material: var\(--float\);[^}]*--material-line:/);
  });
});
