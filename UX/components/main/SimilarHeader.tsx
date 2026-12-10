import type { Api } from '../../api';
import { t } from '../../i18n';
import { useUiStore } from '../../store/ui';
import { restoreGridScroll } from '../../store/gridScroll';
import { Icon } from '../sidebar/icons';
import { FaceTitle } from '../ui/FaceTitle';
import { Tooltip } from '../ui/Tooltip';
import { useViewSummary } from './useViewSummary';
import './similarHeader.css';

/**
 * Dải tiêu đề của view "Giống với …": nằm trên lưới (dưới thanh công cụ, dính khi cuộn) để thanh công cụ giữ nguyên bộ lọc.
 * Đầu dải là nút Quay lại; tên font gốc vẽ bằng chính font đó (khi đã nạp), kèm kiểu và số kết quả.
 */
export function SimilarHeader({ api }: { api: Api }): React.JSX.Element | null {
  const scope = useUiStore(s => s.similarScope);
  const closeSimilar = useUiStore(s => s.closeSimilar);
  const { count } = useViewSummary(api);
  if (!scope) return null;
  return (
    <div className="fa-sim-head" data-testid="similar-header" role="region" aria-label={t('sim.allTitle', { name: scope.name })}>
      <Tooltip label={t('sim.allBackTip')}>
        <button type="button" className="fa-family-chip" data-testid="similar-back" aria-label={t('sim.allBackAria')} onClick={() => { const top = scope.back.scrollTop; closeSimilar(); restoreGridScroll(top); }}>
          <Icon name="back" size={14} /><span>{t('sim.allBack')}</span>
        </button>
      </Tooltip>
      <span className="fa-sim-head-sep" aria-hidden />
      <h2 className="fa-sim-head-title">
        <span className="fa-sim-head-lead">{t('sim.allLead')}</span>{' '}
        <FaceTitle as="b" api={api} face={scope.face} className="fa-sim-head-name" data-testid="similar-source-name">{scope.name}</FaceTitle>
        {scope.style ? <span className="fa-sim-head-style">{scope.style}</span> : null}
      </h2>
      {count !== null && <span className="fa-cnt" data-testid="similar-count">{count}</span>}
    </div>
  );
}
