import { APEX_TRAITS } from '../../filter/apex';

/** Nhóm của tab Anatomy: mỗi nhóm một lưới. `axes` = khoá số đo (pipeline cũ); `traits` = đặc trưng anatomy2 (hình dạng). */
export type AnatomyGroup = { id: string; term: string; axes: readonly string[]; traits: readonly string[] };

export const ANATOMY_GROUPS: readonly AnatomyGroup[] = [
  { id: 'proportions', term: 'grp_proportions', axes: ['x_height_em', 'x_height_cap', 'cap_height_em', 'ascender_em', 'descender_em', 'width', 'mean_advance', 'width_cv', 'spacing'], traits: [] },
  { id: 'stroke', term: 'grp_stroke', axes: ['stem', 'darkness', 'contrast', 'contrast_h', 'stress_deg', 'slant_deg', 'serif_foot'], traits: [] },
  { id: 'counters', term: 'grp_counters', axes: ['counter', 'aperture', 'aperture_e', 'terminal'], traits: [] },
  { id: 'structure', term: 'grp_structure', axes: ['a_storeys', 'g_storeys'], traits: ['a_storey', 'g_storey', 'q_tail', 'm_legs', 'cap_i_bars', 'dot_shape'] },
  { id: 'apexes', term: 'grp_apexes', axes: [], traits: [...APEX_TRAITS] },
  { id: 'figures', term: 'grp_figures', axes: [], traits: ['figures_default', 'zero_style', 'one_flag', 'four_top', 'seven_bar'] },
];
/** Số đo kiểu cũ ↔ đặc trưng anatomy2 cùng nghĩa: đã có anatomy2 thì chỉ hiện anatomy2 (không hiện hai nguồn mâu thuẫn). */
export const LEGACY_OF: Record<string, string> = { a_storeys: 'a_storey', g_storeys: 'g_storey' };
export const OTHER_GROUP: AnatomyGroup = { id: 'other', term: 'grp_other', axes: [], traits: [] };
