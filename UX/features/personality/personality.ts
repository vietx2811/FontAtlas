// Tính cách (Aaker) của font: chỉ mức Cao. Danh sách chiều và cờ validated lấy từ `personalityInfo` (mô hình), không viết cứng ở đây.
import type { PersonalityDimDto, PersonalityDimInfoDto, PersonalityDto } from '../../bindings';
import { t, tn, type I18nKey } from '../../i18n';

export const PERSONALITY_DIMS: readonly PersonalityDimDto[] = ['sincerity', 'excitement', 'competence', 'sophistication', 'ruggedness'];
/** Các "facet" Aaker (1997) của từng chiều, giữ tiếng Anh. */
export const AAKER_FACETS: Record<PersonalityDimDto, string[]> = {
  sincerity: ['down-to-earth', 'honest', 'wholesome', 'cheerful'],
  excitement: ['daring', 'spirited', 'imaginative', 'up-to-date'],
  competence: ['reliable', 'intelligent', 'successful'],
  sophistication: ['upper class', 'charming'],
  ruggedness: ['outdoorsy', 'tough'],
};

export const dimName = (d: PersonalityDimDto): string => t(`per.dim.${d}` as I18nKey);

export type PersonalityChip = { dim: PersonalityDimDto; validated: boolean; score?: number; confidence?: number; source?: string };

/** Chiều font đạt mức Cao và nằm trong danh sách hiển thị của mô hình, theo thứ tự mô hình. Rỗng = ẩn cả khối. */
export function personalityChips(info: PersonalityDimInfoDto[] | null | undefined, got: PersonalityDto[] | undefined): PersonalityChip[] {
  if (!info?.length || !got?.length) return [];
  const out: PersonalityChip[] = [];
  for (const i of info) {
    const g = got.find(x => x.dim === i.dim);
    if (g) out.push({ dim: i.dim, validated: i.validated, score: g.score, confidence: g.confidence, source: g.source });
  }
  return out;
}

/** Tooltip của một chiều: nghĩa + facet Aaker + nguồn + độ tin cậy + trạng thái Beta. */
export function personalityTip(c: PersonalityChip, short = false): string {
  if (short) return [t(`per.dim.${c.dim}.tip` as I18nKey), c.validated ? t('per.beta.validated') : t('per.beta.unvalidated')].join('\n');
  const about = [t(`per.dim.${c.dim}.tip` as I18nKey), tn('per.facets', { list: AAKER_FACETS[c.dim].join(', ') })];
  // tag Feeling của Google Fonts do người gắn: không có độ tin cậy hay trạng thái mô hình
  if (c.source === 'google') return [...about, t('gft.personality')].join('\n');
  const src = c.source === 'claude' ? t('per.src.claude') : t('per.src.head');
  return [
    ...about,
    ...(c.confidence === undefined ? [] : [tn('per.source', { src, conf: Math.round(c.confidence * 100) })]),
    c.validated ? t('per.beta.validated') : t('per.beta.unvalidated'),
  ].join('\n');
}
