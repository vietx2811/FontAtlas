import type { CollectionDto } from '../../api';

export const IN_USE_DAYS = 14;
export const IN_USE_MAX = 5;

export type SetPrefsIn = { pins: readonly number[]; opened: Readonly<Record<number, number>>; /** Font Set đang được bật. */ active: ReadonlySet<number>; now: number };
export type SetGroups = { pinned: CollectionDto[]; inUse: CollectionDto[]; /** Set nhập từ FontExplorer X còn lại sau khi đã ghim / đang dùng. */ fex: CollectionDto[]; rest: CollectionDto[] };

/** Mỗi set xuất hiện đúng một lần: đã ghim → đang dùng (đang bật, hoặc mở trong 14 ngày; tối đa 5) → nhập từ FontExplorer X → còn lại. */
export function groupSets(sets: readonly CollectionDto[], p: SetPrefsIn): SetGroups {
  const pinned = sets.filter(s => p.pins.includes(s.id));
  const since = p.now - IN_USE_DAYS * 86_400_000;
  const inUse = sets
    .filter(s => !p.pins.includes(s.id) && (p.active.has(s.id) || (p.opened[s.id] ?? 0) >= since))
    .sort((a, b) => Number(p.active.has(b.id)) - Number(p.active.has(a.id)) || (p.opened[b.id] ?? 0) - (p.opened[a.id] ?? 0))
    .slice(0, IN_USE_MAX);
  const taken = new Set([...pinned, ...inUse].map(s => s.id));
  const left = sets.filter(s => !taken.has(s.id));
  return { pinned, inUse, fex: left.filter(s => s.fromFex), rest: left.filter(s => !s.fromFex) };
}

/** Bỏ dấu tiếng Việt để tìm "cuoi" ra "Cưới". */
export const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();

export type SetHit = { set: CollectionDto; /** Đoạn khớp trong `set.name` (chỉ số chuỗi gốc). */ from: number; to: number };

export function searchSets(sets: readonly CollectionDto[], query: string): SetHit[] {
  const q = fold(query.trim());
  if (!q) return [];
  return sets.flatMap(set => {
    // Chuỗi đã bỏ dấu có thể ngắn hơn tên gốc (tên dạng NFD): giữ vị trí gốc của từng ký tự.
    let flat = ''; const origin: number[] = [];
    for (let i = 0; i < set.name.length; i++) for (const ch of fold(set.name[i])) { flat += ch; origin.push(i); }
    const at = flat.indexOf(q);
    if (at < 0) return [];
    const end = at + q.length;
    return [{ set, from: origin[at], to: end < origin.length ? origin[end] : set.name.length }];
  });
}

/** "Tạp chí thời trang 7" → [đầu được cắt "…", số được giữ]. Năm (4 chữ số) không tách. */
export function splitTail(name: string): [string, string] {
  const m = /^(.*\S)(\s\d{1,2})$/.exec(name);
  return m ? [m[1], m[2]] : [name, ''];
}
