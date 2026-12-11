// Font cùng tên (họ + kiểu) nhưng khác định dạng (vd TTF và OTF đứng cạnh nhau): KHÔNG gộp, chỉ báo.
// Các ô đang hiển thị tự đăng ký (tên → định dạng); hai ô cùng tên khác định dạng cùng thấy dấu "!". Chỉ biết trong các ô đang nạp (lưới Library, Similar…).
// Đăng ký theo TỪNG tên: một ô mới vào chỉ đánh thức các ô cùng tên (không vẽ lại cả lưới).
import { useEffect, useSyncExternalStore } from 'react';

const reg = new Map<string, Map<string, number>>();
const subs = new Map<string, Set<() => void>>();
const keyOf = (family: string, sub: string | null): string => `${family}\u0000${sub ?? ''}`.toLowerCase();
const snapshot = new Map<string, string>(); // key → "TTF/OTF" (chuỗi ổn định cho useSyncExternalStore)

function recompute(k: string): void {
  const m = reg.get(k);
  const next = m && m.size > 1 ? [...m.keys()].sort().join('/') : '';
  const prev = snapshot.get(k) ?? '';
  if (next === prev) return;
  if (next) snapshot.set(k, next); else snapshot.delete(k);
  subs.get(k)?.forEach(f => f());
}
function add(k: string, fmt: string): void { const m = reg.get(k) ?? new Map<string, number>(); m.set(fmt, (m.get(fmt) ?? 0) + 1); reg.set(k, m); recompute(k); }
function drop(k: string, fmt: string): void {
  const m = reg.get(k); if (!m) return;
  const n = (m.get(fmt) ?? 0) - 1;
  if (n > 0) m.set(fmt, n); else m.delete(fmt);
  if (!m.size) reg.delete(k);
  recompute(k);
}
function subscribe(k: string | null, f: () => void): () => void {
  if (!k) return () => {};
  const s = subs.get(k) ?? new Set(); s.add(f); subs.set(k, s);
  return () => { s.delete(f); if (!s.size) subs.delete(k); };
}

/** Các định dạng của font cùng tên đang có trong lưới, khi có từ 2 định dạng trở lên ("OTF/TTF"); rỗng = không trùng. Ô gọi hook này để đăng ký chính nó. */
export function useSameNameFormats(row: { family: string; subfamily: string | null } | undefined, format: string | null): string {
  const k = row && format ? keyOf(row.family, row.subfamily) : null;
  useEffect(() => {
    if (!k || !format) return undefined;
    add(k, format);
    return () => drop(k, format);
  }, [k, format]);
  const all = useSyncExternalStore(f => subscribe(k, f), () => (k ? snapshot.get(k) ?? '' : ''), () => '');
  if (!all || !format) return '';
  return all.split('/').filter(f => f !== format).join('/');
}
