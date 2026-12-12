import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockRows } from '../../../api/mock';
import type { FaceRow } from '../../../features/library-grid/types';
import { useCardSet } from '../useCardSet';

const all = mockRows();
const id = (r: FaceRow): string => `${r.hashHex}:${r.faceIndex}`;
function List({ rows }: { rows: readonly FaceRow[] }) {
  const cards = useCardSet(rows, null);
  return <ul {...cards.list}>{rows.map((r, i) => <li key={`${r.hashHex}:${r.faceIndex}`} data-testid="hit" tabIndex={0} {...cards.item(i)}>{id(r)}</li>)}</ul>;
}
const ticked = () => screen.getAllByTestId('hit').filter(h => h.hasAttribute('data-ticked')).map(h => h.textContent);

describe('useCardSet: vùng chọn qua lần nạp lại danh sách', () => {
  it('danh sách nạp lại với cùng id (thứ tự/thành phần đổi) → vùng chọn giữ theo id, id biến mất thì bỏ', () => {
    const [a, b, c, d] = all;
    const { rerender } = render(<List rows={[a, b, c]} />);
    fireEvent.click(screen.getAllByTestId('hit')[0], { metaKey: true });
    fireEvent.click(screen.getAllByTestId('hit')[2], { metaKey: true });
    expect(ticked()).toEqual([id(a), id(c)]);
    // nạp lại: đảo thứ tự, thêm d, bỏ b — a và c vẫn chọn
    act(() => rerender(<List rows={[d, c, a]} />));
    expect(ticked().sort()).toEqual([id(a), id(c)].sort());
    // c biến mất: chỉ còn a
    act(() => rerender(<List rows={[d, a]} />));
    expect(ticked()).toEqual([id(a)]);
  });

  it('danh sách đổi hoàn toàn (trang khác) → vùng chọn bị xoá', () => {
    const [a, b, c, d] = all;
    const { rerender } = render(<List rows={[a, b]} />);
    fireEvent.click(screen.getAllByTestId('hit')[0], { metaKey: true });
    act(() => rerender(<List rows={[c, d]} />));
    expect(ticked()).toEqual([]);
  });
});
