import type { MenuEntry } from '../ui/Menu';
import { t } from '../../i18n';

/** Mục Sidebar có menu chuột phải (spec library-view-options C6). Tất cả / Yêu thích / Trùng lặp không có menu. */
export type SidebarMenuKind = 'source' | 'library' | 'collection' | 'tag' | 'recent' | 'active' | 'compare' | 'case';

export type SidebarMenuCtx = {
  open(): void;
  /** Nguồn */
  sourceAvailable?: boolean; /** Font lẻ: không có thư mục để mở hay quét lại (không phải "chưa kết nối"). */ sourceLoose?: boolean; /** Đọc được file của nguồn (kể cả font lẻ). */ sourceAvailableForRead?: boolean; hasPath?: boolean; scanning?: boolean; reveal?(): void; rescan?(): void; removeSource?(): void;
  /** Nguồn trên ổ cloud: số font chưa tải về, đang tải hay không, hành động Tải về máy / Huỷ. */
  cloudSource?: boolean; cloudLeft?: number; downloading?: boolean; downloadCloud?(): void; cancelDownload?(): void;
  /** Đọc lại và đo lại mọi font của nguồn / Library. */
  reanalyze?(): void;
  /** Dự án */
  rename?(): void; activateAll?(): void; /** Số font trong dự án (itemCount). */ colSize?: number; deactivateAll?(): void; /** Số font ĐANG BẬT trong dự án; chưa biết (đang đếm) → undefined. */ colActive?: number; remove?(): void;
  /** Thẻ */
  filterByTag?(): void; /** Thẻ này đang là bộ lọc: mục menu đổi thành "Bỏ lọc thẻ". */ tagOn?: boolean; renameTag?(): void; deleteTag?(): void;
  /** Gần đây */
  recentCount?: number; clearRecent?(): void;
  /** Đang bật */
  activeCount?: number;
  /** Đang so sánh */
  closeSession?(): void;
  /** Case: B5 "Mở cùng app…". */
  openWithApp?(): void;
};

const open = (c: SidebarMenuCtx): MenuEntry => ({ id: 'open', label: t('smenu.open'), onSelect: c.open });
const sep: MenuEntry = { type: 'sep' };

/** Hàm thuần: mô hình menu theo loại mục. Mục không dùng được vẫn hiện, xám, kèm lý do. */
export function buildSidebarMenu(kind: SidebarMenuKind, c: SidebarMenuCtx): MenuEntry[] {
  switch (kind) {
    case 'source': return [
      open(c),
      { id: 'reveal', label: t('smenu.reveal'), disabled: !!c.sourceLoose || !c.sourceAvailable || !c.hasPath, reason: c.sourceLoose ? t('smenu.reveal.loose') : !c.sourceAvailable ? t('smenu.reveal.off') : t('smenu.reveal.nopath'), onSelect: c.reveal },
      { id: 'rescan', label: t('smenu.rescan'), disabled: !!c.scanning || !!c.sourceLoose || !c.sourceAvailable, reason: c.scanning ? t('smenu.rescan.busy') : c.sourceLoose ? t('smenu.rescan.loose') : t('smenu.rescan.off'), onSelect: c.rescan },
      { id: 'reanalyze', label: t('faces.reanalyze'), disabled: !c.sourceAvailableForRead, reason: t('smenu.reanalyze.off'), onSelect: c.reanalyze },
      ...(c.cloudSource ? [{
        id: 'download', label: c.downloading ? t('cdl.menu.cancel') : t('cdl.menu'),
        disabled: !c.sourceAvailable || (!c.downloading && !(c.cloudLeft && c.cloudLeft > 0)),
        reason: !c.sourceAvailable ? t('smenu.download.off') : t('cdl.menu.none'),
        onSelect: c.downloading ? c.cancelDownload : c.downloadCloud,
      }] : []),
      sep,
      { id: 'remove', label: t('smenu.removeSource'), danger: true, disabled: !!c.scanning, reason: t('smenu.removeSource.busy'), onSelect: c.removeSource },
    ];
    case 'library': return [open(c), { id: 'reanalyze', label: t('smenu.reanalyze'), onSelect: c.reanalyze }];
    case 'collection': return [
      open(c),
      { id: 'rename', label: t('smenu.rename'), hint: 'F2', onSelect: c.rename },
      { id: 'activate', label: c.colSize === undefined ? t('smenu.activateAll') : t('smenu.activateAllN', { n: c.colSize }), disabled: c.colSize === 0, reason: t('smenu.activateAll.empty'), onSelect: c.activateAll },
      { id: 'deactivate', label: c.colActive === undefined ? t('smenu.deactivateAll') : t('smenu.deactivateAllN', { n: c.colActive }), disabled: c.colActive === 0, reason: t('smenu.noneActive'), onSelect: c.deactivateAll },
      sep,
      { id: 'delete', label: t('smenu.deleteCollection'), danger: true, onSelect: c.remove },
    ];
    case 'tag': return [
      { id: 'filter', label: c.tagOn ? t('smenu.clearTag') : t('smenu.filterTag'), onSelect: c.filterByTag },
      // Tag hệ thống: không có Đổi tên / Xoá (ẩn hẳn, không phải xám)
      ...(c.renameTag ? [{ id: 'rename', label: t('smenu.rename'), hint: 'F2', onSelect: c.renameTag }] : []),
      ...(c.deleteTag ? [sep, { id: 'delete', label: t('smenu.deleteTag'), danger: true, onSelect: c.deleteTag }] : []),
    ];
    case 'recent': return [open(c), sep, { id: 'clear', label: t('smenu.clearRecent'), danger: true, disabled: !c.recentCount, reason: t('smenu.empty'), onSelect: c.clearRecent }];
    case 'active': return [open(c), sep, { id: 'off', label: c.activeCount === undefined ? t('smenu.deactivateAll') : t('smenu.deactivateAllN', { n: c.activeCount }), disabled: c.activeCount === 0, reason: t('smenu.empty'), onSelect: c.deactivateAll }];
    case 'case': return [open(c), { id: 'rename', label: t('smenu.rename'), hint: 'F2', onSelect: c.rename }, sep, { id: 'openWith', label: t('case.openWith'), onSelect: c.openWithApp }];
    case 'compare': return [{ id: 'resume', label: t('smenu.resume'), onSelect: c.open }, sep, { id: 'close', label: t('smenu.closeSession'), onSelect: c.closeSession }];
  }
}

/** Số font từ đó hỏi xác nhận trước khi tắt hàng loạt. */
export const CONFIRM_DEACTIVATE_FROM = 50;
/** Số font từ đó hỏi xác nhận trước khi bật hàng loạt (spec C6). */
export const CONFIRM_ACTIVATE_FROM = 200;

/** Số font từ đó hỏi xác nhận trước khi phân tích lại cả Library. */
export const CONFIRM_REANALYZE_FROM = 1000;
