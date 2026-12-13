// Tag Google Fonts giả cho bản mock: ổn định theo tên họ (khoảng 2/3 số họ có tag, một phần chỉ khớp theo tên).
import { GF_TAG_GROUPS } from '../features/gf-tags/gfTags';
import type { GfFaceTagsDto } from '../bindings';

const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const [feeling, style, theme] = GF_TAG_GROUPS.map(g => g.tags.map(t => t.path)) as [string[], string[], string[]];

export function mockGfTags(family: string): GfFaceTagsDto | null {
  const h = hash(family);
  if (h % 3 === 0) return null;
  const pick = (list: string[], n: number) => list[(h >>> n) % list.length]!;
  const paths = [...new Set([pick(feeling, 1), pick(feeling, 5), pick(style, 3), ...(h % 2 ? [pick(theme, 7)] : [])])];
  return { exact: h % 5 !== 0, tags: paths.map((path, i) => ({ path, score: 90 - i * 10 })) };
}

/** Hoặc trong cùng nhóm, và giữa các nhóm (như backend). */
export function matchesGfTags(family: string, wanted: readonly string[]): boolean {
  const have = new Set(mockGfTags(family)?.tags.map(t => t.path));
  return GF_TAG_GROUPS.every(g => {
    const picked = g.tags.filter(t => wanted.includes(t.path));
    return !picked.length || picked.some(t => have.has(t.path));
  });
}
