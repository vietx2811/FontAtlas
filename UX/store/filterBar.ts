// Trạng thái hàng chip lọc: thứ tự chip, popover đang mở, popover nhóm đang mở, bộ lọc đã ghim.
import { create } from 'zustand';
import { useNoticeStore } from './notices';
import { useUiStore, type LibraryFilters } from './ui';
import { restoreChanged } from '../components/filter/restoreChanged';
import { t } from '../i18n';

/** `pinned`: người dùng tự thêm (hoặc đã mở để chỉnh) → giữ chip kể cả khi chưa có giá trị. Chip chỉ do bộ lọc sinh ra thì mất theo giá trị. */
export type ChipEntry = { id: string; pinned: boolean };

const PINS_KEY = 'fa.filterPins';
const readPins = (): string[] => { try { const v = JSON.parse(localStorage.getItem(PINS_KEY) ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch { return []; } };
const writePins = (pins: string[]): string[] => { try { localStorage.setItem(PINS_KEY, JSON.stringify(pins)); } catch { /* không lưu được thì chỉ giữ trong phiên */ } return pins; };

type State = {
  chips: ChipEntry[]; open: string | null;
  /** Popover đang mở trên thanh nhóm: id nhóm, hoặc `pin:<loại>`. */
  group: string | null;
  pins: string[];
  setGroup(id: string | null): void; togglePin(id: string): void; movePin(id: string, to: number): void;
  /** Loại vừa bị gỡ ('*' = xoá tất cả): thanh trượt đang đóng không được ghi lại giá trị của nó. */
  dropped: string | null;
  add(id: string): void; setOpen(id: string | null): void;
  /** Đồng bộ với bộ lọc: thêm chip cho giá trị mới (cuối hàng), bỏ chip tự sinh đã hết giá trị. Thứ tự chip cũ không đổi. */
  sync(active: string[]): void;
  drop(id: string): void; clear(): void;
};

export const useFilterBar = create<State>()(set => ({
  chips: [], open: null, group: null, pins: readPins(), dropped: null,
  setGroup: group => set({ group, ...(group ? { open: null, dropped: null } : {}) }),
  togglePin: id => set(s => ({ pins: writePins(s.pins.includes(id) ? s.pins.filter(p => p !== id) : [...s.pins, id]), group: s.group === `pin:${id}` ? null : s.group })),
  movePin: (id, to) => set(s => {
    if (!s.pins.includes(id)) return s;
    const rest = s.pins.filter(p => p !== id);
    rest.splice(Math.max(0, Math.min(to, rest.length)), 0, id);
    return { pins: writePins(rest) };
  }),
  add: id => set(s => ({ chips: s.chips.some(c => c.id === id) ? s.chips.map(c => c.id === id ? { id, pinned: true } : c) : [...s.chips, { id, pinned: true }], open: id, group: null, dropped: null })),
  setOpen: open => set(s => ({ open, ...(open ? { dropped: null, group: null } : {}), chips: open ? s.chips.map(c => c.id === open ? { id: open, pinned: true } : c) : s.chips })),
  sync: active => set(s => {
    const kept = s.chips.filter(c => c.pinned || active.includes(c.id));
    const fresh = active.filter(id => !kept.some(c => c.id === id)).map(id => ({ id, pinned: false }));
    return kept.length === s.chips.length && !fresh.length ? s : { chips: [...kept, ...fresh] };
  }),
  drop: id => set(s => ({ dropped: id, chips: s.chips.filter(c => c.id !== id), open: s.open === id ? null : s.open })),
  clear: () => set({ chips: [], open: null, group: null, dropped: '*' }),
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
