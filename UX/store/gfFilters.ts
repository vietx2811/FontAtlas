// Bộ lọc, ô tìm và cách sắp xếp của trang Google Fonts: tách khỏi Library, giữ trong phiên khi đi qua lại giữa các mục.
import { create } from 'zustand';
import type { FamilyAvailabilityDto, FamilyQueryDto } from '../bindings';

export type GfSort = 'name' | 'dateAdded' | 'styleCount';
export type GfFilters = {
  categories: string[]; axes: string[]; subsets: string[]; vietnamese: boolean;
  availability: FamilyAvailabilityDto[]; updatesOnly: boolean; license: string[]; favoritesOnly: boolean;
};
export const NO_GF_FILTERS: GfFilters = { categories: [], axes: [], subsets: [], vietnamese: false, availability: [], updatesOnly: false, license: [], favoritesOnly: false };

type S = {
  text: string; filters: GfFilters; sort: GfSort; desc: boolean;
  setText(v: string): void;
  patch(p: Partial<GfFilters>): void;
  toggle(k: 'categories' | 'axes' | 'subsets' | 'availability' | 'license', v: string): void;
  setSort(sort: GfSort, desc: boolean): void;
  clear(): void;
};

export const useGfFilters = create<S>((set) => ({
  text: '', filters: NO_GF_FILTERS, sort: 'name', desc: false,
  setText: text => set({ text }),
  patch: p => set(s => ({ filters: { ...s.filters, ...p } })),
  toggle: (k, v) => set(s => { const a = s.filters[k] as string[]; return { filters: { ...s.filters, [k]: a.includes(v) ? a.filter(x => x !== v) : [...a, v] } }; }),
  setSort: (sort, desc) => set({ sort, desc }),
  clear: () => set({ text: '', filters: NO_GF_FILTERS }),
}));

export const gfFiltered = (text: string, f: GfFilters): boolean =>
  !!(text.trim() || f.categories.length || f.axes.length || f.subsets.length || f.vietnamese || f.availability.length || f.updatesOnly || f.license.length || f.favoritesOnly);

export const gfFamilyQuery = (text: string, f: GfFilters, sort: GfSort, descending: boolean): Partial<FamilyQueryDto> => ({
  sources: ['google'], text: text.trim() || null, ...f, sort, descending,
});
