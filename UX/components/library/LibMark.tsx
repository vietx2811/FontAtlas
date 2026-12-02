import { t } from '../../i18n';
import { Icon } from '../sidebar/icons';
import { NoteMark } from '../ui/noteMark';
import { Tooltip } from '../ui/Tooltip';

/**
 * Dấu Library trên thẻ font (quy ước gọn): CHỈ hiện khi font chưa vào Library hoặc đang chép nền; font đã trong Library không có dấu.
 * "!" đỏ khi font đang bật/yêu thích mà vẫn chưa có bản Library (bản chép lỗi: nếu thư mục gốc ngắt, font sẽ mất).
 * `state` thiếu = backend chưa hỗ trợ Library → không hiện gì.
 */
export function LibMark({ state, pinned, className }: { state: 'in' | 'copying' | 'none' | undefined; pinned: boolean; className?: string }): React.JSX.Element | null {
  if (!state || state === 'in') return null;
  if (state === 'copying') {
    return (
      <Tooltip label={`${t('lib.mark.copying')}. ${t('lib.mark.copying.tip')}`}>
        <span className={`fa-libmark copying${className ? ` ${className}` : ''}`} data-testid="lib-copying" role="img" tabIndex={0} aria-label={t('lib.mark.copying')}><Icon name="book" size={12} /></span>
      </Tooltip>
    );
  }
  if (pinned) return <NoteMark kind="warn" className={className} testId="lib-failed" text={t('lib.mark.failed')} />;
  return (
    <Tooltip label={`${t('lib.mark.none')}. ${t('lib.mark.none.tip')}`}>
      <span className={`fa-libmark none${className ? ` ${className}` : ''}`} data-testid="lib-none" role="img" tabIndex={0} aria-label={t('lib.mark.none')}><Icon name="book" size={12} /></span>
    </Tooltip>
  );
}
