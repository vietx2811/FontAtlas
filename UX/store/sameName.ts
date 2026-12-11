// Font cùng tên (họ + kiểu) nhưng khác định dạng (vd TTF và OTF đứng cạnh nhau): KHÔNG gộp, chỉ báo.
// Các ô đang hiển thị tự đăng ký (tên → định dạng); hai ô cùng tên khác định dạng cùng thấy dấu "!". Chỉ biết trong các ô đang nạp (lưới Library, Similar…).
import { create } from 'zustand';
import { useEffect } from 'react';

const reg = new Map<string, Map<string, number>>();
const useRev = create<{ rev: number }>()(() => ({ rev: 0 }));
const bump = () => useRev.setState(s => ({ rev: s.rev + 1 }));
const keyOf = (family: string, sub: string | null): string => `${family}\u0000${sub ?? ''}`.toLowerCase();

function add(k: string, fmt: string): void { const m = reg.get(k) ?? new Map<string, number>(); m.set(fmt, (m.get(fmt) ?? 0) + 1); reg.set(k, m); bump(); }
function drop(k: string, fmt: string): void {
  const m = reg.get(k); if (!m) return;
  const n = (m.get(fmt) ?? 0) - 1;
  if (n > 0) m.set(fmt, n); else m.delete(fmt);
  if (!m.size) reg.delete(k);
  bump();
}

/** Các định dạng KHÁC của font cùng tên đang có trong lưới (rỗng = không có bản trùng tên). Ô gọi hook này để đăng ký chính nó. */
export function useSameNameFormats(row: { family: string; subfamily: string | null } | undefined, format: string | null): string {
  const k = row && format ? keyOf(row.family, row.subfamily) : null;
  useEffect(() => {
    if (!k || !format) return undefined;
    add(k, format);
    return () => drop(k, format);
  }, [k, format]);
  return useRev(() => {
    if (!k || !format) return '';
    const m = reg.get(k);
    return m ? [...m.keys()].filter(f => f !== format).sort().join('/') : '';
  });
}
