import { describe, expect, it } from 'vitest';
import { fitFilters, type FitInput } from '../fitFilters';

const base: FitInput = { available: 1000, groups: [80, 86, 83, 58], pins: [68, 110], clear: 90, clearIcon: 26, more: 44, gap: 6, sep: 11 };
const at = (available: number, o: Partial<FitInput> = {}) => fitFilters({ ...base, ...o, available });

describe('tràn thanh lọc: Xoá tất cả → ×, rồi bộ lọc ghim → "» n", cuối cùng gộp nhóm', () => {
  it('đủ chỗ: không đổi gì', () => { expect(at(1000)).toEqual({ clearIcon: false, iconOnly: false, hiddenPins: 0, merged: false }); });
  it('chưa đo được (ẩn, jsdom): không đổi gì', () => { expect(at(0)).toEqual({ clearIcon: false, iconOnly: false, hiddenPins: 0, merged: false }); });
  it('thiếu ít: chỉ thu Xoá tất cả', () => { expect(at(600)).toEqual({ clearIcon: true, iconOnly: false, hiddenPins: 0, merged: false }); });
  it('thiếu nữa: giấu bộ lọc ghim từ cuối', () => {
    expect(at(520)).toEqual({ clearIcon: true, iconOnly: false, hiddenPins: 1, merged: false });
    expect(at(430)).toEqual({ clearIcon: true, iconOnly: false, hiddenPins: 2, merged: false });
  });
  it('vẫn thiếu: gộp thành một nút', () => { expect(at(300)).toEqual({ clearIcon: true, iconOnly: false, hiddenPins: 2, merged: true }); });
  it('không có bộ lọc ghim, không có gì để xoá', () => {
    expect(at(330, { pins: [], clear: 0 })).toEqual({ clearIcon: false, iconOnly: false, hiddenPins: 0, merged: false });
    expect(at(320, { pins: [], clear: 0 })).toEqual({ clearIcon: false, iconOnly: false, hiddenPins: 0, merged: true });
  });
  it('có dạng chỉ icon: chỉ dùng khi giấu hết bộ lọc ghim mà nhãn vẫn không vừa; chỗ dôi của nhãn ô tìm được tính', () => {
    const compact = [34, 34, 34, 34];
    expect(at(520, { compact })).toEqual({ clearIcon: true, iconOnly: false, hiddenPins: 1, merged: false }); // còn nhãn, giấu 1 ghim
    expect(at(450, { compact })).toEqual({ clearIcon: true, iconOnly: false, hiddenPins: 2, merged: false });
    expect(at(330, { compact })).toEqual({ clearIcon: true, iconOnly: true, hiddenPins: 1, merged: false });
    expect(at(100, { compact })).toEqual({ clearIcon: true, iconOnly: true, hiddenPins: 2, merged: true });
  });
});

describe('nút có dạng "chỉ icon" riêng (Google tags)', () => {
  const o = { groups: [80, 86, 105], shrunk: [80, 86, 26], pins: [75, 107], clear: 0 };
  it('đủ chỗ thì giữ chữ', () => { expect(at(1000, o).shrunk).toBeUndefined(); });
  it('sắp phải dồn bộ lọc ghim thì thu nút đó trước', () => {
    expect(at(420, o)).toEqual({ clearIcon: false, iconOnly: false, hiddenPins: 0, merged: false, shrunk: true });
  });
  it('vẫn thiếu thì thu nút đó rồi mới dồn', () => {
    expect(at(370, o)).toEqual({ clearIcon: false, iconOnly: false, hiddenPins: 1, merged: false, shrunk: true });
  });
});
