// Chiều tính cách mà mô hình đang hiển thị (kèm cờ validated). Một nơi tải, nhiều nơi đọc (Top Bar → mục Sắp xếp).
import { create } from 'zustand';
import type { Api } from '../api';
import type { PersonalityDimInfoDto } from '../bindings';

type State = { dims: PersonalityDimInfoDto[]; load(api: Api): Promise<void> };

export const usePersonalityDims = create<State>(set => ({
  dims: [],
  load: async api => { try { set({ dims: (await api.personalityInfo()).dims }); } catch { set({ dims: [] }); } },
}));
