import { useEffect, useState } from 'react';
import type { Api } from '../../api';
import { formatDate, formatNumber, t } from '../../i18n';
import { useOnlineStore } from '../../store/online';
import { NoteMark } from '../ui/noteMark';
import { Tooltip } from '../ui/Tooltip';

/** Settings → Nguồn trực tuyến: công tắc (mặc định bật; tắt = không gọi mạng) + nơi font Google Fonts tải về (chỉ đọc: nằm trong Library). */
export function OnlineSettings({ api }: { api: Api }): React.JSX.Element | null {
  const status = useOnlineStore(s => s.status);
  const folder = useOnlineStore(s => s.folder);
  const dirPath = useOnlineStore(s => s.dirPath);
  const updates = useOnlineStore(s => s.updates);
  const rev = useOnlineStore(s => s.rev);
  useEffect(() => { void useOnlineStore.getState().load(api); }, [api, rev]);
  const [saveFailed, setSaveFailed] = useState(false);
  // Có Library: thư mục tải Google nằm trong Library → chỉ đọc (đổi ở Cài đặt → Thư viện → Library).
  const [inLibrary, setInLibrary] = useState(false);
  // BE đã có nguồn Library (M1) → thư mục tải Google = gốc Library.
  useEffect(() => { let on = true; api.listSources().then(l => { if (on) setInLibrary(l.some(x => x.kind === 'library')); }, () => undefined); return () => { on = false; }; }, [api]);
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
        {inLibrary && <Tooltip label={t('lib.set.inLibrary.tip')}><span className="fa-set-note" data-testid="online-dir-inlib" tabIndex={0}>{t('lib.set.inLibrary')}</span></Tooltip>}
      </div>
    </div>
  );
}
