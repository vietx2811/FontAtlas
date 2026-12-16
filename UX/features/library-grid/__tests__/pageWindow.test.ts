import { describe, expect, it } from 'vitest';
import { pagesFor } from '../pageWindow';

describe('pagesFor', () => {
  it('chưa cuộn: chỉ trang đang thấy', () => expect(pagesFor(0, 24, 1000, 0, 100)).toEqual([0]));
  it('cuộn xuống: thêm trang kế', () => expect(pagesFor(40, 64, 1000, 1, 100)).toEqual([0, 1]));
  it('cuộn lên: thêm trang trước', () => expect(pagesFor(300, 324, 1000, -1, 100)).toEqual([3, 2]));
  it('không vượt đầu/cuối danh sách', () => {
    expect(pagesFor(976, 1000, 1000, 1, 100)).toEqual([9]);
    expect(pagesFor(0, 24, 1000, -1, 100)).toEqual([0]);
  });
});
