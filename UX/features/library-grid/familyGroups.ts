import { useCallback, useEffect, useRef, useState } from 'react';
import type { FamilyGroup } from './groupLayout';
import type { GridQuery } from './types';

/**
 * Chỉ mục nhóm Family của truy vấn hiện tại (R3). Chỉ nạp khi `enabled`; truy vấn đổi → bỏ kết quả cũ ngay (không dựng bố cục
 * bằng nhóm của truy vấn khác). Lỗi → `error`, lưới rơi về dạng phẳng.
 */
export function useFamilyGroups(api: { familyGroups?(q: GridQuery): Promise<FamilyGroup[]> }, query: GridQuery, enabled: boolean, rev = 0): { groups: FamilyGroup[] | null; error: string | null; queryKey: string; prefetch(q: GridQuery): Promise<void> } {
  const [state, setState] = useState<{ key: string; qkey: string; groups: FamilyGroup[] | null; error: string | null }>({ key: '', qkey: '', groups: null, error: null });
  const queryKey = JSON.stringify(query);
  const key = enabled ? `${rev}\0${JSON.stringify(query)}` : '';
  const seq = useRef(0);
  const queryRef = useRef(query); queryRef.current = query;
  const revRef = useRef(rev); revRef.current = rev;
  /** Nhóm đã đọc trước cho truy vấn sắp thay vào lưới: dùng ngay trong lần vẽ đó. */
  const ready = useRef<{ key: string; groups: FamilyGroup[] } | null>(null);
  const prefetch = useCallback(async (q: GridQuery) => {
    const k = `${revRef.current}\0${JSON.stringify(q)}`;
    try { const groups = await api.familyGroups?.(q); if (groups) ready.current = { key: k, groups }; } catch { /* lưới tự hỏi lại */ }
  }, [api]);
  useEffect(() => {
    const my = ++seq.current;
    if (!enabled || !api.familyGroups) { setState(s => (s.key === '' && s.groups === null ? s : { key: '', qkey: '', groups: null, error: null })); return; }
    if (ready.current?.key === key) { setState({ key, qkey: queryKey, groups: ready.current.groups, error: null }); ready.current = null; return; }
    api.familyGroups(queryRef.current).then(
      groups => { if (seq.current === my) setState({ key, qkey: queryKey, groups, error: null }); },
      e => { if (seq.current === my) setState({ key, qkey: queryKey, groups: null, error: (e as Error)?.message ?? String(e) }); },
    );
    return () => { seq.current++; };
  }, [api, enabled, key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (state.key === key) return { groups: state.groups, error: state.error, queryKey, prefetch };
  if (enabled && ready.current?.key === key) return { groups: ready.current.groups, error: null, queryKey, prefetch };
  // Chỉ `rev` đổi (quét thêm font), cùng truy vấn: giữ chỉ mục cũ trong lúc nạp lại để lưới không nháy về dạng phẳng.
  if (enabled && state.qkey === queryKey && state.groups) return { groups: state.groups, error: null, queryKey, prefetch };
  return { groups: null, error: null, queryKey: '', prefetch };
}
