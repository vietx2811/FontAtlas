import type { WhyDto } from '../../bindings';
import { formatDecimal, formatNumber, t, type I18nKey } from '../../i18n';
import type { IconName } from '../sidebar/icons';

/** Một lý do ghép dạng chip: icon + số (nếu có) + nhãn ngắn. `code` giữ nguyên để test/ghi chú. */
export type ReasonChip = { icon: IconName; text: string; code: string; value?: string };

const ICON_BY_PREFIX: [string, IconName][] = [
  ['x_height', 'sliders'], ['xheight', 'sliders'], ['measure_', 'sliders'], ['aperture', 'sliders'], ['stem', 'sliders'], ['spacing', 'sliders'], ['distinct', 'sliders'],
  ['weight', 'compare'], ['width', 'compare'], ['contrast', 'compare'],
  ['serif_vs_sans', 'pair'], ['class_', 'pair'], ['display_vs_neutral', 'pair'], ['both_expressive', 'pair'], ['no_expressive', 'pair'], ['neutral', 'pair'],
  ['same_family', 'family'], ['same_superfamily', 'family'], ['not_same_family', 'family'], ['family_', 'family'],
  ['same_era', 'clock'], ['same_designer', 'tag'],
  ['same_structure', 'similar'], ['similar_', 'similar'], ['image_close', 'similar'], ['too_close', 'similar'],
  ['missing_vietnamese', 'lang'], ['vi_', 'lang'],
  ['mono_', 'anchor'], ['both_mono', 'anchor'], ['no_mono', 'anchor'],
];

const iconOf = (code: string): IconName => ICON_BY_PREFIX.find(([p]) => code.startsWith(p))?.[1] ?? 'info';

/** Số chính của một mã (tham số đầu tiên) định dạng theo locale; thiếu thì không có số. */
function valueOf(w: WhyDto): string | undefined {
  const p = w.params[0];
  if (!p || !Number.isFinite(p.value)) return undefined;
  switch (w.code) {
    case 'xheight_mismatch': return formatDecimal(Math.abs(p.value) * 100, 0) + '%'; // lệch theo phần trăm em
    case 'weight_contrast': return formatNumber(Math.round(Math.abs(p.value)));
    case 'width_contrast': return formatDecimal(p.value, 2) + '×';
    case 'missing_vietnamese': case 'vi_missing': case 'family_count': case 'pair_clash': return formatNumber(Math.round(p.value));
    case 'image_close': case 'too_close_not_same': return formatDecimal(p.value * 100, 0) + '%';
    default: return undefined; // same_era (mã thập kỷ), same_structure (khoảng cách thô): chỉ nhãn
  }
}

/** Mã lý do của backend (kèm tham số số) → chip icon + số + nhãn. Mã lạ vẫn ra chip, icon `info` và nhãn là chính mã. */
export function reasonChips(reasons: readonly WhyDto[]): ReasonChip[] {
  return reasons.map(w => {
    const key = `why.${w.code}` as I18nKey;
    const label = t(key);
    return { icon: iconOf(w.code), text: label === key ? w.code : label, code: w.code, value: valueOf(w) };
  });
}

/** Chip từ cơ sở số đo được (`basis.reasons`: code + value + unit). */
export type BasisReason = { code: string; value: number; unit: string };
export function basisChips(reasons: readonly BasisReason[]): ReasonChip[] {
  return reasons.map(r => {
    const value = r.unit === 'bool' ? undefined
      : r.unit === 'pct' ? `${formatDecimal(r.value, r.value < 10 ? 1 : 0)}%`
      : r.unit === 'deg' ? `${formatNumber(Math.round(r.value))}°`
      : formatNumber(Math.round(r.value));
    const key = `basis.${r.code}` as I18nKey;
    const label = t(key);
    return { icon: iconOf(r.code), text: label === key ? r.code : label, code: r.code, value };
  });
}
