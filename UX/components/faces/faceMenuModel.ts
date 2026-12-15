// Nội dung menu ngữ cảnh cho một hoặc nhiều font. Thuần dữ liệu để kiểm thử: hành động thật nằm trong FaceActions.
import { createElement } from 'react';
import { Icon, type IconName } from '../sidebar/icons';
import type { CollectionDto, TagDto } from '../../api';
import type { FaceRow } from '../../features/library-grid/types';
import type { View } from '../../store/ui';
import type { MenuEntry } from '../ui/Menu';
import { t, formatNumber, tn } from '../../i18n';
import { arrangeMenu, menuItem } from './menuSpec';

export type FaceMenuActions = {
  openDetail(row: FaceRow): void;
  viewFamily(row: FaceRow): void;
  findSimilar(row: FaceRow): void;
  pairWith(row: FaceRow): void;
  compare?(rows: readonly FaceRow[]): void;
  pairThese?(rows: readonly FaceRow[]): void;
  setFavorite(rows: readonly FaceRow[], on: boolean): void;
  addToProject(rows: readonly FaceRow[], id: number, name: string): void;
  newProject(rows: readonly FaceRow[]): void;
  /** Thêm vào một Case (menu "Thêm vào…"). */
  addToCase?(rows: readonly FaceRow[], id: number, name: string): void;
  tag(rows: readonly FaceRow[], id: number, name: string): void;
  newTag(rows: readonly FaceRow[]): void;
  setActive(rows: readonly FaceRow[], on: boolean): void;
  reveal(row: FaceRow): void;
  copyNames(rows: readonly FaceRow[]): void;
  reanalyze(rows: readonly FaceRow[]): void;
  /** Chép vào Library (chỉ có khi backend hỗ trợ Library); menu hiện mục khi có font `libraryState === 'none'`. */
  copyToLibrary?(rows: readonly FaceRow[]): void;
  removeFromProject(rows: readonly FaceRow[], id: number): void;
};

export type FaceMenuCtx = {
  view: View;
  isFavorite(row: FaceRow): boolean;
  isActive(row: FaceRow): boolean;
  /** null = đang tải. */
  collections: readonly CollectionDto[] | null;
  /** Case đang có (menu "Thêm vào…" liệt kê cả Case); thiếu → không có nhóm Case. */
  cases?: readonly { id: number; name: string; faceCount: number }[] | null;
  tags: readonly TagDto[] | null;
  actions: FaceMenuActions;
  /** Mục riêng của nơi mở menu (vd. "Đặt vào vai" ở Pairing Studio): chèn lên đầu, cách phần chung bằng một đường kẻ. */
  extra?: readonly MenuEntry[];
};

/** Mục con "Thêm vào Pairing": danh sách Case; rỗng khi chưa có Case nào. */
export function pairingEntries(cases: readonly { id: number; name: string; faceCount: number }[], onPick: (id: number, name: string) => void): MenuEntry[] {
  return cases.map(c => ({ id: `case-${c.id}`, label: c.name, hint: String(c.faceCount), onSelect: () => onPick(c.id, c.name) }));
}

export const faceName = (r: Pick<FaceRow, 'family' | 'subfamily'>): string => `${r.family}${r.subfamily ? ` ${r.subfamily}` : ''}`;

export function projectEntries(rows: readonly FaceRow[], ctx: Pick<FaceMenuCtx, 'collections' | 'actions' | 'view'> & Partial<Pick<FaceMenuCtx, 'cases'>>): MenuEntry[] {
  const { collections, actions } = ctx;
  // Đang xem chính Font Set đó thì thêm vào là vô nghĩa.
  const here = ctx.view.startsWith('col:') ? Number(ctx.view.slice(4)) : null;
  const list: MenuEntry[] = collections === null
    ? [{ id: 'loading', label: t('faces.loading'), disabled: true }]
    : collections.filter(c => !c.smart).map(c => ({ id: `col-${c.id}`, label: c.name, hint: String(c.itemCount), disabled: c.id === here, reason: t('faces.hereReason'), onSelect: () => actions.addToProject(rows, c.id, c.name) }));
  const addCase = actions.addToCase;
  const caseList: MenuEntry[] = addCase && ctx.cases && ctx.cases.length
    ? [{ type: 'sep' as const, id: 'sep-case' }, { type: 'label' as const, id: 'lbl-case', text: 'Pairing' }, ...ctx.cases.map(c => ({ id: `case-${c.id}`, label: c.name, hint: String(c.faceCount), onSelect: () => addCase(rows, c.id, c.name) }))]
    : [];
  return [...list, ...(list.length ? [{ type: 'sep' as const, id: 'sep-new' }] : []), { id: 'new-project', label: t('faces.newProject'), onSelect: () => actions.newProject(rows) }, ...caseList];
}

