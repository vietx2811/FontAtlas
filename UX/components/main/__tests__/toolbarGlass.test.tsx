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
    expect(blur.map(r => r.sel)[0]).toBe('.fa-topbar::before, .dup-h::before'); // lớp mờ chỉ trên pseudo-element, không trên header
    expect(blur.some(r => /^\.fa-topbar\s*\{|^\.fa-topbar,\s*\.dup-h\s*$/.test(r.sel))).toBe(false);
    expect(blur[0].body).toContain('var(--edge-blur)');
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
  it('nhóm Hiển thị (mắt + lưới/danh sách) là nút phẳng ở góc cuối: không viên kính, nút vuông 28 bo nhỏ', () => {
    expect(rules.some(r => r.sel.includes('.fa-display') && r.body.includes('backdrop-filter'))).toBe(false);
    expect(find('.fa-display .fa-seg', 'border-color: transparent')).toBeDefined();
    expect(find('.fa-display .fa-iconbtn', 'border-radius: var(--radius-sm)')).toBeDefined();
    expect(rules.some(r => r.sel.includes('[data-testid="view-open"]') && r.body.includes('border-color: var(--material-line)'))).toBe(false);
  });
  it('viên lọc và ô tìm cùng cao 32px; nút trong viên bo tròn, cao 26px, cách mép 2px nên nền hover ôm đúng chiều cao nút', () => {
    const cap = find('[data-testid="filter-groups"]', 'height: 32px')!;
    expect(cap.body).toContain('padding: 2px');
    expect(find('.fa-fg-btn, .fa-fg-clear', 'border-radius: 999px')!.body).toContain('height: 26px');
    expect(find('.fa-search[data-open="false"][data-has="false"]', 'height: 32px')).toBeDefined();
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

  it('Liquid Glass chuẩn: thanh KHÔNG có nền riêng; scroll edge .hard là lớp mờ phủ đều đúng chiều cao thanh ở ::before (không mask, không kéo dài), hairline chỉ khi cuộn', () => {
    const edge = find('.fa-topbar::before', 'backdrop-filter')!;
    expect(edge.sel).toContain('.dup-h::before');
    expect(edge.body).toContain('var(--edge-blur)');
    expect(edge.body).toContain('var(--edge-dim)');
    expect(edge.body).not.toContain('mask-image');
    expect(edge.body).toContain('bottom: 0');
    expect(rules.some(r => r.body.includes('var(--material-bar)'))).toBe(false);
    expect(rules.some(r => r.sel.includes('::after') && r.body.includes('backdrop-filter'))).toBe(false);
    expect(find('.fa-topbar[data-scrolled]::before', 'inset 0 -1px 0 var(--glass-line)')).toBeDefined(); // hairline chỉ khi đã cuộn
    expect(find(':root .fa-topbar', 'background: transparent')).toBeDefined();
  });
  it('mỗi nhóm là MỘT viên kính (blur+saturate, viền 1px, specular đỉnh, bóng mềm); mục trong nhóm không có kính riêng', () => {
    const cap = find('[data-testid="filter-groups"]', 'backdrop-filter')!;
    for (const part of ['[data-testid="filter-groups"]', '.fa-search[data-open="false"][data-has="false"]']) expect(cap.sel).toContain(part);
    expect(cap.body).toContain('var(--bar-glass-hi)'); expect(cap.body).toContain('var(--bar-glass-lo)');
    expect(cap.body).toContain('var(--glass-blur)'); expect(cap.body).toContain('inset 0 1px 0 var(--glass-shine)');
    expect(find('.fa-topbar :is(.fa-iconbtn, .fa-fg-btn)', 'backdrop-filter')).toBeUndefined();
  });
  it('tiêu đề và số đếm nằm trên scroll edge (không trên kính): màu fg, phân cấp bằng độ đậm', () => {
    expect(rules.some(r => r.sel.includes('.fa-topbar h1') && r.body.includes('color: var(--fg)'))).toBe(true);
    expect(rules.some(r => r.sel.includes('.fa-topbar .fa-cnt') && r.body.includes('color: var(--fg)') && r.body.includes('font-weight: 400'))).toBe(true);
    expect(find('.fa-topbar, .dup-h', '--muted: var(--muted-bar)')).toBeDefined(); // muted chỉ còn trong viên
  });
  it('tương phản đo trên pixel thật sau blur ≥ 4.5:1; fixture khớp token CSS và phủ sáng+tối, tiêu đề+viên, trường hợp xấu nhất', () => {
    const fx = JSON.parse(read('./topbarContrast.fixture.json'));
    const idx = read('../../../index.css').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(fx.minRatio).toBeGreaterThanOrEqual(4.5);
    for (const c of fx.cases) expect(c.ratio, `${c.theme} ${c.element} ${c.scene}`).toBeGreaterThanOrEqual(fx.minRatio);
    for (const theme of ['light', 'dark']) for (const element of ['title', 'capsule'])
      expect(fx.cases.some((c: { theme: string; element: string; scene: string }) => c.theme === theme && c.element === element && c.scene.startsWith('worst')), `${theme} ${element} worst`).toBe(true);
    // fixture chỉ có giá trị khi token trong CSS đúng bằng thứ đã đo
    expect(idx).toContain(`--edge-dim: color-mix(in srgb, var(--panel) ${fx.edgeDimPct}%, transparent)`);
    expect(idx).toContain(`--edge-blur: blur(${fx.edgeBlurPx}px) saturate(180%)`);
    expect(idx).toContain(`--bar-glass-hi: color-mix(in srgb, var(--panel) ${fx.capsulePct}%, transparent)`);
  });
  it('Reduce Transparency: vẫn là vật liệu (frost: mờ + dim đậm), viên gần đặc; Increase Contrast: viên đặc + viền rõ', () => {
    const idx = read('../../../index.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const rt = [...idx.matchAll(/:root\[data-reduce-transparency\]\s*\{([^{}]*)\}/g)].map(m => m[1]).join('');
    expect(rt).toMatch(/--edge-dim: color-mix\(in srgb, var\(--panel\) (8\d|9\d)%/);
    expect(rt).toContain('--edge-blur: blur(');
    expect(rt).toMatch(/--bar-glass-hi: color-mix\(in srgb, var\(--panel\) (9[5-9]|100)%/);
    const ic = /@media \(prefers-contrast: more\)\s*\{([\s\S]*?)\n\}/.exec(idx)?.[1] ?? '';
    expect(ic).toContain('--bar-glass-hi: var(--panel)'); expect(ic).toContain('--bar-glass-lo: var(--panel)');
    expect(ic).toContain('--glass-line: color-mix(in srgb, var(--fg) 55%');
  });
  it('trang Google Fonts và Trùng lặp cũng cho nội dung cuộn dưới thanh', () => {
    expect(find('.fa-gf-page > .fa-topbar', 'position: absolute')).toBeDefined();
    expect(find('.fa-gf-page .fa-fam-grid', 'padding-top: var(--topbar-h')).toBeDefined();
    // Panel chi tiết bên phải nằm dưới thanh trên: thanh không được che tên họ và nút đóng.
    expect(find('.fa-gf-body > :not(.fa-gf-main)', 'margin-top: var(--topbar-h')).toBeDefined();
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
