// MỘT bảng định nghĩa cho menu font (buildFaceMenu) và menu họ (FamilyGrid): id → icon, nhãn, nhóm, thứ tự.
// Hai menu chỉ khác ở hành động; mục chung luôn cùng icon, nhãn và vị trí. Thêm/đổi mục chung ở đây, đừng chép chuỗi nơi khác.
import { createElement } from 'react';
import { Icon, type IconName } from '../sidebar/icons';
import type { MenuEntry } from '../ui/Menu';
import { t } from '../../i18n';

export type MenuId = 'open' | 'family' | 'similar' | 'pair' | 'compare' | 'pair-these' | 'fav' | 'project' | 'pairing' | 'tag' | 'activate' | 'to-library' | 'reanalyze' | 'reveal' | 'copy';
/** nav = đi tới / so sánh; main = thao tác chính; file = thao tác trên file. */
type Group = 'nav' | 'main' | 'file';
type Spec = { icon: IconName; group: Group; label(on?: boolean, family?: boolean, multi?: boolean): string };

export const MENU_SPEC: Record<MenuId, Spec> = {
  open: { icon: 'info', group: 'nav', label: () => t('faces.open') },
  family: { icon: 'family', group: 'nav', label: () => t('sim.viewFamily') },
  similar: { icon: 'similar', group: 'nav', label: () => t('faces.similar') },
  pair: { icon: 'pair', group: 'nav', label: () => t('faces.pair') },
  compare: { icon: 'compare', group: 'nav', label: () => t('topbar.compare') },
  'pair-these': { icon: 'pair', group: 'nav', label: () => t('topbar.pairThese') },
  fav: { icon: 'star', group: 'main', label: on => t(on ? 'faces.unfav' : 'faces.fav') },
  project: { icon: 'plus', group: 'main', label: () => t('faces.addToProject') },
  pairing: { icon: 'pair', group: 'main', label: () => t('faces.addToPairing') },
  tag: { icon: 'tag', group: 'main', label: () => t('faces.tag') },
  activate: { icon: 'power', group: 'main', label: (on, family, multi) => (family ? t(multi ? (on ? 'fam.offAll' : 'fam.onAll') : on ? 'fam.off' : 'fam.on') : t(on ? 'faces.deactivate' : 'faces.activate')) },
  'to-library': { icon: 'book', group: 'main', label: () => t('lib.copy.menu') },
  reanalyze: { icon: 'refresh', group: 'file', label: () => t('faces.reanalyze') },
  reveal: { icon: 'folder', group: 'file', label: () => t('faces.reveal') },
  copy: { icon: 'copy', group: 'file', label: () => t('faces.copyName') },
};
export const MENU_ORDER = Object.keys(MENU_SPEC) as MenuId[];

/** Mục menu từ bảng chung: icon + nhãn theo id; nơi gọi chỉ thêm hành động và trạng thái. `on` = trạng thái đang bật (đổi nhãn Yêu thích/Kích hoạt). */
export function menuItem(id: MenuId, rest: Omit<Extract<MenuEntry, { id: string; label: string }>, 'id' | 'label' | 'icon' | 'type'>, opts: { on?: boolean; family?: boolean; multi?: boolean } = {}): MenuEntry {
  const s = MENU_SPEC[id];
  return { id, icon: createElement(Icon, { name: s.icon, size: 15 }), label: s.label(opts.on, opts.family, opts.multi), ...rest };
}

/** Xếp các mục chung theo thứ tự của bảng và chèn đường kẻ giữa các nhóm (sep-nav, sep-file). Mục lạ giữ nguyên thứ tự, đứng sau. */
export function arrangeMenu(entries: readonly MenuEntry[]): MenuEntry[] {
  const known = entries.filter(e => 'id' in e && e.id && e.id in MENU_SPEC) as Extract<MenuEntry, { id: string }>[];
  const other = entries.filter(e => !known.includes(e as never));
  known.sort((a, b) => MENU_ORDER.indexOf(a.id as MenuId) - MENU_ORDER.indexOf(b.id as MenuId));
  const out: MenuEntry[] = [];
  let last: Group | null = null;
  for (const e of known) {
    const g = MENU_SPEC[e.id as MenuId].group;
    if (last && g !== last && (g === 'main' || g === 'file') && !(last === 'nav' && g === 'file')) out.push({ type: 'sep', id: g === 'file' ? 'sep-file' : 'sep-nav' });
    else if (last === 'nav' && g === 'file') out.push({ type: 'sep', id: 'sep-file' });
    out.push(e); last = g;
  }
  return [...out, ...other];
}
