import type { LibraryFilters } from '../../store/ui';

/**
 * Hoàn tác MỘT thao tác gỡ: đặt lại đúng các khoá mà thao tác đó đã đổi (`before` → `after`) lên bộ lọc HIỆN TẠI,
 * giữ nguyên mọi thay đổi người dùng làm sau đó (khác với pop ngăn xếp, vốn khôi phục trạng thái của thao tác gần nhất).
 */
export function restoreChanged(before: LibraryFilters, after: LibraryFilters, current: LibraryFilters): LibraryFilters {
  const out = { ...current } as Record<string, unknown>;
  const b = before as Record<string, unknown>; const a = after as Record<string, unknown>;
  for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (JSON.stringify(b[k]) === JSON.stringify(a[k])) continue;
    if (b[k] === undefined) delete out[k]; else out[k] = b[k];
  }
  return out as LibraryFilters;
}
