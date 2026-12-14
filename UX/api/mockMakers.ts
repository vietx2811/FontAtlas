// Hãng chữ / người thiết kế giả cho bản mock: ổn định theo tên họ, có cả "không rõ" (khoá rỗng).
import type { MakerCountDto, MakerKindDto } from '../bindings';

const FOUNDRIES = ['Google', 'Adobe', 'Linotype', 'Monotype', 'ParaType', 'Dalton Maag', 'Commercial Type', 'TypeTogether', 'Klim', 'Grilli Type', ''];
const DESIGNERS = ['Robert Slimbach', 'Matthew Carter', 'Adrian Frutiger', 'Hermann Zapf', 'Lâm Bảo', 'Rasmus Andersson', 'Sumner Stone', 'Claus Eggers Sørensen', 'Christian Robertson', 'Julieta Ulanovsky', ''];
const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 11);
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
const NAMES = new Map([...FOUNDRIES, ...DESIGNERS].map(n => [fold(n), n]));

export function mockMakers(family: string): Record<MakerKindDto, string> {
  const h = hash(family);
  return { foundry: fold(FOUNDRIES[h % FOUNDRIES.length]!), designer: fold(DESIGNERS[(h >>> 4) % DESIGNERS.length]!) };
}

export function matchesMakers(family: string, q: { foundries?: string[]; designers?: string[] }): boolean {
  const m = mockMakers(family);
  return (!q.foundries?.length || q.foundries.includes(m.foundry)) && (!q.designers?.length || q.designers.includes(m.designer));
}

/** Đếm theo họ; giảm dần rồi theo khoá; "không rõ" cuối và ẩn khi đang tìm. */
export function mockMakerFacets(families: Iterable<string>, kind: MakerKindDto, search: string | null): MakerCountDto[] {
  const count = new Map<string, number>();
  for (const family of new Set(families)) { const key = mockMakers(family)[kind]; count.set(key, (count.get(key) ?? 0) + 1); }
  const wanted = search?.trim() ? fold(search.trim()) : null;
  return [...count]
    .filter(([key]) => wanted === null || (!!key && key.includes(wanted)))
    .map(([key, families_]) => ({ key, name: NAMES.get(key) ?? key, families: families_ }))
    .sort((a, b) => +!a.key - +!b.key || b.families - a.families || a.key.localeCompare(b.key));
}
