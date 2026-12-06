// Giải phẫu chữ: 4 đặc trưng apex (đỉnh A, M; đáy V, W) × 3 mã. Glyph minh hoạ vẽ bằng currentColor nên đúng ở light/dark.
export const APEX_TRAITS = ['apex_a', 'apex_m', 'apex_v', 'apex_w'] as const;
export const APEX_CODES = ['pointed', 'flat', 'round'] as const;
export type ApexTrait = (typeof APEX_TRAITS)[number];
export type ApexCode = (typeof APEX_CODES)[number];
export const isApexTrait = (id: string): id is ApexTrait => (APEX_TRAITS as readonly string[]).includes(id);

// Hộp 24×24: chỉ vẽ phần ĐỈNH (A, M) hoặc ĐÁY (V, W) phóng to để ba mã khác nhau rõ ngay ở cỡ chip.
const PATHS: Record<ApexTrait, Record<ApexCode, string>> = {
  apex_a: {
    pointed: 'M3 22L12 3L21 22',
    flat: 'M3 22L9 3H15L21 22',
    round: 'M3 22L8 10Q12 -1 16 10L21 22',
  },
  apex_m: {
    pointed: 'M2 22L7 4L12 16L17 4L22 22',
    flat: 'M2 22L5 4H9L12 14L15 4H19L22 22',
    round: 'M2 22L5 10Q7 1 9.5 9L12 15L14.5 9Q17 1 19 10L22 22',
  },
  apex_v: {
    pointed: 'M3 2L12 21L21 2',
    flat: 'M3 2L9 21H15L21 2',
    round: 'M3 2L8 14Q12 25 16 14L21 2',
  },
  apex_w: {
    pointed: 'M2 2L7 20L12 8L17 20L22 2',
    flat: 'M2 2L5 20H9L12 9L15 20H19L22 2',
    round: 'M2 2L5 14Q7 23 9.5 15L12 9L14.5 15Q17 23 19 14L22 2',
  },
};

export function ApexGlyph({ trait, code, size = 22 }: { trait: ApexTrait; code: ApexCode; size?: number }): React.JSX.Element {
  return (
    <svg className="fa-apex-glyph" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[trait][code]} />
    </svg>
  );
}
