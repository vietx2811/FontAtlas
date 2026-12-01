// Trạng thái hàng chip lọc: thứ tự chip, popover đang mở, menu "+ Filter".
import { create } from 'zustand';
import { useNoticeStore } from './notices';
import { useUiStore, type LibraryFilters } from './ui';
import { restoreChanged } from '../components/filter/restoreChanged';
import { t } from '../i18n';

/** `pinned`: người dùng tự thêm (hoặc đã mở để chỉnh) → giữ chip kể cả khi chưa có giá trị. Chip chỉ do bộ lọc sinh ra thì mất theo giá trị. */
export type ChipEntry = { id: string; pinned: boolean };

type State = {
  chips: ChipEntry[]; open: string | null; menuOpen: boolean;
  /** Loại vừa bị gỡ ('*' = xoá tất cả): thanh trượt đang đóng không được ghi lại giá trị của nó. */
  dropped: string | null;
  add(id: string): void; setOpen(id: string | null): void; setMenuOpen(o: boolean): void;
  /** Đồng bộ với bộ lọc: thêm chip cho giá trị mới (cuối hàng), bỏ chip tự sinh đã hết giá trị. Thứ tự chip cũ không đổi. */
  sync(active: string[]): void;
  drop(id: string): void; clear(): void;
};

export const useFilterBar = create<State>()(set => ({
  chips: [], open: null, menuOpen: false, dropped: null,
  add: id => set(s => ({ chips: s.chips.some(c => c.id === id) ? s.chips.map(c => c.id === id ? { id, pinned: true } : c) : [...s.chips, { id, pinned: true }], open: id, menuOpen: false, dropped: null })),
  setOpen: open => set(s => ({ open, ...(open ? { dropped: null } : {}), chips: open ? s.chips.map(c => c.id === open ? { id: open, pinned: true } : c) : s.chips })),
  setMenuOpen: menuOpen => set({ menuOpen }),
  sync: active => set(s => {
    const kept = s.chips.filter(c => c.pinned || active.includes(c.id));
    const fresh = active.filter(id => !kept.some(c => c.id === id)).map(id => ({ id, pinned: false }));
    return kept.length === s.chips.length && !fresh.length ? s : { chips: [...kept, ...fresh] };
  }),
  drop: id => set(s => ({ dropped: id, chips: s.chips.filter(c => c.id !== id), open: s.open === id ? null : s.open })),
  clear: () => set({ chips: [], open: null, dropped: '*' }),
}));

/** Đổi bộ lọc kèm toast có Hoàn tác: chỉ khôi phục đúng những khoá thao tác đó đã gỡ, trên bộ lọc hiện tại. */
const UNDO_KEY = 'filter-undo';

export function applyWithUndo(after: LibraryFilters, text: string): void {
  const before = useUiStore.getState().filters;
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  useUiStore.getState().setFilters(after);
  // Chỉ toast Hoàn tác MỚI NHẤT tồn tại: store bỏ qua thông báo trùng chữ, nên toast cũ sẽ giữ hành động cũ nếu không gỡ trước.
  useNoticeStore.getState().dismissKey(UNDO_KEY);
  useNoticeStore.getState().push({ kind: 'info', key: UNDO_KEY, text, action: { label: t('fhist.undo'), run: () => { const s = useUiStore.getState(); s.setFilters(restoreChanged(before, after, s.filters)); } } });
}

export function clearAllFilters(): void {
  useFilterBar.getState().clear();
  applyWithUndo({}, t('fhist.toastAll'));
}
