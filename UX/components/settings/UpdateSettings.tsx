import { useEffect, useState } from 'react';
import type { Api } from '../../api';
import { t } from '../../i18n';
import { startUpdateSync, updateAndRestart, updateErrorText, updatePercent, useUpdateStore } from '../../store/update';

/** Cài đặt → Chung → Cập nhật. Bản không tự cập nhật được (chưa có khoá, bản debug) chỉ nói vậy, không có công tắc vô nghĩa. */
export function UpdateSettings({ api, checkOnLaunch, onCheckOnLaunch }: { api: Api; checkOnLaunch: boolean; onCheckOnLaunch(v: boolean): void }): React.JSX.Element | null {
  const s = useUpdateStore(x => x.status);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let stop: (() => void) | undefined; let dead = false;
    startUpdateSync(api).then(off => { if (dead) off(); else stop = off; }, e => console.warn('update status failed', e));
    return () => { dead = true; stop?.(); };
  }, [api]);
  if (!s) return null;
  const check = () => {
    setFailed(null);
    api.updateCheck().then(next => useUpdateStore.setState({ status: next }), e => setFailed(updateErrorText(e)));
  };
  const busy = s.phase === 'checking' || s.phase === 'downloading' || s.phase === 'installing';
  const found = s.version && (s.phase === 'available' || s.phase === 'ready' || s.phase === 'downloading' || s.phase === 'installing');
  const pct = updatePercent(s);
  const line = s.phase === 'checking' ? t('upd.checking') : s.phase === 'upToDate' ? t('upd.latest') : s.phase === 'downloading' ? `${t('upd.downloading', { v: s.version ?? '' })}${pct === null ? '' : ` ${pct}%`}`
    : s.phase === 'installing' ? t('upd.installing') : found ? t('upd.found', { v: s.version! }) : null;
  // Lỗi của lần kiểm tự động lúc mở app không báo ồn ở đây.
  const error = failed ?? (s.error && !s.automatic ? updateErrorText(s.error) : null);
  return (
    <fieldset className="fa-set-group" data-testid="update-settings"><legend>{t('upd.title')}</legend>
      <p className="fa-set-note">{t('upd.current', { v: s.currentVersion })}</p>
      {s.phase === 'disabled' ? <p className="fa-set-note">{t('err.update_disabled')}</p> : <>
        <div className="fa-set-row">
          <span>{t('upd.onLaunch')}</span>
          <button type="button" role="switch" className="fa-switch" aria-checked={checkOnLaunch} aria-label={t('upd.onLaunch')} onClick={() => onCheckOnLaunch(!checkOnLaunch)} />
        </div>
        {line && <p role="status">{line}</p>}
        {error && <p role="alert">{error}</p>}
        <div className="fa-set-presets">
          {found && <button type="button" disabled={busy} onClick={() => void updateAndRestart(api)}>{t('upd.restart')}</button>}
          <button type="button" disabled={busy} onClick={check}>{t('upd.check')}</button>
        </div>
        {found && s.notes && <details><summary>{t('upd.notes')}</summary><p className="fa-set-note" style={{ whiteSpace: 'pre-wrap' }}>{s.notes}</p></details>}
      </>}
    </fieldset>
  );
}
