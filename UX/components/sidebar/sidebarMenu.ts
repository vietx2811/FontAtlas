import type { MenuEntry } from '../ui/Menu';
import { t } from '../../i18n';

/** Mục Sidebar có menu chuột phải (spec library-view-options C6). Tất cả / Yêu thích / Trùng lặp không có menu. */
export type SidebarMenuKind = 'source' | 'library' | 'collection' | 'tag' | 'recent' | 'active' | 'compare' | 'case' | 'favorites';

export type SidebarMenuCtx = {
  open(): void;
  /** Nguồn */
  sourceAvailable?: boolean; /** Font lẻ: không có thư mục để mở hay quét lại (không phải "chưa kết nối"). */ sourceLoose?: boolean; /** Đọc được file của nguồn (kể cả font lẻ). */ sourceAvailableForRead?: boolean; hasPath?: boolean; scanning?: boolean; reveal?(): void; rescan?(): void; removeSource?(): void;
  /** Nguồn trên ổ cloud: số font chưa tải về, đang tải hay không, hành động Tải về máy / Huỷ. */
  cloudSource?: boolean; cloudLeft?: number; downloading?: boolean; downloadCloud?(): void; cancelDownload?(): void;
  /** Đọc lại và đo lại mọi font của nguồn / Library. */
  reanalyze?(): void;
  /** Dự án */
  rename?(): void; /** Smart Set: mở hộp soạn điều kiện; `smart` đổi nhãn Xoá. */ editCriteria?(): void; smart?: boolean; activateAll?(): void; /** Số font trong dự án (itemCount). */ colSize?: number; deactivateAll?(): void; /** Số font ĐANG BẬT trong dự án; chưa biết (đang đếm) → undefined. */ colActive?: number; remove?(): void;
  /** Nguồn: bật / tắt mọi font của nguồn; số font của nguồn (faceCount); nguồn có font chưa vào Library → Đồng bộ. */
  srcSize?: number; srcActive?: number; activateSource?(): void; deactivateSource?(): void; syncToLibrary?(): void; syncCount?: number;
  /** Font Set / Pairing: nhân bản, xuất. Pairing: bật các font, xoá. */
  duplicate?(): void; exportFonts?(): void; exportZip?(): void; activateCase?(): void; deleteCase?(): void; caseSize?: number;
  /** Thẻ: đổi màu, bật mọi font có thẻ (tagSize = số font có thẻ). */
  changeColour?(): void; activateTagged?(): void; tagSize?: number;
  /** Yêu thích */
  favSize?: number; activateFavorites?(): void; deactivateFavorites?(): void;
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
    // Thứ tự macOS: mở → sửa → thao tác → hiện/đọc lại → huỷ bỏ ở cuối; "…" chỉ khi sau đó có hộp thoại.
    case 'source': return [
      open(c), sep,
      activateAllItem(c.srcSize, c.activateSource), deactivateAllItem(c.srcActive, c.deactivateSource), sep,
      { id: 'reveal', label: t('smenu.reveal'), disabled: !!c.sourceLoose || !c.sourceAvailable || !c.hasPath, reason: c.sourceLoose ? t('smenu.reveal.loose') : !c.sourceAvailable ? t('smenu.reveal.off') : t('smenu.reveal.nopath'), onSelect: c.reveal },
      { id: 'rescan', label: t('smenu.rescan'), disabled: !!c.scanning || !!c.sourceLoose || !c.sourceAvailable, reason: c.scanning ? t('smenu.rescan.busy') : c.sourceLoose ? t('smenu.rescan.loose') : t('smenu.rescan.off'), onSelect: c.rescan },
      { id: 'reanalyze', label: t('smenu.reanalyze'), disabled: !c.sourceAvailableForRead, reason: t('smenu.reanalyze.off'), onSelect: c.reanalyze },
      ...(c.cloudSource ? [{
        id: 'download', label: c.downloading ? t('cdl.menu.cancel') : t('cdl.menu'),
        disabled: !c.sourceAvailable || (!c.downloading && !(c.cloudLeft && c.cloudLeft > 0)),
        reason: !c.sourceAvailable ? t('smenu.download.off') : t('cdl.menu.none'),
        onSelect: c.downloading ? c.cancelDownload : c.downloadCloud,
      }] : []),
      ...(c.syncToLibrary ? [{ id: 'sync', label: t('smenu.sync'), disabled: !c.sourceAvailable || !c.syncCount, reason: !c.sourceAvailable ? t('smenu.sync.off') : t('smenu.sync.none'), onSelect: c.syncToLibrary }] : []),
      sep,
      { id: 'remove', label: t('smenu.removeSource'), danger: true, disabled: !!c.scanning, reason: t('smenu.removeSource.busy'), onSelect: c.removeSource },
    ];
    case 'library': return [open(c), { id: 'reanalyze', label: t('smenu.reanalyze'), onSelect: c.reanalyze }];
    case 'collection': return [
      open(c), sep,
      { id: 'rename', label: t('smenu.rename'), hint: 'F2', onSelect: c.rename },
      ...(c.editCriteria ? [{ id: 'editCriteria', label: t('smenu.editCriteria'), onSelect: c.editCriteria }] : []),
      ...(c.duplicate ? [{ id: 'duplicate', label: t('smenu.duplicate'), onSelect: c.duplicate }] : []),
      sep,
      activateAllItem(c.colSize, c.activateAll, t('smenu.activateAll.empty')),
      deactivateAllItem(c.colActive, c.deactivateAll),
      sep,
      ...(c.exportFonts ? [{ id: 'export', label: t('smenu.export'), disabled: c.colSize === 0, reason: t('smenu.export.none'), onSelect: c.exportFonts }, ...(c.exportZip ? [{ id: 'exportZip', label: t('smenu.exportZip'), disabled: c.colSize === 0, reason: t('smenu.export.none'), onSelect: c.exportZip }] : []), sep] : []),
      { id: 'delete', label: t(c.smart ? 'smenu.deleteSmartSet' : 'smenu.deleteCollection'), danger: true, onSelect: c.remove },
    ];
    case 'tag': return [
      { id: 'filter', label: c.tagOn ? t('smenu.clearTag') : t('smenu.filterTag'), onSelect: c.filterByTag },
      // Tag hệ thống: không có Đổi tên / Đổi màu / Xoá (ẩn hẳn, không phải xám)
      sep,
      ...(c.renameTag ? [{ id: 'rename', label: t('smenu.rename'), hint: 'F2', onSelect: c.renameTag }, { id: 'colour', label: t('smenu.colour'), onSelect: c.changeColour }] : []),
      { id: 'activate', label: c.tagSize === undefined ? t('smenu.activateTagged') : t('smenu.activateTaggedN', { n: c.tagSize }), disabled: c.tagSize === 0, reason: t('smenu.tagged.none'), onSelect: c.activateTagged },
      ...(c.deleteTag ? [sep, { id: 'delete', label: t('smenu.deleteTag'), danger: true, onSelect: c.deleteTag }] : []),
    ];
    case 'recent': return [open(c), sep, { id: 'clear', label: t('smenu.clearRecent'), danger: true, disabled: !c.recentCount, reason: t('smenu.empty'), onSelect: c.clearRecent }];
    case 'favorites': return [open(c), activateAllItem(c.favSize, c.activateFavorites), deactivateAllItem(undefined, c.deactivateFavorites)];
    case 'active': return [open(c), sep, { id: 'off', label: c.activeCount === undefined ? t('smenu.deactivateAll') : t('smenu.deactivateAllN', { n: c.activeCount }), disabled: c.activeCount === 0, reason: t('smenu.empty'), onSelect: c.deactivateAll }];
    case 'case': return [
      open(c), sep,
      { id: 'rename', label: t('smenu.rename'), hint: 'F2', onSelect: c.rename },
      ...(c.duplicate ? [{ id: 'duplicate', label: t('smenu.duplicate'), onSelect: c.duplicate }] : []),
      sep,
      { id: 'activate', label: t('smenu.activateFonts'), disabled: c.caseSize === 0, reason: t('smenu.activateAll.empty'), onSelect: c.activateCase },
      { id: 'openWith', label: t('case.openWith'), onSelect: c.openWithApp },
      sep,
      { id: 'delete', label: t('smenu.deletePairing'), danger: true, onSelect: c.deleteCase },
    ];
    case 'compare': return [{ id: 'resume', label: t('smenu.resume'), onSelect: c.open }, sep, { id: 'close', label: t('smenu.closeSession'), onSelect: c.closeSession }];
  }
}

const activateAllItem = (n: number | undefined, run?: () => void, reason = t('smenu.empty')): MenuEntry => ({ id: 'activate', label: n === undefined ? t('smenu.activateAll') : t('smenu.activateAllN', { n }), disabled: n === 0 || !run, reason, onSelect: run });
/** `n` = số font đang bật (chưa biết → không hiện số, vẫn dùng được). */
const deactivateAllItem = (n: number | undefined, run?: () => void): MenuEntry => ({ id: 'deactivate', label: n === undefined ? t('smenu.deactivateAll') : t('smenu.deactivateAllN', { n }), disabled: n === 0 || !run, reason: t('smenu.noneActive'), onSelect: run });

/** Số font từ đó hỏi xác nhận trước khi tắt hàng loạt. */
export const CONFIRM_DEACTIVATE_FROM = 50;
/** Số font từ đó hỏi xác nhận trước khi bật hàng loạt (spec C6). */
export const CONFIRM_ACTIVATE_FROM = 200;

/** Số font từ đó hỏi xác nhận trước khi phân tích lại cả Library. */
export const CONFIRM_REANALYZE_FROM = 1000;
