// Cơ sở ghép: những gì người dùng chỉnh để Studio gợi ý theo đúng ý. Giữ ở FE; các trường mới (languages, contrast_axes,
// personality) chỉ gửi cho backend khi 08 công bố DTO tương ứng — xem `basisRequest`.
export type Level = 'similar' | 'moderate' | 'contrast';
export const LEVELS: readonly Level[] = ['similar', 'moderate', 'contrast'];
export type AxisId = 'class' | 'weight' | 'xheight';
export const AXES: readonly AxisId[] = ['class', 'weight', 'xheight'];
export const PERSONALITIES = ['sincerity', 'excitement', 'competence', 'sophistication', 'ruggedness'] as const;
export type Personality = (typeof PERSONALITIES)[number];

export type Basis = {
  axes: Partial<Record<AxisId, Level>>;
  personality: Personality | null;
  languages: string[]; // mã script: latin, vietnamese, cyrillic…
};
export const EMPTY_BASIS: Basis = { axes: {}, personality: null, languages: [] };

/** Số mục đã chỉnh (hiện trên nút Cơ sở ghép). */
export const basisCount = (b: Basis): number => Object.keys(b.axes).length + (b.personality ? 1 : 0) + (b.languages.length ? 1 : 0);

export const setAxis = (b: Basis, axis: AxisId, level: Level | null): Basis => {
  const axes = { ...b.axes };
  if (level === null || axes[axis] === level) delete axes[axis]; else axes[axis] = level;
  return { ...b, axes };
};
export const togglePersonality = (b: Basis, p: Personality): Basis => ({ ...b, personality: b.personality === p ? null : p });
export const toggleLanguage = (b: Basis, code: string): Basis => ({ ...b, languages: b.languages.includes(code) ? b.languages.filter(x => x !== code) : [...b.languages, code] });

/** Lọc cứng theo ngôn ngữ ở FE: giữ font có MỌI script đã chọn (font chưa có `scripts` thì giữ, không đoán). */
export function keepLanguages<T extends { row: { scripts?: string[] } }>(items: readonly T[], languages: readonly string[]): T[] {
  if (!languages.length) return [...items];
  return items.filter(i => !i.row.scripts || languages.every(l => i.row.scripts!.includes(l)));
}
