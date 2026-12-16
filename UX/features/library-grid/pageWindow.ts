/** Các trang dữ liệu cần có cho dải thẻ [from, to): trang đang thấy trước, rồi đọc sẵn một trang theo hướng cuộn (1 xuống, -1 lên, 0 chưa cuộn). */
export function pagesFor(from: number, to: number, total: number, dir: -1 | 0 | 1, size: number): number[] {
  const out: number[] = [];
  const end = Math.min(total, to);
  if (end <= from) return out;
  const first = Math.floor(from / size), last = Math.floor((end - 1) / size);
  for (let p = first; p <= last; p += 1) out.push(p);
  if (dir === 1 && (last + 1) * size < total) out.push(last + 1);
  if (dir === -1 && first > 0) out.push(first - 1);
  return out;
}
