import type { ClassSignalDto } from '../../bindings';
import { formatDecimal, formatNumber, t, type I18nKey } from '../../i18n';

/** Số đo nào hiện ra cho người dùng, và làm tròn thế nào (các tỉ lệ chân chữ không có nghĩa với người thiết kế nên không hiện). */
const SHOWN: Record<string, (a: number[]) => string> = {
  slant: a => formatNumber(Math.round(a[0] ?? 0)), slant_mild: a => formatNumber(Math.round(a[0] ?? 0)),
  connect_high: a => formatNumber(Math.round(a[0] ?? 0)), connect_mid: a => formatNumber(Math.round(a[0] ?? 0)),
  xheight_low: a => formatDecimal(a[0] ?? 0, 2), xheight_high: a => formatDecimal(a[0] ?? 0, 2),
  contrast_high: a => formatDecimal(a[0] ?? 0, 1),
  aperture_closed: a => formatNumber(Math.round(a[0] ?? 0)), stress_tilted: a => formatNumber(Math.round(a[0] ?? 0)),
};

/** Lý do một tín hiệu đo dưới dạng câu người dùng đọc được; không có `key` (nguồn khác, bản cũ) thì dùng `detail` của backend. */
export function signalReason(s: ClassSignalDto): string {
  if (!s.key) return s.detail;
  const key = `class.sig.${s.key}` as I18nKey;
  const text = t(key, { a: SHOWN[s.key]?.(s.args ?? []) ?? '' });
  return text === key ? s.detail : text;
}

/** Tối đa `n` lý do mạnh nhất (theo trọng số), mỗi lý do kèm class mà nó ủng hộ. */
export function topSignals(signals: readonly ClassSignalDto[], n = 3): ClassSignalDto[] {
  return [...signals].sort((x, y) => y.weight - x.weight).slice(0, n);
}
