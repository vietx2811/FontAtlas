import { useCallback, useEffect, useState } from 'react';
import { CmdError, type Api } from '../../api';
import type { BackupEntryDto } from '../../api/backupTypes';
import { formatDate, formatNumber, hasKey, t, type I18nKey } from '../../i18n';
import { useNoticeStore } from '../../store/notices';
import { Modal } from '../Modal';
import { Icon } from '../sidebar/icons';
import { NoteMark } from '../ui/noteMark';
import { Tooltip } from '../ui/Tooltip';

const when = (ms: number): string => formatDate(ms, { dateStyle: 'medium', timeStyle: 'short' });
const mb = (n: number): string => formatNumber(Math.max(0.1, n / 1048576), { maximumFractionDigits: 1, style: 'unit', unit: 'megabyte', unitDisplay: 'short' });
const errText = (e: unknown): string => { const c = e instanceof CmdError ? e.code : 'internal'; return hasKey(`bk.err.${c}`) ? t(`bk.err.${c}` as I18nKey) : t('bk.err.other', { code: c }); };

/**
 * Cài đặt → Dữ liệu → Sao lưu dữ liệu: Sao lưu ngay, danh sách bản sao lưu (thời điểm, dung lượng, tự động/thủ công), Khôi phục có xác nhận.
 * Chỉ dữ liệu app, KHÔNG gồm file font. `onProbe(false)` khi backend chưa có lệnh (giữ nút sao lưu cũ).
 */
export function DataBackup({ api, onProbe }: { api: Api; onProbe?(supported: boolean): void }): React.JSX.Element | null {
  const [list, setList] = useState<BackupEntryDto[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<BackupEntryDto | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { const s = await api.backupStatus(); setList(s.backups); onProbe?.(true); }
    catch (e) { if (e instanceof CmdError && e.code === 'unsupported') onProbe?.(false); else setList([]); }
  }, [api, onProbe]);
  useEffect(() => { void load(); }, [load]);
  if (list === null) return null;

  const now = async () => {
    setBusy(true); setErr(null);
    try { await api.backupNow(); useNoticeStore.getState().push({ kind: 'info', text: t('bk.done') }); await load(); }
    catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  };
  const restore = async () => {
    const b = asking; if (!b) return;
    setRestoring(true); setErr(null);
    try {
      await api.backupRestore(b.id);
      setAsking(null);
      useNoticeStore.getState().push({ kind: 'info', text: t('bk.restored') });
      await load();
    } catch (e) { setAsking(null); setErr(errText(e)); }
    finally { setRestoring(false); }
  };

  return (
    <div className="fa-set-group" data-testid="data-backup">
      <span>{t('bk.title')} <NoteMark kind="info" inline testId="bk-tip" text={t('bk.tip')} /></span>
      <div className="fa-bk-bar">
        <button type="button" data-testid="bk-now" disabled={busy} onClick={() => void now()}>{busy ? t('bk.now.busy') : t('bk.now')}</button>
        <span className="fa-set-note" data-testid="bk-count">{t('bk.count', { n: formatNumber(list.length) })}</span>
      </div>
      {err && <p className="fa-ai-warn" role="alert" data-testid="bk-error">{err}</p>}
      {list.length === 0
        ? <p className="fa-set-note" data-testid="bk-empty">{t('bk.empty')}</p>
        : (
          <ul className="fa-bk-list" data-testid="bk-list">
            {list.map(b => (
              <li key={b.id} className="fa-bk-row" data-testid="bk-row" data-id={b.id} data-kind={b.kind}>
                <Tooltip label={t(`bk.kind.${b.kind}.tip` as I18nKey)}><span className="fa-bk-kind" tabIndex={0} role="img" aria-label={t(`bk.kind.${b.kind}` as I18nKey)}><Icon name={b.kind === 'auto' ? 'clock' : 'db'} size={14} /></span></Tooltip>
                <span className="fa-bk-when" data-testid="bk-when">{when(b.createdAt)}</span>
                <span className="fa-bk-size">{mb(b.sizeBytes)}</span>
                <span className="fa-gf-spacer" />
                <Tooltip label={t('bk.restore.tip')}><button type="button" data-testid="bk-restore" aria-label={t('bk.restore.aria', { when: when(b.createdAt) })} onClick={() => setAsking(b)}>{t('bk.restore')}</button></Tooltip>
              </li>
            ))}
          </ul>
        )}
      {asking && (
        <Modal title={t('bk.dlg.title', { when: when(asking.createdAt) })} onClose={() => { if (!restoring) setAsking(null); }}>
          <p data-testid="bk-dlg-body">{t('bk.dlg.body')}</p>
          <p className="fa-set-note">{t('bk.dlg.restart')}</p>
          <div className="fa-modal-actions">
            <button type="button" data-testid="bk-dlg-cancel" onClick={() => setAsking(null)} disabled={restoring}>{t('bk.dlg.cancel')}</button>
            <button type="button" className="primary" data-testid="bk-dlg-ok" onClick={() => void restore()} disabled={restoring}>{t('bk.dlg.ok')}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
