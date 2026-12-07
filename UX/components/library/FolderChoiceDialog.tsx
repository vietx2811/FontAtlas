import { t } from '../../i18n';
import { Modal } from '../Modal';
import { Icon } from '../sidebar/icons';
import type { FolderDropChoice } from '../../api/libraryTypes';

/** Thả/thêm một THƯ MỤC khi đã có Library: "Theo dõi" (mặc định, Enter; thư mục cloud thì "Chép" mặc định) hoặc "Chép vào Library". Hỏi mỗi lần. */
export function FolderChoiceDialog({ name, path = '', onChoose, onClose }: { name: string; path?: string; onChoose(c: FolderDropChoice): void; onClose(): void }): React.JSX.Element {
  // Thư mục trên ổ cloud: mặc định chép về (file trên cloud có thể bị gỡ khỏi máy bất cứ lúc nào).
  const cloud = /\/(Library\/CloudStorage|Library\/Mobile Documents|Dropbox|OneDrive[^/]*|Google Drive)\//.test(`${path}/`);
  return (
    <Modal title={t('lib.drop.title', { name })} onClose={onClose} className="fa-lib-drop">
      <button type="button" className={`fa-lib-choice${cloud ? '' : ' primary'}`} data-testid="drop-watch" autoFocus={!cloud} onClick={() => onChoose('watch')}>
        <Icon name="eye" size={16} /><span><b>{t('lib.drop.watch')}</b><small>{t('lib.drop.watch.note')}</small></span>
      </button>
      <button type="button" className={`fa-lib-choice${cloud ? ' primary' : ''}`} data-testid="drop-copy" autoFocus={cloud} onClick={() => onChoose('copy')}>
        <Icon name="book" size={16} /><span><b>{t('lib.drop.copy')}</b><small>{t('lib.drop.copy.note')}</small></span>
      </button>
      <div className="fa-modal-actions"><button type="button" data-testid="drop-cancel" onClick={onClose}>{t('lib.drop.cancel')}</button></div>
    </Modal>
  );
}
