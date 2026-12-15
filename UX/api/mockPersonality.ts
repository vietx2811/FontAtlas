// Tính cách giả cho bản mock: ổn định theo tên họ; mỗi font đạt Cao ở 0–2 chiều. Chỉ Sincerity đã validated.
import type { PersonalityDimDto, PersonalityDto, PersonalityFacetDto, PersonalityInfoDto } from '../bindings';

const DIMS: PersonalityDimDto[] = ['sincerity', 'excitement', 'competence', 'sophistication', 'ruggedness'];
const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 17);

export const mockPersonalityInfo = (): PersonalityInfoDto => ({
  modelVersion: 'mock', dims: DIMS.map(dim => ({ dim, validated: dim === 'sincerity' })), scored: 100, total: 100,
});

/** Vài họ cố định để xem giao diện: một chiều đã kiểm chứng + một chưa. */
const FIXED: Record<string, PersonalityDimDto[]> = { 'Be Vietnam Pro': ['sincerity', 'excitement'], 'Abril Fatface': ['sophistication', 'ruggedness'] };

export function mockPersonality(family: string): PersonalityDto[] {
  const fixed = FIXED[family];
  if (fixed) return fixed.map((dim, i) => ({ dim, score: 0.86 - i * 0.06, confidence: 0.72, source: i ? 'head' : 'claude' }));
  const h = hash(family);
  const a = DIMS[h % 5]!, b = DIMS[(h >>> 3) % 5]!;
  const other = a === 'sincerity' ? b : a;
  const picks = h % 4 === 0 ? [] : h % 4 === 1 ? [a] : h % 4 === 2 ? (other === 'sincerity' ? [a] : ['sincerity' as const, other]) : a === b ? [a] : [a, b];
  return picks.map((dim, i) => ({ dim, score: 0.82 - i * 0.05, confidence: 0.7, source: h % 2 ? 'claude' : 'head' }));
}

export const matchesPersonality = (family: string, dims: PersonalityDimDto[] | undefined): boolean =>
  !dims?.length || dims.every(d => mockPersonality(family).some(p => p.dim === d));

export function mockPersonalityFacets(items: { family: string }[]): PersonalityFacetDto[] {
  return DIMS.map(dim => {
    const hit = items.filter(r => mockPersonality(r.family).some(p => p.dim === dim));
    return { dim, faces: hit.length, families: new Set(hit.map(r => r.family)).size };
  });
}
