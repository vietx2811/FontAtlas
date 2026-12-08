// Tạo bởi tools/design/measure_wordmark_fonts.py. Không sửa tay.
export type WordmarkFont = { family: string; weight: number; upm: number; xHeight: number; capHeight: number };
/** Newsreader 500, đỉnh phẳng của 'x' = 885, đỉnh phẳng chữ hoa ('H') = 1352 trên 2000/em. Giấy phép: public/fonts/OFL-Newsreader.txt. */
export const SERIF: WordmarkFont = { family: 'Newsreader', weight: 500, upm: 2000, xHeight: 885, capHeight: 1352 };
/** Inter 600, đỉnh phẳng của 'x' = 1118, đỉnh phẳng chữ hoa ('H') = 1490 trên 2048/em. Giấy phép: public/fonts/OFL-Inter.txt. */
export const SANS: WordmarkFont = { family: 'Inter', weight: 600, upm: 2048, xHeight: 1118, capHeight: 1490 };
/** JetBrains Mono 500, đỉnh phẳng của 'x' = 550, đỉnh phẳng chữ hoa ('H') = 730 trên 1000/em. Giấy phép: public/fonts/OFL-JetBrainsMono.txt. */
export const MONO: WordmarkFont = { family: 'JetBrains Mono', weight: 500, upm: 1000, xHeight: 550, capHeight: 730 };
