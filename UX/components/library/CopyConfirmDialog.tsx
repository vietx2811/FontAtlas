import { formatNumber, t } from '../../i18n';
import { Modal } from '../Modal';
import { fmtBytes } from './SyncDialog';

/** Lô chép > 2 GB (BE trả needsConfirmBytes): hỏi xác nhận MỘT lần rồi mới xếp hàng. */
export function CopyConfirmDialog({ count, bytes, onConfirm, onClose }: { count: number; bytes: number; onConfirm(): void; onClose(): void }): React.JSX.Element {
  return (
    <Modal title={t('lib.copy.confirm.title', { n: formatNumber(count) })} onClose={onClose}>
      <p data-testid="copy-confirm-body">{t('lib.copy.confirm.body', { size: fmtBytes(bytes) })}</p>
      <div className="fa-modal-actions">
        <button type="button" onClick={onClose}>{t('lib.drop.cancel')}</button>
        <button type="button" className="primary" data-testid="copy-confirm-ok" onClick={onConfirm}>{t('lib.copy.confirm.ok')}</button>
      </div>
    </Modal>
  );
}
