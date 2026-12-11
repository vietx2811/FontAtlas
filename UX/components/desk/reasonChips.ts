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
  [/^same_era/, 'clock', 'rc.era'],
  [/^same_family|^same_superfamily|^same_designer/, 'link', 'rc.family'],
  [/^same_structure|^similar_/, 'grid', 'rc.structure'],
  [/^image_close/, 'eye', 'rc.look'],
  [/^display_vs_neutral|^distinct/, 'spark', 'rc.display'],
  [/^mono_companion/, 'family', 'rc.mono'],
];
/** Trục có số đo: chỉ hiện chip khi backend trả số thật (Δ); chưa có số thì ẩn, không hiện nửa vời. */
const NUMERIC: Array<[RegExp, IconName, string, string]> = [
  [/^x_?height/, 'sliders', 'rc.xheight', '%'],
  [/^weight_contrast|^weight_width/, 'sliders', 'rc.weight', ''],
  [/^width_contrast|^width/, 'sliders', 'rc.width', '%'],
];
const numOf = (w: WhyDto): number | null => { for (const p of w.params ?? []) { const n = Number(p.value); if (/delta|diff|gap|pct|percent/i.test(p.key) && Number.isFinite(n)) return Math.abs(Math.round(n)); } return null; };
const VI = /^(missing_vietnamese|vi_missing)$/;

/** Tối đa `max` chip: lý do khớp trước, rồi cảnh báo; thiếu tiếng Việt thành chip riêng; mã chưa biết icon thì bỏ. */
export function reasonChips(reasons: readonly WhyDto[] = [], opts: { viMissing?: number; max?: number } = {}): ReasonChip[] {
  const { match, off } = splitReasons(reasons.filter(w => !VI.test(w.code)));
  const out: ReasonChip[] = [];
  const seen = new Set<string>();
  const push = (w: WhyDto, bad: boolean) => {
    const num = NUMERIC.find(([re]) => re.test(w.code));
    if (num) {
      const n = numOf(w);
      if (n === null || seen.has(num[2])) return;
      seen.add(num[2]);
      out.push({ code: w.code, icon: num[1], text: `Δ${t(num[2] as 'rc.xheight')} ${n}${num[3]}`, tip: whyText(w) || t(num[2] as 'rc.xheight'), bad });
      return;
    }
    const rule = RULES.find(([re]) => re.test(w.code));
    if (!rule || seen.has(rule[2])) return;
    seen.add(rule[2]);
    out.push({ code: w.code, icon: rule[1], text: t(rule[2] as 'rc.classMix'), tip: whyText(w) || t(rule[2] as 'rc.classMix'), bad });
  };
  for (const w of match) push(w, false);
  for (const w of off) push(w, true);
  if (opts.viMissing && opts.viMissing > 0) out.push({ code: 'missing_vietnamese', icon: 'lang', text: `VI −${opts.viMissing}`, tip: t('pick.viMissing.note'), bad: true });
  else if (reasons.length > 0 && opts.viMissing === 0) out.push({ code: 'vi_ok', icon: 'check', text: 'VI', tip: t('rc.viOk'), bad: false });
  return out.slice(0, opts.max ?? 4);
}

/** Lý do đo được từ backend (`basis.reasons`: code + value + unit). Chỉ chip có nghĩa đầy đủ: số thật + đơn vị. */
export type BasisReason = { code: string; value: number; unit: string };
export function basisChips(reasons: readonly BasisReason[] = [], max = 5): ReasonChip[] {
  const num = (v: number) => (Math.abs(v) < 10 ? Math.round(v * 10) / 10 : Math.round(v));
  const out: ReasonChip[] = [];
  for (const r of reasons) {
    const mk = (icon: IconName, text: string, tip: string, bad = false) => out.push({ code: r.code, icon, text, tip, bad });
    switch (r.code) {
      case 'serif_vs_sans': if (r.value) mk('pair', t('rc.classMix'), t('rc.classMix')); break;
      case 'x_height_delta': mk('sliders', `Δ${t('rc.xheight')} ${num(r.value)}%`, t('rc.xheight')); break;
      case 'weight_delta': mk('sliders', `Δ${t('rc.weight')} ${Math.round(r.value)}`, t('rc.weight')); break;
      case 'width_delta': mk('sliders', `Δ${t('rc.width')} ${num(r.value)}%`, t('rc.width')); break;
      case 'vi_coverage': if (r.value > 0) mk('lang', `VI −${Math.round(r.value)}`, t('pick.viMissing.note'), true); else mk('check', 'VI', t('rc.viOk')); break;
      default: break; // mã lạ: không hiện nửa vời
    }
  }
  return out.slice(0, max);
}
