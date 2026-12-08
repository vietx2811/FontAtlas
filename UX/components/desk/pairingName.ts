import type { Api, CaseDto, CaseSettingsDto } from '../../api';

/** Tên tự đặt gần nhất của một Pairing. Tên hiện tại còn khớp = người dùng chưa sửa → được đặt lại theo font. */
const key = (id: number) => `ui.pairing_auto.${id}`;
const MAX = 60;

export const markAutoName = (api: Api, c: { id: number; name: string }): Promise<void> => api.setSetting(key(c.id), c.name).catch(() => undefined);

/** Pairing mới: tên mặc định của backend ("Pairing N"), đánh dấu để đổi theo font khi đã có hai vai. */
export async function createPairing(api: Api, settings?: CaseSettingsDto): Promise<CaseDto> {
  const c = await api.createCase(undefined, undefined, settings);
  await markAutoName(api, c);
  return c;
}

/** Tên theo hai font chính của Combo chính (Display, Body trước); chưa đủ hai vai có font → null. */
export function suggestedName(c: CaseDto): string | null {
  const combo = c.combos.find(x => x.isMain) ?? c.combos[0];
  const rank = (r: string) => (r.toLowerCase() === 'display' ? 0 : r.toLowerCase() === 'body' ? 1 : 2);
  const filled = (combo?.slots ?? []).filter(s => !s.missing).map((s, i) => ({ s, i })).sort((a, b) => rank(a.s.role) - rank(b.s.role) || a.i - b.i);
  if (filled.length < 2) return null;
  const families = [...new Set(filled.map(x => x.s.row.family))].slice(0, 2);
  return families.join(' + ').slice(0, MAX);
}

/** Đổi tên theo font nếu Pairing vẫn mang tên tự đặt. Trả tên mới, hoặc null nếu giữ nguyên. */
export async function applyAutoName(api: Api, id: number): Promise<string | null> {
  const stored = await api.getSetting(key(id));
  if (stored == null) return null;
  const c = await api.getCase(id); // đọc mới: người dùng có thể vừa đổi tên ở thanh bên
  const base = suggestedName(c);
  if (c.name !== stored || !base) return null;
  const others = new Set((await api.listCases()).filter(x => x.id !== id).map(x => x.name));
  let name = base;
  for (let n = 2; others.has(name); n++) name = `${base} ${n}`;
  if (name === c.name) return null;
  const next = await api.updateCase(id, { name });
  await markAutoName(api, next);
  return next.name;
}
