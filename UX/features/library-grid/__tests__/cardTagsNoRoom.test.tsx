import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CardTagChips } from '../cardParts';

const tags = [{ label: 'Khách hàng Vietnam Airlines', hot: false }, { label: 'Editorial', hot: false }, { label: 'Sans', hot: false, isClass: true }];

/** jsdom không dàn trang: giả bề rộng thẻ và vùng chip. */
function renderWithRoom(room: number) {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('fa-fam') ? 258 : room; });
  render(<div className="fa-fam"><CardTagChips tags={tags} /></div>);
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('thẻ hẹp: chip đầu không vừa', () => {
  it('ẩn chip nhưng vẫn hiện "+n" và mở được đủ tag', () => {
    renderWithRoom(90);
    expect(screen.queryByTestId('card-tag')).toBeNull();
    const more = screen.getByTestId('card-tags-more');
    expect(more.textContent).toBe('+3');
    fireEvent.click(more);
    expect(screen.getAllByTestId('card-tag')).toHaveLength(3);
  });

  it('không đủ chỗ cho cả "+n" thì không vẽ nút bị cắt', () => {
    renderWithRoom(20);
    expect(screen.queryByTestId('card-tags-more')).toBeNull();
  });
});
