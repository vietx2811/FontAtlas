// Chọn nhiều + menu ngữ cảnh cho một danh sách thẻ font cục bộ (tab Tương tự / Ghép cặp, cột Compare, thẻ Trùng lặp…).
// Quy tắc ở listSelection.ts; menu là menu chung của FaceActions (kèm mục riêng `extra` nếu nơi dùng cần).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MenuEntry } from '../ui/Menu';
import type { FaceRow } from '../../features/library-grid/types';
import { rowKey } from '../../store/selection';
import type { FaceActionsApi } from './FaceActions';
import { hasSelectMods, menuTargets, pickNext, selectAllOf } from './listSelection';

export type CardSet = {
  /** Số thẻ đang chọn. */
  size: number;
  isSelected(row: FaceRow): boolean;
  clear(): void;
  /** Gắn vào từng thẻ (phần tử có thể focus được). */
  item(index: number): {
    onClick(e: React.MouseEvent<HTMLElement>): void; onContextMenu(e: React.MouseEvent<HTMLElement>): void; onKeyDown(e: React.KeyboardEvent<HTMLElement>): void;
    'data-ticked': true | undefined; 'aria-selected'?: boolean;
  };
  /** Gắn vào khung chứa: ⌘A chọn hết, Esc bỏ chọn. */
  list: { onKeyDown(e: React.KeyboardEvent<HTMLElement>): void };
};

const keyOf = (r: FaceRow): string => rowKey(r);
const isField = (el: EventTarget | null): boolean => el instanceof HTMLElement && !!el.closest('input, textarea, select, [contenteditable]');

export function useCardSet(rows: readonly FaceRow[], actions: FaceActionsApi | null, extra?: (targets: readonly FaceRow[]) => MenuEntry[]): CardSet {
  const [sel, setSel] = useState<Map<string, FaceRow>>(() => new Map());
  const anchor = useRef<number | null>(null);
  const ref = useRef({ rows, sel }); ref.current = { rows, sel };
  const extraRef = useRef(extra); extraRef.current = extra;
  // Danh sách nạp lại (kết quả tới muộn, đổi thứ tự, thêm/bớt thẻ): vùng chọn GIỮ theo id, chỉ bỏ id không còn trong danh sách mới. Sang trang khác
  // hoặc tìm lại thì không còn id nào trùng nên tự rỗng. Mỏ neo ⇧ đặt lại (vị trí cũ không còn đáng tin).
  const sig = useMemo(() => rows.map(keyOf).join('|'), [rows]);
  useEffect(() => {
    const now = new Map(ref.current.rows.map(r => [keyOf(r), r] as const));
    setSel(prev => {
      if (!prev.size) return prev;
      const next = new Map<string, FaceRow>();
      for (const k of prev.keys()) { const r = now.get(k); if (r) next.set(k, r); }
      return next.size === prev.size && [...next].every(([k, r]) => prev.get(k) === r) ? prev : next;
    });
    anchor.current = null;
  }, [sig]);

  return useMemo<CardSet>(() => {
    const clear = () => { setSel(new Map()); anchor.current = null; };
    return {
      size: sel.size,
      isSelected: r => sel.has(rowKey(r)),
      clear,
      item: index => ({
        onClick: e => {
          if (!hasSelectMods(e)) return;
          e.preventDefault(); e.stopPropagation();
          const r = pickNext(ref.current.rows, keyOf, ref.current.sel, anchor.current, index, e);
          anchor.current = r.anchor; setSel(r.sel);
        },
        onContextMenu: e => {
          if (!actions) return;
          e.preventDefault(); e.stopPropagation();
          const m = menuTargets(ref.current.rows, keyOf, ref.current.sel, index);
          if (!m.targets.length) return;
          if (m.sel) { setSel(m.sel); anchor.current = index; }
          actions.openMenu(m.targets, { x: e.clientX, y: e.clientY }, { returnFocus: e.currentTarget, extra: extraRef.current?.(m.targets) });
        },
        onKeyDown: e => {
          if (!actions || isField(e.target) || (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey))) return;
          e.preventDefault();
          const m = menuTargets(ref.current.rows, keyOf, ref.current.sel, index);
          if (!m.targets.length) return;
          if (m.sel) { setSel(m.sel); anchor.current = index; }
          const b = e.currentTarget.getBoundingClientRect();
          actions.openMenu(m.targets, { x: b.left + 8, y: b.bottom }, { keyboard: true, returnFocus: e.currentTarget, extra: extraRef.current?.(m.targets) });
        },
        'data-ticked': sel.has(rowKey(ref.current.rows[index] ?? ({} as FaceRow))) ? true : undefined,
      }),
      list: {
        onKeyDown: e => {
          if (isField(e.target)) return;
          if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') { e.preventDefault(); setSel(selectAllOf(ref.current.rows, keyOf)); anchor.current = 0; }
          else if (e.key === 'Escape' && ref.current.sel.size) { e.preventDefault(); e.stopPropagation(); clear(); }
        },
      },
    };
  }, [sel, actions]);
}
