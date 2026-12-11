import { t } from '../../i18n';
import { useUiStore } from '../../store/ui';
import { NoteMark } from './noteMark';

/** Dấu "!" xám: có bản cùng tên khác định dạng (TTF/OTF). Bấm mở Duplicates (trùng nội dung thì xử lý ở đó). Không trùng thì không vẽ gì. */
export function SameNameNote({ others, inline = false, className }: { others: string; inline?: boolean; className?: string }): React.JSX.Element | null {
  if (!others) return null;
  return <NoteMark kind="info" inline={inline} className={className} testId="same-name-note" text={t('same.tip', { formats: others })} onClick={() => useUiStore.getState().setView('dups')} />;
}
