import { useEffect, useState } from 'react';
import { CmdError, type Api, type SourceDto } from '../../api';
import type { LibrarySyncPreviewDto } from '../../api/libraryTypes';
import { formatNumber, hasKey, t, type I18nKey } from '../../i18n';
import { useNoticeStore } from '../../store/notices';
import { Modal } from '../Modal';
import { NoteMark } from '../ui/noteMark';

export const fmtBytes = (n: number): string =>
  n >= 1e9 ? formatNumber(n / 1e9, { maximumFractionDigits: 1, style: 'unit', unit: 'gigabyte', unitDisplay: 'short' })
    : formatNumber(Math.max(0, Math.round(n / 1048576)), { style: 'unit', unit: 'megabyte', unitDisplay: 'short' });
export const libErr = (e: unknown): string => {
  const code = e instanceof CmdError ? e.code : 'internal';
  return hasKey(`lib.err.${code}`) ? t(`lib.err.${code}` as I18nKey) : t('lib.err.other', { code });
};

/** "Đồng bộ vào Library": xem trước (số font, dung lượng) rồi mới chạy việc nền ở khay Tác vụ. Không đụng gì trong thư mục theo dõi. */
export function SyncDialog({ api, source, onClose }: { api: Api; source: SourceDto; onClose(): void }): React.JSX.Element {
  const [prev, setPrev] = useState<LibrarySyncPreviewDto | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { let on = true; api.librarySyncPreview(source.id).then(p => { if (on) setPrev(p); }, e => { if (on) setErr(libErr(e)); }); return () => { on = false; }; }, [api, source.id]);
  const go = async () => {
    setBusy(true);
    try { await api.librarySync(source.id); onClose(); }
    catch (e) { setErr(libErr(e)); setBusy(false); }
  };
  const low = prev !== null && prev.freeBytes - prev.bytes < 1e9;
  return (
    <Modal title={t('lib.syncDlg.title', { name: source.name })} onClose={() => { if (!busy) onClose(); }}>
      {prev === null && !err && <p className="fa-set-note" data-testid="sync-loading">{t('lib.syncDlg.loading')}</p>}
      {prev !== null && prev.toCopy === 0 && <p data-testid="sync-nothing">{t('lib.syncDlg.nothing')}</p>}
      {prev !== null && prev.toCopy > 0 && (
        <>
          <p data-testid="sync-counts">{t('lib.syncDlg.counts', { toCopy: formatNumber(prev.toCopy), size: fmtBytes(prev.bytes), alreadyThere: formatNumber(prev.alreadyThere) })}</p>
          <p className="fa-set-note">{t('lib.syncDlg.note')}</p>
          {low && <p className="fa-set-note" role="alert" data-testid="sync-lowdisk"><NoteMark kind="warn" inline text={t('lib.syncDlg.lowDisk', { free: fmtBytes(prev.freeBytes) })} /> {t('lib.syncDlg.lowDisk', { free: fmtBytes(prev.freeBytes) })}</p>}
        </>
      )}
      {err && <p className="fa-ai-warn" role="alert" data-testid="sync-error">{t('lib.syncDlg.error')}: {err}</p>}
      <div className="fa-modal-actions">
        <button type="button" onClick={onClose} disabled={busy}>{t('lib.syncDlg.cancel')}</button>
        <button type="button" className="primary" data-testid="sync-ok" disabled={busy || !prev || prev.toCopy === 0} onClick={() => void go()}>{t('lib.syncDlg.ok')}</button>
      </div>
    </Modal>
  );
}

export function notifyLib(e: unknown): void { useNoticeStore.getState().push({ kind: 'error', text: libErr(e) }); }
