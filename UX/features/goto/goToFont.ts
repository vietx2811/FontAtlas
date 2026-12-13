import type { Api } from '../../api';
import type { FaceKeyDto } from '../../api';
import { faceKey, useUiStore } from '../../store/ui';
import { useNoticeStore } from '../../store/notices';
import { t } from '../../i18n';

const hasFilters = (f: object): boolean => Object.values(f).some(v => v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0));

/** Tìm ô của font trong lưới, cuộn vào giữa và nháy nhẹ (class .fa-flash). Lưới dựng bất đồng bộ nên thử lại vài lần. */
function flash(faceId: number, tries = 25): void {
  if (typeof document === 'undefined') return; // nhịp thử lại chạy sau khi DOM đã gỡ
  const el = document.querySelector<HTMLElement>(`[data-face-id="${faceId}"]`);
  if (!el) { if (tries > 0) setTimeout(() => flash(faceId, tries - 1), 80); return; }
  el.scrollIntoView?.({ block: 'center' });
  el.classList.add('fa-flash');
  setTimeout(() => el.classList.remove('fa-flash'), 1800);
}

/**
 * "Đi đến font" từ Side Peek: về Library, mở đúng họ chứa font (nên font hiện ngay, không phụ thuộc vị trí trong lưới),
 * chọn và làm nổi nó. Bộ lọc/ô tìm đang che font thì bỏ và báo. Font không có trong Library (vd Google Fonts chưa tải) → báo, không đổi trang.
 */
export async function goToFont(api: Api, row: { hashHex: string; faceIndex: number; family: string; faceId: number }): Promise<boolean> {
  const styles = await api.getFamilyStyles(row.family);
  const faces: FaceKeyDto[] = [...new Map(styles.map(s => [faceKey(s.face), s.face])).values()];
  const target: FaceKeyDto = { hashHex: row.hashHex, faceIndex: row.faceIndex };
  if (!faces.some(f => faceKey(f) === faceKey(target))) {
    useNoticeStore.getState().push({ kind: 'info', key: 'goto', text: t('goto.notInLibrary', { name: row.family }) });
    return false;
  }
  const ui = useUiStore.getState();
  const hidden = hasFilters(ui.filters) || ui.query.trim() !== '';
  ui.setView('all');
  ui.setQuery('');
  if (hasFilters(useUiStore.getState().filters)) useUiStore.getState().setFilters({});
  useUiStore.getState().openFamily({ name: row.family, faces });
  useUiStore.getState().select(faceKey(target));
  if (hidden) useNoticeStore.getState().push({ kind: 'info', key: 'goto', text: t('goto.filtersCleared') });
  flash(row.faceId);
  return true;
}
