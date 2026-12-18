import { create } from 'zustand';

type Tag = { id: number; name: string; source?: string; faceCount?: number };
/** Tên thẻ cho chip bộ lọc ("Thẻ: serif"); thanh bên nạp danh sách và ghi vào đây. `loaded`: đã nạp ít nhất một lần (chưa nạp thì chip không hiện "#12"). */
export const useTagsStore = create<{ tags: ReadonlyArray<Tag>; loaded: boolean; set(t: ReadonlyArray<Tag>): void }>()(set => ({ tags: [], loaded: false, set: tags => set({ tags, loaded: true }) }));

/** Tag người dùng đứng trước tag tự tạo từ Google Fonts; thứ tự trong từng loại giữ nguyên. */
export const userTagsFirst = <T extends { source?: string }>(tags: ReadonlyArray<T>): T[] =>
  [...tags].sort((a, b) => Number(a.source === 'google') - Number(b.source === 'google'));
