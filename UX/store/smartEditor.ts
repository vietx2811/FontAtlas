import { create } from 'zustand';
import type { CollectionDto, RuleGroupDto } from '../bindings';

/** Yêu cầu mở hộp soạn điều kiện Smart Set. `id` có = sửa Smart Set đó (rules nạp từ BE nếu không đưa); không = tạo mới. */
export type SmartEditorRequest = { id?: number; name?: string; rules?: RuleGroupDto; onSaved?(c: CollectionDto): void };
type State = { req: SmartEditorRequest | null; open(req?: SmartEditorRequest): void; close(): void };
export const useSmartEditor = create<State>(set => ({ req: null, open: (req = {}) => set({ req }), close: () => set({ req: null }) }));
/** Cổng mở hộp soạn cho các nơi khác (sidebar, thanh lọc, trang Smart Set). */
export const openSmartSetEditor = (req?: SmartEditorRequest): void => useSmartEditor.getState().open(req);
