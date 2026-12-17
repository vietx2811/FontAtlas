import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CardTagChips } from '../cardParts';

const tags = [{ label: 'Khách hàng Vietnam Airlines', hot: false }, { label: 'Editorial', hot: false }, { label: 'Sans', hot: false, isClass: true }];

/** jsdom không dàn trang: giả bề rộng thẻ và vùng chip. */
function renderWithRoom(room: number, list = tags) {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('fa-fam') ? 258 : room; });
  render(<div className="fa-fam"><CardTagChips tags={list} /></div>);
}
const shown = () => screen.queryAllByTestId('card-tag').map(x => x.textContent);
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('chip đầu trên thẻ', () => {
  it('phân loại đứng đầu, luôn hiện; phần còn lại vào "+n" và mở đủ', () => {
    renderWithRoom(90);
    expect(shown()).toEqual(['Sans']);
    const more = screen.getByTestId('card-tags-more');
    expect(more.textContent).toBe('+2');
    fireEvent.click(more);
    expect(screen.getAllByTestId('card-tag')).toHaveLength(4); // 1 trên thẻ + đủ 3 trong popover
  });

  it('chip đầu dài hơn chỗ trống vẫn hiện (CSS cắt "…")', () => {
    renderWithRoom(90, tags.slice(0, 2));
    expect(shown()).toEqual(['Khách hàng Vietnam Airlines']);
    expect(screen.getByTestId('card-tags-more').textContent).toBe('+1');
  });

  it('dòng thông tin chỉ chừa chỗ cho "+n": các ô trước nó rộng cố định, đòi rộng hơn thì cả vùng tag rớt xuống dòng ẩn', () => {
    renderWithRoom(90);
    expect(screen.getByTestId('card-tags').style.minWidth).toBe('30px');
  });

  it('không đủ chỗ cả chip tối thiểu thì còn "+n"; hẹp hơn nút thì không vẽ', () => {
    renderWithRoom(50);
    expect(shown()).toEqual([]);
    expect(screen.getByTestId('card-tags-more').textContent).toBe('+3');
  });

  it('quá hẹp', () => {
    renderWithRoom(20);
    expect(screen.queryByTestId('card-tags-more')).toBeNull();
  });
});
