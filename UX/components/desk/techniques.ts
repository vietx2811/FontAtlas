// Khung "kỹ thuật pairing" trong Studio. DỮ LIỆU TẠM: suy ra từ mã lý do hiện có của backend, cho tới khi 08 chốt spec kỹ thuật
// và 02 trả thẳng mã kỹ thuật + metric.
import type { WhyDto } from '../../bindings';

/** Trùng với id phong cách pair của backend (`style.*`); `other` = chưa xếp được. */
export const TECHNIQUES = ['weight_width', 'mono_companion', 'superfamily', 'extended_family', 'contrast', 'display_vs_neutral', 'same_structure', 'same_era', 'harmony', 'other'] as const;
export type Technique = typeof TECHNIQUES[number];
/** Số gợi ý mỗi vai ở khay Smart trước khi bấm "Xem tất cả". */
export const SUGGEST_LIMIT = 30; // lưới khay duyệt được nhiều font (≈ 5 cột × 6 hàng); "Xem tất cả" mở hết

const BY_CODE: Array<[Technique, readonly string[]]> = [
  ['weight_width', ['weight_contrast', 'width_contrast']],
  ['mono_companion', ['mono_companion_family', 'mono_companion_match']],
  ['superfamily', ['same_superfamily', 'same_designer']],
  ['contrast', ['serif_vs_sans']],
  ['display_vs_neutral', ['display_vs_neutral']],
  ['same_structure', ['same_structure']],
  ['same_era', ['same_era']],
  ['harmony', ['image_close']],
];
/** Phong cách backend gửi kèm được ưu tiên; không có thì suy từ mã lý do. */
export function techniqueOf(ws: readonly WhyDto[] = [], style?: string | null): Technique {
  // Khác độ đậm / bề ngang là ghép CÙNG họ một cách có chủ ý.
  if (style === 'weight_width') return 'weight_width';
  // Cùng đúng một họ với neo thì không phải ghép superfamily, dù backend vẫn gắn phong cách đó.
  if (ws.some(w => w.code === 'same_family')) return 'other';
  // Anh em cùng vỏ (cùng serif-ness) có nhãn riêng; backend vẫn gắn phong cách superfamily nên xét mã trước.
  if (ws.some(w => w.code === 'same_family_extended')) return 'extended_family';
  const known = TECHNIQUES.find(x => x === style);
  return known ?? BY_CODE.find(([, codes]) => ws.some(w => codes.includes(w.code) || (codes.includes('image_close') && w.code.startsWith('similar_'))))?.[0] ?? 'other';
}
const of = (i: { reasons?: WhyDto[]; styles?: string[] }) => techniqueOf(i.reasons, i.styles?.[0]);
export { of as techniqueOfItem };

const AGAINST = /^(weight_width_similar|mono_companion_mismatch|both_mono|class_unfit|class_not_contrasting|missing_|vi_missing|measure_doubtful|distinctiveness_low|tnum_|family_incomplete|no_|two_display|license_mixed|pair_clash|role_unknown|gate_|xheight_mismatch|too_close|both_expressive)|^(x_height|aperture|contrast)_(low|high)$/;
/** Chia mã lý do thành "khớp" và "lệch". `aperture_high`, `x_height_high` là điểm tốt. */
export function splitReasons(ws: readonly WhyDto[] = []): { match: WhyDto[]; off: WhyDto[] } {
  const good = new Set(['aperture_high', 'x_height_high']);
  const match: WhyDto[] = [], off: WhyDto[] = [];
  for (const w of ws) (AGAINST.test(w.code) && !good.has(w.code) ? off : match).push(w);
  return { match, off };
}

/** Lấy `limit` gợi ý đầu theo thứ hạng rồi gom theo kỹ thuật (nhóm xuất hiện trước đứng trước). */
export function groupByTechnique<T extends { reasons?: WhyDto[]; styles?: string[] }>(items: readonly T[], limit: number): T[] {
  const top = items.slice(0, limit);
  const order = [...new Set(top.map(of))];
  return order.flatMap(tq => top.filter(i => of(i) === tq));
}
