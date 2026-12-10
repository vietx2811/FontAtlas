import type { Api } from '../../api';
import { formatDate, getLocale, t, useLocale } from '../../i18n';
import { Modal } from '../Modal';
import { Tooltip } from '../ui/Tooltip';
import { closeUpdateOverlay, skipUpdate, updateAndRestart, updatePercent, useUpdateStore } from '../../store/update';
import { RenderNotes, pickLanguage } from './renderNotes';
import './updateOverlay.css';

/** Bấm "Xem" ở thông báo → ghi chú phát hành + Cài đặt / Bỏ qua. Cài đặt chạy đúng luồng cũ: sao lưu → tải → cài → mở lại. */
export function UpdateOverlay({ api }: { api: Api }): React.JSX.Element | null {
  const open = useUpdateStore(s => s.overlay);
  const s = useUpdateStore(x => x.status);
  useLocale();
  if (!open || !s?.version) return null;
  const busy = s.phase === 'downloading' || s.phase === 'installing' || s.phase === 'checking';
  const pct = updatePercent(s);
  const when = s.date && !Number.isNaN(Date.parse(s.date)) ? formatDate(new Date(s.date)) : null;
  const notes = s.notes ? pickLanguage(s.notes, getLocale()) : '';
  const line = s.phase === 'downloading' ? `${t('upd.downloading', { v: s.version })}${pct === null ? '' : ` ${pct}%`}` : s.phase === 'installing' ? t('upd.installing') : null;
  return (
    <Modal title={t('upd.overlay.title', { v: s.version })} onClose={() => { if (!busy) closeUpdateOverlay(); }} className="fa-upd" initialFocus="[data-testid=update-install]">
      <p className="fa-upd-meta">{[t('upd.current', { v: s.currentVersion }), when ? t('upd.overlay.date', { d: when }) : ''].filter(Boolean).join(' · ')}</p>
      <div className="fa-upd-notes" data-testid="update-notes" tabIndex={0} aria-label={t('upd.notes')}>
        {notes ? <RenderNotes markdown={notes} /> : <p>{t('upd.overlay.noNotes')}</p>}
      </div>
      {line && <p role="status" className="fa-upd-progress">{line}{pct !== null && <span className="fa-upd-bar" aria-hidden><i style={{ width: `${pct}%` }} /></span>}</p>}
      <div className="fa-modal-actions">
        <Tooltip label={t('upd.overlay.skipTip', { v: s.version })}><button type="button" data-testid="update-skip" disabled={busy} onClick={() => void skipUpdate(api, s.version!)}>{t('upd.skip')}</button></Tooltip>
        <button type="button" className="primary" data-testid="update-install" disabled={busy} onClick={() => void updateAndRestart(api)}>{t('upd.install')}</button>
      </div>
    </Modal>
  );
}
