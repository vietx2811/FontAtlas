import { t } from '../../i18n';
import { Modal } from '../Modal';
import { Icon } from '../sidebar/icons';
import type { FolderDropChoice } from '../../api/libraryTypes';

/** Thả/thêm một THƯ MỤC khi đã có Library: "Theo dõi" (mặc định, Enter) hoặc "Chép vào Library". Hỏi mỗi lần. */
export function FolderChoiceDialog({ name, onChoose, onClose }: { name: string; onChoose(c: FolderDropChoice): void; onClose(): void }): React.JSX.Element {
  return (
    <Modal title={t('lib.drop.title', { name })} onClose={onClose} className="fa-lib-drop">
      <button type="button" className="fa-lib-choice primary" data-testid="drop-watch" autoFocus onClick={() => onChoose('watch')}>
        <Icon name="eye" size={16} /><span><b>{t('lib.drop.watch')}</b><small>{t('lib.drop.watch.note')}</small></span>
      </button>
      <button type="button" className="fa-lib-choice" data-testid="drop-copy" onClick={() => onChoose('copy')}>
        <Icon name="book" size={16} /><span><b>{t('lib.drop.copy')}</b><small>{t('lib.drop.copy.note')}</small></span>
      </button>
      <div className="fa-modal-actions"><button type="button" data-testid="drop-cancel" onClick={onClose}>{t('lib.drop.cancel')}</button></div>
    </Modal>
  );
}
