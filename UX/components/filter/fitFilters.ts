/** Thanh lọc cùng hàng với tiêu đề và ô tìm: chọn mức thu gọn vừa chỗ. Chỉ dựa trên bề rộng tự nhiên nên không dao động. */
export type FitInput = {
  /** Chỗ còn cho thanh lọc; ≤0 = chưa có layout. */
  available: number; groups: number[]; pins: number[];
  /** Nút "Xoá tất cả" đầy đủ (0 = không có) và dạng chỉ ×. */
  clear: number; clearIcon: number;
  /** Nút "» n". */
  more: number; gap: number; sep: number;
  /** Bề rộng nhóm khi chỉ còn icon (bỏ trống = không có dạng này) và chỗ dôi thêm ngoài thanh lúc đó (nhãn ô tìm ẩn đi). */
  compact?: number[]; compactBonus?: number;
  /** Bề rộng nhóm khi riêng vài nút (Google tags) thu còn icon; dùng trước khi phải giấu bộ lọc ghim. */
  shrunk?: number[];
};
export type Fit = { clearIcon: boolean; iconOnly: boolean; hiddenPins: number; merged: boolean; shrunk?: boolean };

export const FULL_FIT: Fit = { clearIcon: false, iconOnly: false, hiddenPins: 0, merged: false };

export function fitFilters(i: FitInput): Fit {
  if (i.available <= 0) return FULL_FIT;
  const need = (clear: number, hidden: number, groups = i.groups) => {
    const pins = i.pins.slice(0, i.pins.length - hidden);
    const items = [...groups, ...(pins.length ? [i.sep, ...pins] : []), ...(hidden ? [i.more] : []), ...(clear ? [clear] : [])];
    return items.reduce((a, b) => a + b, 0) + i.gap * (items.length - 1);
  };
  if (need(i.clear, 0) <= i.available) return FULL_FIT;
  const clearIcon = i.clear > 0;
  const small = clearIcon ? i.clearIcon : 0;
  // Mọi dạng thu gọn đều kéo theo ô tìm chỉ còn icon (nhãn "Tìm" ẩn) → có thêm `compactBonus` chỗ.
  const bonus = i.compactBonus ?? 0;
  if (need(small, 0) <= i.available + bonus) return { clearIcon, iconOnly: false, hiddenPins: 0, merged: false };
  // Giữ NHÃN của nhóm (người dùng cần biết nút là gì): giấu bộ lọc ghim vào "» n" trước; chỉ khi hết đường mới thu nhóm còn icon.
  const shrink = i.shrunk ? { shrunk: true } : {};
  for (let hidden = 0; hidden <= i.pins.length; hidden += 1) {
    if (need(small, hidden, i.shrunk) <= i.available + bonus) return { clearIcon, iconOnly: false, hiddenPins: hidden, merged: false, ...shrink };
  }
  const groups = i.compact ?? i.groups;
  const iconOnly = !!i.compact;
  const room = i.available + bonus;
  for (let hidden = 0; hidden <= i.pins.length; hidden += 1) {
    if (need(small, hidden, groups) <= room) return { clearIcon, iconOnly, hiddenPins: hidden, merged: false };
  }
  return { clearIcon, iconOnly, hiddenPins: i.pins.length, merged: true };
}
