import { useEffect, useState } from 'react';
import { CmdError, type Api } from '../../api';
import { formatDate, formatNumber, t } from '../../i18n';
import { useOnlineStore } from '../../store/online';
import { Modal } from '../Modal';
import { pickFolderWithDialog } from '../sidebar/useDropPaths';
import { NoteMark } from '../ui/noteMark';
import { Tooltip } from '../ui/Tooltip';

/** Settings → Nguồn trực tuyến: công tắc (mặc định bật; tắt = không gọi mạng) + thư mục lưu font Google Fonts tải về. */
export function OnlineSettings({ api, pickFolder = pickFolderWithDialog }: { api: Api; pickFolder?: () => Promise<string | null> }): React.JSX.Element | null {
  const status = useOnlineStore(s => s.status);
  const folder = useOnlineStore(s => s.folder);
  const folderError = useOnlineStore(s => s.folderError);
  const dirPath = useOnlineStore(s => s.dirPath);
  const updates = useOnlineStore(s => s.updates);
  const rev = useOnlineStore(s => s.rev);
  useEffect(() => { void useOnlineStore.getState().load(api); }, [api, rev]);
  const [saveFailed, setSaveFailed] = useState(false);
  // Có Library: thư mục tải Google nằm trong Library → chỉ đọc (đổi ở Cài đặt → Thư viện → Library).
  const [inLibrary, setInLibrary] = useState(false);
  // BE đã có nguồn Library (M1) → thư mục tải Google = gốc Library.
  useEffect(() => { let on = true; api.listSources().then(l => { if (on) setInLibrary(l.some(x => x.kind === 'library')); }, () => undefined); return () => { on = false; }; }, [api]);
  const [dlg, setDlg] = useState(false);
  if (!status) return null;
  const date = status.fetchedAt ? formatDate(status.fetchedAt) : '—';
  const dir = folder?.path ?? dirPath;
  const size = formatNumber(Math.round((folder?.sizeBytes ?? 0) / 1048576), { style: 'unit', unit: 'megabyte', unitDisplay: 'short' });
  return (
    <div className="fa-set-text" data-testid="online-settings">
      <div className="fa-set-row">
        <span>{t('on.set.use')}<small className="fa-auto-sub" id="on-use-note">{t('on.set.use.note')}</small></span>
        <button type="button" role="switch" className="fa-switch" data-testid="online-switch" aria-checked={status.enabled} aria-label={t('on.set.use')} aria-describedby="on-use-note"
          onClick={() => { setSaveFailed(false); useOnlineStore.getState().setEnabled(api, !status.enabled).catch(() => setSaveFailed(true)); }} />
      </div>
      {saveFailed && <p className="fa-ai-warn" role="alert" data-testid="online-save-error">{t('on.set.saveError')}</p>}
      <div className="fa-set-row" data-disabled={!status.enabled ? 'true' : undefined}>
        <span>{t('on.set.dir')} <NoteMark kind="info" inline text={t('on.set.dir.tip')} />
          <small className="fa-auto-sub" data-testid="online-dir">{dir}</small>
          <small className="fa-auto-sub" data-testid="online-stats">{t('on.set.stats', { size, updates: formatNumber(updates) })}{status.familyCount > 0 ? ` · ${t('on.set.catalog', { n: formatNumber(status.familyCount), date })}` : ''}</small>
        </span>
        {inLibrary
          ? <Tooltip label={t('lib.set.inLibrary.tip')}><span className="fa-set-note" data-testid="online-dir-inlib" tabIndex={0}>{t('lib.set.inLibrary')}</span></Tooltip>
          : <Tooltip label={folderError ? t('on.set.folderError') : t('on.set.dir.tip')}><button type="button" className="fa-set-btn" data-testid="online-dir-change" aria-disabled={folderError ? 'true' : undefined} onClick={() => { if (!folderError) setDlg(true); }}>{t('on.set.dir.change')}</button></Tooltip>}
      </div>
      {folderError && <p className="fa-ai-warn" role="alert" data-testid="online-folder-error">{t('on.set.folderError')}</p>}
      {dlg && !folderError && <DirDialog api={api} pickFolder={pickFolder} current={dir} onClose={() => setDlg(false)} />}
    </div>
  );
}

function DirDialog({ api, pickFolder, current, onClose }: { api: Api; pickFolder(): Promise<string | null>; current: string; onClose(): void }): React.JSX.Element {
  const [path, setPath] = useState<string | null>(null);
  const [move, setMove] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    if (!path) return;
    setBusy(true); setErr(null);
    try {
      // Trả taskId: việc chuyển chạy ở khay Tác vụ (xong thì TaskHub báo làm mới).
      await api.gfManagedFolderChange(path, move);
      useOnlineStore.getState().bump();
      onClose();
    } catch (e) { setErr(e instanceof CmdError && e.code === 'not_writable' ? t('on.dir.err.not_writable') : t('on.err.other', { code: e instanceof CmdError ? e.code : 'internal' })); setBusy(false); }
  };
  return (
    <Modal title={t('on.dir.title')} onClose={() => { if (!busy) onClose(); }} className="fa-ai-modal">
      <p className="fa-ai-h">{t('on.dir.to')}</p>
      <pre className="fa-ai-code" data-testid="online-dir-new" tabIndex={0}>{path ?? current}</pre>
      <p><button type="button" className="fa-set-btn" data-testid="online-dir-pick" onClick={() => { void pickFolder().then(p => { if (p) setPath(p); }); }}>{t('on.dir.pick')}</button></p>
      <fieldset className="fa-ai-share">
        <label className="fa-set-row"><input type="radio" name="on-move" checked={move} onChange={() => setMove(true)} data-testid="online-move" /><Tooltip label={t('on.dir.move.tip')}><span>{t('on.dir.move')}</span></Tooltip></label>
          <label className="fa-set-row"><input type="radio" name="on-move" checked={!move} onChange={() => setMove(false)} data-testid="online-keep" /><span>{t('on.dir.keep')}</span></label>
      </fieldset>
      {err && <p className="fa-ai-warn" role="alert" data-testid="online-dir-error">{err}</p>}
      <div className="fa-modal-actions">
        <button type="button" onClick={onClose} disabled={busy}>{t('on.dir.cancel')}</button>
        <button type="button" className="primary" data-testid="online-dir-ok" disabled={!path || busy} onClick={() => void go()}>{t('on.dir.ok')}</button>
      </div>
    </Modal>
  );
}
