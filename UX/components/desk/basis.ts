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
export const basisCount = (b: Basis): number => Object.keys(b.axes).length + (b.languages.length ? 1 : 0) + (b.personality ? 1 : 0);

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

const ISO_15924: Record<string, string> = { cyrl: 'Cyrl', grek: 'Grek', arab: 'Arab', hebr: 'Hebr', deva: 'Deva', thai: 'Thai', jpan: 'Jpan', hans: 'Hans', hang: 'Hang' };
/** Phần cơ sở gửi cho backend: ngôn ngữ (ISO 15924; Latn và Việt không gửi vì Latn không lọc, Việt đã có projectVi/viOnly) và 3 trục tương phản. Tính cách (Aaker): một chiều, gửi `{dim}`; chiều không có trong mô hình thì backend không lọc và báo unavailableAxes. */
export function basisRequest(b: Basis): { languages?: string[]; contrastAxes?: { class: Level | null; weight: Level | null; xHeight: Level | null; personality: { dim: Personality } | null } } {
  const languages = b.languages.flatMap(l => (ISO_15924[l] ? [ISO_15924[l]] : []));
  const a = b.axes;
  const any = a.class || a.weight || a.xheight || b.personality;
  return {
    ...(languages.length ? { languages } : {}),
    ...(any ? { contrastAxes: { class: a.class ?? null, weight: a.weight ?? null, xHeight: a.xheight ?? null, personality: b.personality ? { dim: b.personality } : null } } : {}),
  };
}
