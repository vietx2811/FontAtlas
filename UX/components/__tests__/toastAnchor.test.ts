import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readToastAnchor, toastAnchor } from '../toastAnchor';

const view = { width: 1344, height: 756 };
const r = (left: number, top: number, width: number, height: number) => ({ left, top, width, height }) as DOMRect;
const el = (cls: string, rect: DOMRect, testId?: string) => { const e = document.createElement('div'); e.className = cls; if (testId) e.dataset.testid = testId; e.getBoundingClientRect = () => rect; document.body.append(e); return e; };

describe('chỗ đứng của toast: giữa-dưới vùng nội dung', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it('giữa theo vùng nội dung (không đè sidebar), cách đáy 16px', () => {
    expect(toastAnchor(view, r(248, 0, 1096, 756), {})).toEqual({ x: 796, bottom: 16 });
    expect(toastAnchor(view, null, {})).toEqual({ x: 672, bottom: 16 });
  });
  it('Studio: trên mép khay 16px; thanh chọn đang hiện: trên thanh chọn 8px', () => {
    expect(toastAnchor(view, r(248, 0, 1096, 756), { tray: r(248, 464, 1096, 292) }).bottom).toBe(756 - 464 + 16);
    expect(toastAnchor(view, r(248, 0, 1096, 756), { pill: r(900, 696, 350, 44) }).bottom).toBe(756 - 696 + 8);
  });
  it('đọc từ DOM: Pairing Desk che .fa-main (rỗng) thì lấy desk', () => {
    el('fa-main', r(0, 0, 0, 0));
    el('', r(248, 0, 1096, 756), 'pairing-desk');
    el('fa-desk-picker', r(248, 464, 1096, 292));
    window.innerHeight = 756; window.innerWidth = 1344;
    expect(readToastAnchor(document)).toEqual({ x: 796, bottom: 308 });
  });
  it('CSS đặt toaster theo biến --toast-x', () => {
    const css = readFileSync(resolve(__dirname, '../sidebar/sidebar.css'), 'utf8');
    expect(css).toMatch(/ol\.fa-notices\[data-sonner-toaster\]\[data-x-position="center"\] \{ left: var\(--toast-x, 50%\); \}/);
  });
});
