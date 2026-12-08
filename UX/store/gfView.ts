// Ô tìm và cách sắp xếp của trang Google Fonts, giữ trong phiên. Bộ lọc dùng chung thanh lọc Library (store/ui giữ riêng từng bên).
import { create } from 'zustand';

export type GfSort = 'name' | 'dateAdded' | 'styleCount';
type S = { text: string; sort: GfSort; desc: boolean; setText(v: string): void; setSort(sort: GfSort, desc: boolean): void };

export const useGfView = create<S>(set => ({
  text: '', sort: 'name', desc: false,
  setText: text => set({ text }),
  setSort: (sort, desc) => set({ sort, desc }),
}));
