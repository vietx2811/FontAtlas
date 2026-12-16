// Tổng số face của lưới đang hiện: thanh trên dùng lại, không hỏi backend thêm một lần chỉ để đếm.
import { create } from 'zustand';

/** `present`: lưới face đang hiện. `total` null: chưa có kết quả (hoặc đang lỗi). */
export const useGridTotal = create<{ present: boolean; total: number | null }>(() => ({ present: false, total: null }));
