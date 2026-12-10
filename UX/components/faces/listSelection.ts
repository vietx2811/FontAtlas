// Quy tắc chọn nhiều dùng chung cho các danh sách thẻ nhỏ nằm ngoài lưới thư viện (khay Pairing Studio, tab Tương tự/Ghép cặp,
// cột Compare, thẻ Trùng lặp…): click = một, ⌘/Ctrl-click = bật tắt, ⇧-click = dải từ mốc, ⌘A = tất cả, Esc = bỏ chọn;
// chuột phải = áp cho cả vùng chọn nếu thẻ đã được chọn, chưa chọn thì chọn riêng nó trước (như Finder).
// Thuần hàm: nơi dùng giữ state và mốc; ở đây chỉ tính kết quả.

export type PickEvent = { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean };
export type Sel<T> = ReadonlyMap<string, T>;

/** Phím bổ trợ cho thao tác chọn nhiều (không tính ⌥). */
export const hasSelectMods = (e: PickEvent): boolean => e.metaKey || e.ctrlKey || e.shiftKey;

export function pickNext<T>(items: readonly T[], keyOf: (x: T) => string, cur: Sel<T>, anchor: number | null, index: number, e: PickEvent): { sel: Map<string, T>; anchor: number } {
  const item = items[index];
  if (!item) return { sel: new Map(cur), anchor: anchor ?? index };
  const add = e.metaKey || e.ctrlKey;
  if (e.shiftKey && anchor !== null && items[anchor]) {
    const lo = Math.min(anchor, index); const hi = Math.max(anchor, index);
    const next = new Map<string, T>(add ? cur : []);
    for (let i = lo; i <= hi; i++) next.set(keyOf(items[i]), items[i]);
    return { sel: next, anchor };
  }
  const k = keyOf(item);
  if (add) { const next = new Map(cur); if (next.has(k)) next.delete(k); else next.set(k, item); return { sel: next, anchor: index }; }
  return { sel: new Map([[k, item]]), anchor: index };
}

export const selectAllOf = <T>(items: readonly T[], keyOf: (x: T) => string): Map<string, T> => new Map(items.map(x => [keyOf(x), x]));

/** Thẻ chuột phải nhắm tới: đã chọn → cả vùng chọn (theo thứ tự hiển thị); chưa → chỉ nó và vùng chọn đổi thành nó. */
export function menuTargets<T>(items: readonly T[], keyOf: (x: T) => string, cur: Sel<T>, index: number): { targets: T[]; sel: Map<string, T> | null } {
  const item = items[index];
  if (!item) return { targets: [], sel: null };
  if (cur.has(keyOf(item))) {
    const ordered = items.filter(x => cur.has(keyOf(x)));
    const extra = [...cur.entries()].filter(([k]) => !items.some(x => keyOf(x) === k)).map(([, v]) => v); // đã chọn ở tab khác, không còn trong danh sách
    return { targets: [...ordered, ...extra], sel: null };
  }
  return { targets: [item], sel: new Map([[keyOf(item), item]]) };
}
