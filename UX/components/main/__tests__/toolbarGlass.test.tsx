import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRef } from 'react';
import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useTopbarHeight } from '../useTopbarHeight';

const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8');
const css = read('../toolbarGlass.css').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim(), body: m[2] }));
const find = (part: string, prop: string) => rules.find(r => r.sel.includes(part) && r.body.includes(prop));

describe('thanh công cụ kính liền + scroll edge', () => {
  it('được nạp ở App', () => { expect(read('../../../App.tsx')).toContain('./components/main/toolbarGlass.css'); });
  it('nổi trên nội dung ở trang thư viện; lớp mờ nằm ở ::before để popover fixed bên trong không bị lệch', () => {
    expect(find('.fa-main > .fa-topbar', 'position: absolute')).toBeDefined();
    const blur = rules.filter(r => r.body.includes('backdrop-filter'));
    expect(blur.map(r => r.sel)).toEqual(['.fa-topbar::before, .dup-h::before', '.fa-topbar::after, .dup-h::after']); // chỉ trên pseudo-element, không trên header
    expect(blur[0].body).toContain('var(--material-blur)');
  });
  it('lưới face và lưới family chừa đúng chiều cao thanh, cuộn thì đi xuống dưới thanh', () => {
    for (const part of ['[data-testid="library-grid-scroller"]', '.fa-fam-grid']) {
      const r = find(part, 'padding-top: var(--topbar-h')!;
      expect(r.body, part).toContain('scroll-padding-top: var(--topbar-h');
      expect(r.body, part).toContain('box-sizing: border-box');
    }
  });
  it('báo lỗi và thanh chờ không bị thanh che', () => {
    expect(find('[role="alert"]', 'margin-top: var(--topbar-h')).toBeDefined();
  });
  it('nút trong thanh không tự có viền/bóng riêng; nhóm nằm trong một viên', () => {
    expect(find('.fa-topbar :is(.fa-iconbtn, .fa-fg-btn)', 'box-shadow: none')).toBeDefined();
    expect(find('[data-testid="filter-groups"]', 'border-radius: 999px')).toBeDefined();
  });
  it('nhóm Hiển thị (mắt + lưới/danh sách) là một viên; lưới/danh sách bên trong không thêm viên thứ hai', () => {
    expect(find('.fa-display', 'border-radius: 999px')).toBeDefined();
    expect(find('.fa-display .fa-seg', 'border-color: transparent')).toBeDefined();
    expect(rules.some(r => r.sel.includes('[data-testid="view-open"]') && r.body.includes('border-color: var(--material-line)'))).toBe(false);
  });
  it('ghi chiều cao thanh vào .fa-main', () => {
    const header = createRef<HTMLElement>();
    const Probe = () => { useTopbarHeight(header); return <main className="fa-main"><header ref={header as React.RefObject<HTMLElement>} /></main>; };
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return 77; } });
    try {
      const { container, unmount } = render(<Probe />);
      const main = container.querySelector<HTMLElement>('.fa-main')!;
      expect(main.style.getPropertyValue('--topbar-h')).toBe('77px');
      unmount();
    } finally { delete (HTMLElement.prototype as { offsetHeight?: number }).offsetHeight; }
  });

  it('thanh đủ đặc sau cụm nút: tương phản chữ ≥ 7:1 (fg) và ≥ 4.5:1 (muted-bar) ở trường hợp xấu nhất; Reduce Transparency vẫn ra nền đặc', () => {
    const idx = read('../../../index.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const alpha = Number(/--material-bar: color-mix\(in srgb, var\(--panel\) (\d+)%, transparent\)/.exec(idx)?.[1]) / 100;
    expect(alpha).toBeGreaterThanOrEqual(0.85);
    const lum = (h: string) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const mix = (h: string, behind: number) => '#' + [1, 3, 5].map(i => Math.round(parseInt(h.slice(i, i + 2), 16) * alpha + behind * (1 - alpha)).toString(16).padStart(2, '0')).join('');
    const cr = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const themes = { light: { panel: '#FAFAFA', fg: '#2A2A2A', muted: '#52525B' }, dark: { panel: '#1A1A1D', fg: '#FAFAFA', muted: '#B4B4BC' } };
    // giá trị token phải khớp index.css (đổi token thì test này nhắc cập nhật)
    expect(idx).toContain('--panel: #1A1A1D'); expect(idx).toContain('--sheet: #FAFAFA'); expect(idx).toContain('--fg: #2A2A2A'); expect(idx).toContain('--muted: #71717A'); expect(idx).toContain('--muted-bar: #52525B'); expect(idx).toContain('--muted-bar: #B4B4BC');
    for (const [name, c] of Object.entries(themes)) for (const behind of [0, 255]) {
      const bg = mix(c.panel, behind);
      expect(cr(c.fg, bg), `${name} fg trên ${behind}`).toBeGreaterThanOrEqual(7);
      expect(cr(c.muted, bg), `${name} muted trên ${behind}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(find('.fa-topbar, .dup-h', '--muted: var(--muted-bar)')).toBeDefined();
    expect((idx.match(/--material-bar: var\(--panel\)/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });
  it('cạnh dưới là scroll edge mềm (mặt nạ chuyển dần), đường kẻ chỉ hiện khi đã cuộn', () => {
    const soft = find('.fa-topbar::after', 'mask-image')!;
    expect(soft.body).toContain('top: 100%');
    expect(soft.body).toContain('backdrop-filter');
    expect(find(':root .fa-topbar', 'border-bottom: 1px solid transparent')).toBeDefined();
    expect(find('.fa-topbar[data-scrolled]', 'border-bottom-color: var(--material-line)')).toBeDefined();
  });
  it('trang Google Fonts và Trùng lặp cũng cho nội dung cuộn dưới thanh', () => {
    expect(find('.fa-gf-page > .fa-topbar', 'position: absolute')).toBeDefined();
    expect(find('.fa-gf-page .fa-fam-grid', 'padding-top: var(--topbar-h')).toBeDefined();
    expect(find('.dup > .dup-h', 'position: absolute')).toBeDefined();
    expect(find('.dup .dup-body', 'padding-top: calc(var(--topbar-h')).toBeDefined();
    expect(read('../../online/GoogleFontsPage.tsx')).toContain('useTopbarHeight(');
    expect(read('../../duplicates/DuplicatesPage.tsx')).toContain('useTopbarHeight(');
  });
  it('đánh dấu data-scrolled khi một vùng cuộn bên trong đã cuộn xuống, bỏ khi về đầu', () => {
    const header = createRef<HTMLElement>();
    const Probe = () => { useTopbarHeight(header); return <main className="fa-main"><header ref={header as React.RefObject<HTMLElement>} /><div data-testid="s" /></main>; };
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return 50; } });
    try {
      const { container, getByTestId } = render(<Probe />);
      const h = container.querySelector('header')!;
      const sc = getByTestId('s');
      expect(h.hasAttribute('data-scrolled')).toBe(false);
      sc.scrollTop = 40; act(() => { sc.dispatchEvent(new Event('scroll')); });
      expect(h.hasAttribute('data-scrolled')).toBe(true);
      sc.scrollTop = 0; act(() => { sc.dispatchEvent(new Event('scroll')); });
      expect(h.hasAttribute('data-scrolled')).toBe(false);
    } finally { delete (HTMLElement.prototype as { offsetHeight?: number }).offsetHeight; }
  });
});