const ico = (name: IconName) => createElement(Icon, { name, size: 15 });

export function buildFaceMenu(rows: readonly FaceRow[], ctx: FaceMenuCtx): MenuEntry[] {
  const { actions: a } = ctx;
  const n = rows.length;
  const one = n === 1 ? rows[0] : null;
  const head: MenuEntry[] = [];
  const body: MenuEntry[] = [];
  const tail: MenuEntry[] = [];
  if (ctx.extra?.length) head.push(...ctx.extra, { type: 'sep', id: 'sep-extra' });

  if (one) {
    body.push(
      menuItem('open', { onSelect: () => a.openDetail(one) }),
      menuItem('family', { onSelect: () => a.viewFamily(one) }),
      menuItem('similar', { onSelect: () => a.findSimilar(one) }),
      menuItem('pair', { onSelect: () => a.pairWith(one) }),
    );
  } else {
    head.push({ type: 'label', id: 'count', text: tn('faces.selectedN', { n: formatNumber(n) }) });
    if (a.compare && a.pairThese) body.push(
      menuItem('compare', { hint: '⇧C', onSelect: () => a.compare!(rows) }),
      menuItem('pair-these', { hint: '⇧P', onSelect: () => a.pairThese!(rows) }),
    );
  }

  const allFav = rows.every(ctx.isFavorite);
  body.push(menuItem('fav', { onSelect: () => a.setFavorite(rows, !allFav) }, { on: allFav }));
  body.push(menuItem('project', { items: projectEntries(rows, { ...ctx, cases: null }) }));
  if (a.addToCase && ctx.cases?.length) body.push(menuItem('pairing', { items: pairingEntries(ctx.cases, (id, name) => a.addToCase!(rows, id, name)) }));
  const tagItems: MenuEntry[] = ctx.tags === null
    ? [{ id: 'loading', label: t('faces.loading'), disabled: true }]
    : ctx.tags.map(t => ({ id: `tag-${t.id}`, label: t.name, hint: String(t.faceCount), onSelect: () => a.tag(rows, t.id, t.name) }));
  body.push(menuItem('tag', { items: [...tagItems, ...(tagItems.length ? [{ type: 'sep' as const, id: 'sep-tag' }] : []), { id: 'new-tag', label: t('faces.newTag'), onSelect: () => a.newTag(rows) }] }));

  const usable = rows.filter(r => !r.missing);
  const allActive = usable.length > 0 && usable.every(ctx.isActive);
  body.push(menuItem('activate', { disabled: usable.length === 0, reason: t('faces.missingFile'), onSelect: () => a.setActive(usable, !allActive) }, { on: allActive }));

  if (a.copyToLibrary && rows.some(r => r.libraryState === 'none' && !r.missing)) {
    body.push(menuItem('to-library', { onSelect: () => a.copyToLibrary!(rows) }));
  }
  body.push(menuItem('reanalyze', { disabled: usable.length === 0, reason: t('faces.missingFile'), onSelect: () => a.reanalyze(usable) }));
  body.push(menuItem('reveal', {
    disabled: !one || !one.path || one.missing, reason: !one ? t('faces.revealNeedOne') : t('faces.missingFile'),
    onSelect: () => { if (one) a.reveal(one); },
  }));
  body.push(menuItem('copy', { onSelect: () => a.copyNames(rows) }));
  // Smart Set tự tính thành viên từ luật: không gỡ từng font ra được.
  if (ctx.view.startsWith('col:') && !ctx.collections?.find(c => `col:${c.id}` === ctx.view)?.smart) {
    const id = Number(ctx.view.slice(4));
    tail.push({ id: 'unproject', icon: ico('minus'), label: t('faces.removeFromProject'), onSelect: () => a.removeFromProject(rows, id) });
  }
  return [...head, ...arrangeMenu(body), ...tail];
}
