// Vùng chọn của lưới thẻ family (Library và Google Fonts). Lưới sở hữu việc chọn; Side Peek và thanh chọn chỉ đọc và gọi `actions`.
import { create } from 'zustand';
import type { FamilyCardDto } from '../bindings';
import type { MenuAnchor, MenuEntry } from '../components/ui/Menu';

export type FamilyActions = {
  /** Cùng một danh sách cho menu chuột phải, thanh chọn và Side Peek. */
  entries(targets: FamilyCardDto[], at: () => MenuAnchor): MenuEntry[];
  /** Vào xem các kiểu của một family (null: nguồn này không có phạm vi riêng). */
  open: ((card: FamilyCardDto) => void) | null;
  clear(): void;
};

export const useFamilySelection = create<{
  cards: ReadonlyMap<string, FamilyCardDto>;
  actions: FamilyActions | null;
  set(cards: ReadonlyMap<string, FamilyCardDto>): void;
  clear(): void;
}>()(set => ({
  cards: new Map(), actions: null,
  set: cards => set({ cards }),
  clear: () => set(s => (s.cards.size ? { cards: new Map() } : s)),
}));
