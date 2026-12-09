import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRef } from 'react';
import { render } from '@testing-library/react';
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
    expect(blur.map(r => r.sel)).toEqual(['.fa-topbar::before']);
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
});
