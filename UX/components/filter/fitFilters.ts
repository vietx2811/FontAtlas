/** Thanh lọc cùng hàng với tiêu đề và ô tìm: chọn mức thu gọn vừa chỗ. Chỉ dựa trên bề rộng tự nhiên nên không dao động. */
export type FitInput = {
  /** Chỗ còn cho thanh lọc; ≤0 = chưa có layout. */
  available: number; groups: number[]; pins: number[];
  /** Nút "Xoá tất cả" đầy đủ (0 = không có) và dạng chỉ ×. */
  clear: number; clearIcon: number;
  /** Nút "» n". */
  more: number; gap: number; sep: number;
};
export type Fit = { clearIcon: boolean; hiddenPins: number; merged: boolean };

export const FULL_FIT: Fit = { clearIcon: false, hiddenPins: 0, merged: false };

export function fitFilters(i: FitInput): Fit {
  if (i.available <= 0) return FULL_FIT;
  const need = (clear: number, hidden: number) => {
    const pins = i.pins.slice(0, i.pins.length - hidden);
    const items = [...i.groups, ...(pins.length ? [i.sep, ...pins] : []), ...(hidden ? [i.more] : []), ...(clear ? [clear] : [])];
    return items.reduce((a, b) => a + b, 0) + i.gap * (items.length - 1);
  };
  if (need(i.clear, 0) <= i.available) return FULL_FIT;
  const clearIcon = i.clear > 0;
  const small = clearIcon ? i.clearIcon : 0;
  for (let hidden = 0; hidden <= i.pins.length; hidden += 1) {
    if (need(small, hidden) <= i.available) return { clearIcon, hiddenPins: hidden, merged: false };
  }
  return { clearIcon, hiddenPins: i.pins.length, merged: true };
}
