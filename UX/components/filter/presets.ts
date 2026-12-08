// Nút chọn nhanh trên thanh trượt và khoảng số kiểu. Nhãn là thuật ngữ typo, giữ tiếng Anh.
export type Preset = { id: string; label: string; range: [number, number] };
export const WEIGHT_PRESETS: Preset[] = [{ id: 'light', label: 'Light', range: [100, 300] }, { id: 'regular', label: 'Regular', range: [400, 500] }, { id: 'bold', label: 'Bold', range: [600, 900] }];
export const WIDTH_PRESETS: Preset[] = [{ id: 'condensed', label: 'Condensed', range: [1, 4] }, { id: 'normal', label: 'Normal', range: [5, 5] }, { id: 'wide', label: 'Wide', range: [6, 9] }];
/** x-height / em. */
export const XHEIGHT_PRESETS: Preset[] = [{ id: 'low', label: 'Low', range: [0, 0.45] }, { id: 'moderate', label: 'Moderate', range: [0.45, 0.52] }, { id: 'high', label: 'High', range: [0.52, 1] }];
/** slant_deg: âm = nghiêng phải (italic), dương = nghiêng trái (backslant); xem axes/stroke.rs. */
export const BACKSLANT: [number, number] = [1, 90];
export const STYLE_RANGES: Array<[number, number]> = [[1, 1], [2, 4], [5, 8], [9, 15], [16, 31], [32, 9999]];
export const styleRangeLabel = (r: readonly [number, number]): string => (r[0] === r[1] ? String(r[0]) : r[1] >= 9999 ? `${r[0]}+` : `${r[0]}–${r[1]}`);

export const TRAITS = ['stencil', 'inline_outline', 'rounded', 'fat_face', 'pixel', 'decorative', 'reverse_contrast'] as const;
/** Hai trait này nằm ở mục Contrast của Properties. */
export const CONTRAST_TRAITS = ['monoline', 'high_contrast'] as const;
export const ALL_TRAITS: readonly string[] = [...TRAITS, ...CONTRAST_TRAITS];
