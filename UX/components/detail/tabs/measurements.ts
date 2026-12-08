import { termName } from '../../ui/termNames';
import { t, formatDecimal, localeTag } from '../../../i18n';
// Nhãn UI cho các phép đo canonical. Đơn vị thực tế của từng reading do Rust trả.
/** Nhãn trục = tên EN dùng chung với Compare (components/ui/termNames.ts); phần tiếng Việt nằm ở gloss trong TermTip. */
const AXIS_KEYS = ['x_height', 'weight', 'serif', 'stress', 'slant', 'x_height_em', 'x_height_cap', 'cap_height_em', 'ascender_em', 'descender_em', 'stem', 'darkness', 'contrast', 'contrast_h', 'stress_deg', 'slant_deg', 'aperture', 'aperture_e', 'width', 'mean_advance', 'width_cv', 'spacing', 'serif_foot', 'counter', 'terminal', 'a_storeys', 'g_storeys'];
export const AXIS_META: Record<string, { label: string }> = Object.fromEntries(AXIS_KEYS.map(k => [k, { label: termName(k) }]));
export const unitLabels = (): Record<string, string> => ({
  em: 'em', deg: '°', cap_height_ratio: '× cap-height', x_height_ratio: '× x-height', area_ratio: t('unit.area_ratio'), ratio: t('unit.ratio'),
});
export const precisionFor = (unit: string | null | undefined): number => unit === 'deg' ? 1 : 3;
export function roundedValue(value: number, unit: string | null | undefined, direction: 'nearest' | 'down' | 'up' = 'nearest'): number {
  const digits = precisionFor(unit);
  // Dịch dấu thập phân qua exponent để 1.001 × 1000 không thành 1000.9999999999.
  const [coefficient, exponent = '0'] = String(value).split('e');
  const shifted = Number(`${coefficient}e${Number(exponent) + digits}`);
  const integer = direction === 'down' ? Math.floor(shifted) : direction === 'up' ? Math.ceil(shifted) : Math.round(shifted);
  return integer / 10 ** digits;
}
export const numberText = (value: number, unit?: string | null): string => formatDecimal(value, precisionFor(unit));
/** Số của ba trục chính trong bộ lọc: x-height theo % em, contrast dạng 1:N (mảnh : đậm), slant theo độ. null = trục khác. */
export function plainAxisValue(axis: string): ((v: number) => string) | null {
  if (axis === 'x_height_em') return v => `${formatDecimal(v * 100, 0)}%`;
  if (axis === 'contrast') return v => `1:${formatDecimal(v, 1)}`;
  if (axis === 'slant_deg') return v => `${formatDecimal(v, 1)}°`;
  return null;
}
export const unitText = (unit: string | null): string => unit ? unitLabels()[unit] ?? unit : '';
/** Cách in số đo ở Studio (ô trên trang, bảng Số đo, so sánh font): x-height, cap height theo % em và contrast dạng 1:N như bộ lọc; `raw` = số em gốc cho tooltip. */
export function studioMetric(key: string, v: number, unit: string | null): { value: string; unit: string; raw: string | null } {
  const ofEm = key === 'x_height_em' || key === 'cap_height_em';
  const plain = ofEm ? plainAxisValue('x_height_em') : key === 'contrast' || key === 'contrast_h' ? plainAxisValue('contrast') : null;
  if (!plain) return { value: numberText(v, unit), unit: unitText(unit), raw: null };
  return { value: plain(v), unit: '', raw: ofEm ? `${numberText(v, 'em')} em` : null };
}
