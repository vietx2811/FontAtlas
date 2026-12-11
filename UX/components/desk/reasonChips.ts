// Lý do ghép của một combo/gợi ý dưới dạng icon + nhãn ngắn (không văn xuôi). Tooltip giữ câu đầy đủ (`whyText`).
// Số thật (Δ%) chỉ hiện khi backend trả tham số số; bảng chi tiết do 08 hoàn thiện (xem ghi chú B3).
import type { WhyDto } from '../../bindings';
import { t } from '../../i18n';
import type { IconName } from '../sidebar/icons';
import { splitReasons } from './techniques';
import { whyText } from './pickerSources';

export type ReasonChip = { code: string; icon: IconName; text: string; tip: string; bad: boolean };

const RULES: Array<[RegExp, IconName, string]> = [
  [/^serif_vs_sans|^contrast$|^class_contrast/, 'pair', 'rc.classMix'],
  [/^x_?height/, 'sliders', 'rc.xheight'],
  [/^weight_contrast|^weight_width/, 'sliders', 'rc.weight'],
  [/^width_contrast|^width/, 'sliders', 'rc.width'],
  [/^same_era/, 'clock', 'rc.era'],
  [/^same_family|^same_superfamily|^same_designer/, 'link', 'rc.family'],
  [/^same_structure|^similar_/, 'grid', 'rc.structure'],
  [/^image_close/, 'eye', 'rc.look'],
  [/^display_vs_neutral|^distinct/, 'spark', 'rc.display'],
  [/^mono_companion/, 'family', 'rc.mono'],
];
const VI = /^(missing_vietnamese|vi_missing)$/;

/** Tối đa `max` chip: lý do khớp trước, rồi cảnh báo; thiếu tiếng Việt thành chip riêng; mã chưa biết icon thì bỏ. */
export function reasonChips(reasons: readonly WhyDto[] = [], opts: { viMissing?: number; max?: number } = {}): ReasonChip[] {
  const { match, off } = splitReasons(reasons.filter(w => !VI.test(w.code)));
  const out: ReasonChip[] = [];
  const seen = new Set<string>();
  const push = (w: WhyDto, bad: boolean) => {
    const rule = RULES.find(([re]) => re.test(w.code));
    if (!rule || seen.has(rule[2])) return;
    seen.add(rule[2]);
    out.push({ code: w.code, icon: rule[1], text: t(rule[2] as 'rc.classMix'), tip: whyText(w) || t(rule[2] as 'rc.classMix'), bad });
  };
  for (const w of match) push(w, false);
  for (const w of off) push(w, true);
  if (opts.viMissing && opts.viMissing > 0) out.push({ code: 'missing_vietnamese', icon: 'lang', text: String(opts.viMissing), tip: t('pick.viMissing.note'), bad: true });
  else if (reasons.length > 0 && opts.viMissing === 0) out.push({ code: 'vi_ok', icon: 'check', text: 'VI', tip: t('rc.viOk'), bad: false });
  return out.slice(0, opts.max ?? 4);
}
