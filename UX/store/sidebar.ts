// Trạng thái riêng của sidebar rail + bảng: khu đang xem, bảng nổi khi thu gọn, Font Set đã ghim / vừa mở.
import { create } from 'zustand';
import type { Api } from '../api';
import type { View } from './ui';

export const SIDEBAR_AREAS = ['library', 'sets', 'pairing', 'sources'] as const;
export type SidebarArea = (typeof SIDEBAR_AREAS)[number];
export const SETS_KEY = 'ui.sidebar_sets';

/** Khu của sidebar ứng với thứ đang hiện ở vùng nội dung. */
export function areaForView(view: View, studio: boolean, libraryId: number | null): SidebarArea {
  if (studio) return 'pairing';
  if (view === 'fontlists' || view.startsWith('col:')) return 'sets';
  if (view === 'gf' || view === 'adobe') return 'sources';
  if (view.startsWith('src:')) return view === `src:${libraryId}` ? 'library' : 'sources';
  return 'library';
}

type Store = {
  area: SidebarArea;
  /** Bảng nổi đang mở (chỉ có nghĩa khi sidebar thu gọn). */
  fly: boolean;
  pins: number[];
  opened: Record<number, number>;
  setArea(a: SidebarArea): void;
  /** Bấm một mục trên rail: thu gọn thì mở bảng nổi, bấm lại đúng mục đang mở thì đóng. */
  pick(a: SidebarArea, collapsed: boolean): void;
  closeFly(): void;
  togglePin(id: number): void;
  markOpened(id: number, at?: number): void;
};

/** Nơi lưu pins/opened; gắn bởi `loadSetPrefs`. Chưa nạp xong thì không ghi (kẻo đè mất bản đã lưu). */
let sink: Api | null = null;
const save = (pins: number[], opened: Record<number, number>) => { void sink?.setSetting(SETS_KEY, JSON.stringify({ pins, opened })).catch(e => console.warn('set_setting failed', e)); };

export const useSidebarStore = create<Store>()((set, get) => ({
  area: 'library',
  fly: false,
  pins: [],
  opened: {},
  setArea: area => set({ area }),
  pick: (area, collapsed) => set(s => ({ area, fly: collapsed && !(s.fly && s.area === area) })),
  closeFly: () => set({ fly: false }),
  togglePin: id => { set(s => ({ pins: s.pins.includes(id) ? s.pins.filter(x => x !== id) : [...s.pins, id] })); save(get().pins, get().opened); },
  markOpened: (id, at = Date.now()) => { set(s => ({ opened: { ...s.opened, [id]: at } })); save(get().pins, get().opened); },
}));

export async function loadSetPrefs(api: Api): Promise<void> {
  sink = null;
  let stored: { pins?: unknown; opened?: unknown } | null = null;
  try { stored = JSON.parse((await api.getSetting(SETS_KEY)) ?? 'null') as typeof stored; }
  catch { /* giá trị hỏng: coi như chưa có */ }
  const now = useSidebarStore.getState();
  const pins = Array.isArray(stored?.pins) ? stored.pins.filter((x): x is number => typeof x === 'number') : [];
  const opened = stored?.opened && typeof stored.opened === 'object' ? stored.opened as Record<number, number> : {};
  const merged = { pins: [...new Set([...pins, ...now.pins])], opened: { ...opened, ...now.opened } };
  useSidebarStore.setState(merged);
  sink = api;
  if (now.pins.length || Object.keys(now.opened).length) save(merged.pins, merged.opened);
}
