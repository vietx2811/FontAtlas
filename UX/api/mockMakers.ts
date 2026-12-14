// Hãng chữ / người thiết kế giả cho bản mock: ổn định theo tên họ, có cả "không rõ" (khoá rỗng).
import type { MakerCountDto, MakerKindDto, MakerRefDto } from '../bindings';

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

/** Khoá + tên hiển thị của một font (cho chi tiết); "không rõ" thì bỏ trống. */
export function mockMakerRefs(family: string): { foundry?: MakerRefDto; designers?: MakerRefDto[] } {
  const m = mockMakers(family);
  const ref = (key: string): MakerRefDto => ({ key, name: NAMES.get(key) ?? key });
  return { foundry: m.foundry ? ref(m.foundry) : undefined, designers: m.designer ? [ref(m.designer)] : undefined };
}

/** `families`: mỗi phần tử là họ của một kiểu. Đếm theo kiểu (kèm số họ); giảm dần rồi theo khoá; "không rõ" cuối và ẩn khi đang tìm. */
export function mockMakerFacets(families: Iterable<string>, kind: MakerKindDto, search: string | null): MakerCountDto[] {
  const count = new Map<string, { faces: number; families: Set<string> }>();
  for (const family of families) {
    const key = mockMakers(family)[kind];
    const c = count.get(key) ?? { faces: 0, families: new Set<string>() };
    c.faces++; c.families.add(family); count.set(key, c);
  }
  const wanted = search?.trim() ? fold(search.trim()) : null;
  return [...count]
    .filter(([key]) => wanted === null || (!!key && key.includes(wanted)))
    .map(([key, c]) => ({ key, name: NAMES.get(key) ?? key, faces: c.faces, families: c.families.size }))
    .sort((a, b) => +!a.key - +!b.key || b.faces - a.faces || a.key.localeCompare(b.key));
}
