import type { Api } from '../../api';
import type { SourceDto } from '../../api/types';
import { t, tn } from '../../i18n';
import { cancelSourceDownload, downloadSourceToMac, useCloudDownloadStore } from '../../store/cloudDownload';
import { useNoticeStore } from '../../store/notices';
import { useScanStore } from '../../store/scan';
import { Icon } from '../sidebar/icons';
import { Tooltip } from '../ui/Tooltip';

/** Số lượt huỷ: lượt "tải cả" đang chạy thấy số đổi thì dừng, không tải tiếp nguồn đang xếp hàng. */
let cancelled = 0;

/** Tải lần lượt: mỗi nguồn tự giới hạn số file tải cùng lúc, không bật mọi nguồn một lượt. */
export async function downloadAll(api: Api, targets: SourceDto[]): Promise<void> {
  const start = cancelled;
  for (const s of targets) {
    if (cancelled !== start) return;
    await downloadSourceToMac(api, s);
  }
}

/** Nút Huỷ của dải: huỷ nguồn đang chạy VÀ phần còn lại của lượt. */
export function cancelAll(api: Api, running: SourceDto[]): void {
  cancelled++;
  for (const s of running) void cancelSourceDownload(api, s.id);
}

/** Đưa các nguồn vào hàng chép Library (backend tải file còn trên cloud trước khi chép). */
export async function copyToLibrary(api: Api, targets: SourceDto[]): Promise<void> {
  try {
    for (const s of targets) if (s.kind !== 'library') await api.sourceSetAutoSync(s.id, true);
    useNoticeStore.getState().push({ kind: 'info', text: t('cloud.copyQueued') });
  } catch (e) {
    useNoticeStore.getState().push({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
  } finally { useScanStore.getState().bumpSources(); }
}

/** Dải nhỏ ở "Tất cả" / Library khi đã có font nhưng còn font trên đám mây: ☁ số + hai lệnh; đang tải thì hiện tiến độ. */
export function CloudBanner({ api, targets, count }: { api: Api; targets: SourceDto[]; count: number }): React.JSX.Element | null {
  const runs = useCloudDownloadStore(s => s.runs);
  const running = targets.filter(s => runs[s.id]);
  if (!running.length && count <= 0) return null;
  const done = running.reduce((n, s) => n + runs[s.id].done, 0);
  const total = running.reduce((n, s) => n + runs[s.id].total, 0);
  return (
    <div className="fa-cloud-banner" data-testid="cloud-banner">
      <Icon name="cloud" size={14} />
      {running.length ? (<>
        <span role="status" data-testid="cloud-banner-progress">{total > 0 ? t('cdl.running', { done, total }) : t('cdl.starting')}</span>
        <button type="button" className="fa-link" data-testid="cloud-banner-cancel" onClick={() => cancelAll(api, running)}>{t('cdl.cancel')}</button>
      </>) : (<>
        <span>{tn('cloud.pending', { n: count })}</span>
        <Tooltip label={t('cdl.tip')}><button type="button" className="fa-link" data-testid="cloud-banner-dl" onClick={() => void downloadAll(api, targets)}>{t('cdl.btn')}</button></Tooltip>
        {targets.some(s => s.kind !== 'library') && <button type="button" className="fa-link" data-testid="cloud-banner-copy" onClick={() => void copyToLibrary(api, targets)}>{t('cloud.copyToLibrary')}</button>}
      </>)}
    </div>
  );
}
