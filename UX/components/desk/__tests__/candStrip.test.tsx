// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CandStrip } from '../CandStrip';

const box = (left: number, width: number) => ({ left, right: left + width, width, top: 0, bottom: 10, height: 10, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;
let scrollW = 1000, clientW = 400;

beforeEach(() => {
  scrollW = 1000; clientW = 400;
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(() => scrollW);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => clientW);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const strip = (selected = -1) => (
  <CandStrip label="Khay" stale={false} selected={selected}>
    {[0, 1, 2, 3, 4].map(i => <li key={i} role="option" aria-selected={i === selected}>thẻ {i}</li>)}
  </CandStrip>
);
const list = () => screen.getByRole('listbox');

describe('khay font cuộn ngang', () => {
  it('lăn chuột dọc đổi thành cuộn ngang và không lan ra ngoài', () => {
    render(strip());
    const ev = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true });
    act(() => { list().dispatchEvent(ev); });
    expect(list().scrollLeft).toBe(120);
    expect(ev.defaultPrevented).toBe(true);
  });

  it('vuốt ngang của trackpad để trình duyệt tự xử lý; không tràn thì không chặn', () => {
    const { rerender } = render(strip());
    const x = new WheelEvent('wheel', { deltaX: 90, deltaY: 10, bubbles: true, cancelable: true });
    act(() => { list().dispatchEvent(x); });
    expect(x.defaultPrevented).toBe(false);
    scrollW = 400; rerender(strip());
    const y = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true });
    act(() => { list().dispatchEvent(y); });
    expect(y.defaultPrevented).toBe(false);
    expect(screen.queryByTestId('tray-next')).toBeNull();
  });

  it('nút ‹ › chỉ hiện phía còn thẻ, bấm thì cuộn gần một trang', () => {
    render(strip());
    expect((screen.getByTestId('tray-prev') as HTMLButtonElement).disabled).toBe(true);
    const next = screen.getByTestId('tray-next') as HTMLButtonElement;
    expect(next.disabled).toBe(false);
    const by = vi.fn(); (list() as HTMLElement & { scrollBy: unknown }).scrollBy = by;
    fireEvent.click(next);
    expect(by).toHaveBeenCalledWith(expect.objectContaining({ left: 320 }));
    list().scrollLeft = 600; fireEvent.scroll(list());
    expect((screen.getByTestId('tray-prev') as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByTestId('tray-next') as HTMLButtonElement).disabled).toBe(true);
  });

  it('chọn bằng bàn phím tới thẻ ngoài khung thì cuộn theo', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.tagName === 'UL') return box(0, 400);
      const i = Number(this.textContent?.replace(/\D/g, '') || 0);
      return box(i * 170, 160);
    });
    const { rerender } = render(strip(0));
    rerender(strip(4)); // thẻ 4: 680..840, khung 0..400
    expect(list().scrollLeft).toBeGreaterThanOrEqual(440);
  });
});

describe('CSS khay', () => {
  const css = readFileSync(resolve(process.cwd(), 'components/desk/desk.css'), 'utf8');

  it('trải hết bề ngang vùng nội dung, không bó theo trang 920px', () => {
    expect(css).not.toMatch(/\.fa-tray[^{]*\{[^}]*920px/);
  });

  it('hàng khay cao theo nội dung nên thẻ không bị cắt chân', () => {
    const rows = [...css.matchAll(/\.fa-desk-body \{[^}]*grid-template-rows: ([^;]+);/g)];
    expect(rows.at(-1)![1]).toBe('minmax(0, 1fr) auto');
  });
});
