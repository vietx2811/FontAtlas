import { create } from 'zustand';

/**
 * Điểm vào Smart Set cho sidebar (stub, 05 thay phần thân khi có hộp soạn điều kiện).
 * Sidebar chỉ gọi `openEditor(null)` (tạo mới) hoặc `openEditor(id)` (sửa điều kiện); 05 đọc `editor` để hiện hộp soạn.
 * Mở trang Smart Set = xem Font Set như bình thường (`setView('col:<id>')`), không cần hàm riêng.
 */
type State = { editor: { id: number | null } | null; openEditor(id: number | null): void; closeEditor(): void };
export const useSmartSetEntry = create<State>(set => ({
  editor: null,
  openEditor: id => set({ editor: { id } }),
  closeEditor: () => set({ editor: null }),
}));
