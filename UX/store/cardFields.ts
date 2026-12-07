import { create } from 'zustand';
import type { Api } from '../api';
import type { CardDensity } from '../features/library-grid/types';

export const CARD_DENSITY_KEY = 'ui.card_density';
export const DEFAULT_CARD_DENSITY: CardDensity = 'compact';
const parseDensity = (raw: string | null | undefined): CardDensity => (raw === 'comfortable' ? 'comfortable' : DEFAULT_CARD_DENSITY);

/** Thông tin hiện trên thẻ font (spec library-view-options A3). Lát L4: các trường đã có dữ liệu trong `FaceRow`. */
export const CARD_FIELD_ORDER = ['style', 'tags', 'format', 'langMissing', 'variable', 'license'] as const;
export type CardField = (typeof CARD_FIELD_ORDER)[number];
export const DEFAULT_CARD_FIELDS: readonly CardField[] = ['style', 'tags', 'format', 'langMissing'];
/** Bản v1 chỉ lưu format/variable; dòng kiểu, tag và cảnh báo thiếu ký tự khi đó luôn hiện → khi nâng lên v2 giữ chúng bật. */
const V1_ALWAYS_ON: readonly CardField[] = ['style', 'tags', 'langMissing'];
export const CARD_FIELDS_KEY = 'ui.card_fields';
const PERSIST_MS = 400;
const known = (x: unknown): x is CardField => typeof x === 'string' && (CARD_FIELD_ORDER as readonly string[]).includes(x);
/** Chuẩn hoá theo thứ tự cố định, bỏ khoá lạ và trùng (khoá 'lang' của bản cũ bị bỏ). */
const normalize = (xs: readonly unknown[]): CardField[] => CARD_FIELD_ORDER.filter(k => xs.includes(k));

/** Dữ liệu hỏng, phiên bản lạ hoặc thiếu → mặc định (không báo lỗi). */
export function parseCardFields(raw: string | null | undefined): CardField[] {
  if (!raw) return [...DEFAULT_CARD_FIELDS];
  try {
    const o = JSON.parse(raw) as { v?: unknown; fields?: unknown };
    if (!Array.isArray(o?.fields)) return [...DEFAULT_CARD_FIELDS];
    if (o.v === 1) return normalize([...o.fields.filter(known), ...V1_ALWAYS_ON]);
    if (o.v !== 2) return [...DEFAULT_CARD_FIELDS];
    return normalize(o.fields.filter(known));
  } catch { return [...DEFAULT_CARD_FIELDS]; }
}
export const serializeCardFields = (f: readonly CardField[]): string => JSON.stringify({ v: 2, fields: normalize(f) });

type State = { fields: CardField[]; density: CardDensity; setDensity(d: CardDensity): void; set(f: readonly CardField[]): void; toggle(k: CardField): void; reset(): void };
export const useCardFields = create<State>()((set, get) => ({
  fields: [...DEFAULT_CARD_FIELDS],
  density: DEFAULT_CARD_DENSITY,
  setDensity: density => set({ density }),
  set: f => set({ fields: normalize(f) }),
  toggle: k => set({ fields: normalize(get().fields.includes(k) ? get().fields.filter(x => x !== k) : [...get().fields, k]) }),
  reset: () => set({ fields: [...DEFAULT_CARD_FIELDS], density: DEFAULT_CARD_DENSITY }),
}));

/**
 * Đọc `ui.card_fields` rồi ghi ngược (debounce) khi đổi. Trả hàm dừng; dừng (unmount) hoặc đóng cửa sổ / ẩn tab
 * (`pagehide`, `visibilitychange`) thì ghi NGAY phần còn treo. `written` chỉ cập nhật sau khi ghi thành công, nên lỗi được thử lại ở lần đổi sau.
 */
export async function hydrateCardFields(api: Api): Promise<() => void> {
  try { useCardFields.getState().set(parseCardFields(await api.getSetting(CARD_FIELDS_KEY))); } catch { useCardFields.getState().reset(); }
  try { useCardFields.getState().setDensity(parseDensity(await api.getSetting(CARD_DENSITY_KEY))); } catch { /* giữ mặc định */ }
  let writtenDensity = useCardFields.getState().density;
  let written = serializeCardFields(useCardFields.getState().fields); let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer); timer = undefined;
    const density = useCardFields.getState().density;
    if (density !== writtenDensity) api.setSetting(CARD_DENSITY_KEY, density).then(() => { writtenDensity = density; }, e => console.warn('set_setting failed', e));
    const json = serializeCardFields(useCardFields.getState().fields);
    if (json === written) return;
    api.setSetting(CARD_FIELDS_KEY, json).then(() => { written = json; }, e => console.warn('set_setting failed', e));
  };
  const unsub = useCardFields.subscribe(() => { clearTimeout(timer); timer = setTimeout(flush, PERSIST_MS); });
  const onHide = () => { if (document.visibilityState === 'hidden' || document.visibilityState === undefined) flush(); };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', onHide);
  return () => { unsub(); window.removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', onHide); flush(); };
}
