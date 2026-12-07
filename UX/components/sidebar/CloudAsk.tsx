import { useState } from 'react';
import type { Api } from '../../api';
import type { SourceDto } from '../../api/types';
import { formatNumber, t } from '../../i18n';
import { downloadSourceToMac } from '../../store/cloudDownload';
import { Modal } from '../Modal';

/** Đã trả lời "Để sau" trong phiên này (backend chưa có chỗ nhớ: source_decline_cloud đến sau). */
const declined = new Set<number>();
export const resetCloudAsk = (): void => declined.clear();

/** Nguồn quá lớn để tự tải (> 1 GB hoặc ổ còn < 5 GB sau khi tải): hỏi trước khi tải. */
export function CloudAsk({ api, sources }: { api: Api; sources: readonly SourceDto[] }): React.JSX.Element | null {
  const [, bump] = useState(0);
  const s = sources.find(x => x.cloudConfirm && x.cloudConfirm.count > 0 && x.available && !declined.has(x.id));
  if (!s?.cloudConfirm) return null;
  const done = () => { declined.add(s.id); bump(n => n + 1); };
  const gb = formatNumber(Math.max(0.1, Math.round((s.cloudConfirm.bytes / 2 ** 30) * 10) / 10));
  return (
    <Modal title={t('cloud.ask.title', { name: s.name })} onClose={done}>
      <p data-testid="cloud-ask">{t('cloud.ask.body', { n: formatNumber(s.cloudConfirm.count), gb })}</p>
      <div className="fa-modal-actions">
        <button type="button" data-testid="cloud-ask-no" autoFocus onClick={done}>{t('cloud.ask.later')}</button>
        <button type="button" className="primary" data-testid="cloud-ask-yes" onClick={() => { done(); void downloadSourceToMac(api, s); }}>{t('cdl.btn')}</button>
      </div>
    </Modal>
  );
}
