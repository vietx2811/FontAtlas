import { t } from '../../i18n';
import { Icon } from '../sidebar/icons';
import { Tooltip } from './Tooltip';
import { licenseKind } from './licenseKind';
import './licenseMark.css';

/**
 * Khiên giấy phép (Pairing v2): xanh = giấy phép mở; xám + "!" đỏ = cần xem lại / không rõ.
 * Chỉ khiên + dấu; nội dung giấy phép nằm trong tooltip (cũng mở bằng focus bàn phím).
 */
export function LicenseMark({ license, inline = true, testId = 'license-mark' }: { license: string | null | undefined; inline?: boolean; testId?: string }): React.JSX.Element {
  const kind = licenseKind(license);
  const text = (license ?? '').trim();
  const label = kind === 'open' ? t('lic.mark.open', { text }) : kind === 'review' ? t('lic.mark.review', { text }) : t('lic.mark.unknown');
  return (
    <Tooltip label={label}>
      <span className={`fa-lic${inline ? ' inline' : ''}`} data-kind={kind} data-testid={testId} role="img" tabIndex={0} aria-label={label}>
        <Icon name={kind === 'open' ? 'shieldCheck' : 'shield'} size={15} />
        {kind !== 'open' && <b className="fa-lic-bang" aria-hidden="true">!</b>}
      </span>
    </Tooltip>
  );
}
