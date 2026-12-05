/** Phân loại giấy phép của font từ chuỗi trong bảng name (nameID 13). Chỉ để HIỂN THỊ gợi ý, không chặn việc dùng font ("công cụ, không phải người gác cổng"). */
export type LicenseKind = 'open' | 'review' | 'unknown';

const OPEN = /\b(OFL|SIL\b|Open Font|Apache|Ubuntu Font|CC0|CC-BY|Creative Commons|Public Domain|MIT\b|GPL\b|Bitstream Vera)/i;

export function licenseKind(text: string | null | undefined): LicenseKind {
  const s = (text ?? '').trim();
  if (!s) return 'unknown';
  return OPEN.test(s) ? 'open' : 'review';
}
