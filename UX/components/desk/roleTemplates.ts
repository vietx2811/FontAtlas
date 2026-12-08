import type { Api } from '../../api';
import type { ComboDto, ComboRoleDto } from '../../bindings';
import { presetKey } from './deskRoles';

/** Template vai (SPEC §9): mục trong dropdown combo. */
export const TEMPLATES = {
  editorial: ['display', 'subheading', 'body', 'caption'],
  ui: ['heading', 'body', 'label', 'numerals'],
  brand: ['display', 'accent', 'body'],
  poster: ['display', 'subheading'],
} as const satisfies Record<string, readonly string[]>;
export type TemplateId = keyof typeof TEMPLATES;

/**
 * Đổi bộ vai theo template mà không mất font: thêm vai còn thiếu, bỏ vai TRỐNG ngoài template,
 * vai đã có font luôn được giữ (xếp sau các vai của template).
 */
export async function applyTemplate(api: Api, combo: ComboDto, id: TemplateId): Promise<ComboDto> {
  const want: readonly string[] = TEMPLATES[id];
  const keyOf = (r: ComboRoleDto) => presetKey(r) ?? r;
  let c = combo;
  for (const s of combo.slots) if (!c.roles.includes(s.role)) c = await api.addComboRole(c.id, s.role);
  for (const r of want) if (!c.roles.some(x => keyOf(x) === r)) c = await api.addComboRole(c.id, r);
  for (const r of [...c.roles]) if (!want.includes(keyOf(r)) && !c.slots.some(s => s.role === r)) c = await api.removeComboRole(c.id, r);
  const head = want.map(w => c.roles.find(r => keyOf(r) === w)!).filter(Boolean);
  return api.reorderComboRoles(c.id, [...head, ...c.roles.filter(r => !head.includes(r))]);
}
