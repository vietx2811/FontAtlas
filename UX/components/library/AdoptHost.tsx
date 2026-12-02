import { useEffect, useState } from 'react';
import type { Api } from '../../api';
import type { LibraryAdoptPreviewDto } from '../../api/libraryTypes';
import { formatNumber, t } from '../../i18n';
import { Modal } from '../Modal';
import { runAdopt } from './adopt';

/** Khoá "đã hỏi": hỏi đúng MỘT lần (Để sau cũng tính); vẫn dùng được ở Cài đặt → Thư viện → Library. */
export const ADOPT_ACK_KEY = 'ui.library_adopt_ack';

/** Hộp một lần: "Dùng Organized Library cũ làm Library?" — xem trước số file / số lần chuyển, Hoàn tác sau khi chuyển. */
export function AdoptHost({ api }: { api: Api }): React.JSX.Element | null {
  const [prev, setPrev] = useState<LibraryAdoptPreviewDto | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let on = true;
    void (async () => {
      try {
        if (await api.getSetting(ADOPT_ACK_KEY)) return;
        const p = await api.libraryAdoptPreview();
        if (on && p.available) setPrev(p);
      } catch { /* chưa có Library hoặc không đọc được: không hỏi */ }
    })();
    return () => { on = false; };
  }, [api]);
  if (!prev) return null;
  const ack = () => { void api.setSetting(ADOPT_ACK_KEY, '1').catch(() => undefined); setPrev(null); };
  const go = async () => { setBusy(true); await runAdopt(api); ack(); };
  return (
    <Modal title={t('lib.adopt.dlg.title')} onClose={() => { if (!busy) ack(); }}>
      <p data-testid="adopt-counts">{t('lib.adopt.counts', { files: formatNumber(prev.files), moves: formatNumber(prev.moves) })}</p>
      <p className="fa-set-note">{t('lib.adopt.note')}</p>
      <div className="fa-modal-actions">
        <button type="button" data-testid="adopt-later" onClick={ack} disabled={busy}>{t('lib.adopt.later')}</button>
        <button type="button" className="primary" data-testid="adopt-ok" onClick={() => void go()} disabled={busy}>{t('lib.adopt.ok')}</button>
      </div>
    </Modal>
  );
}
