import type { Api } from '../../api';
import { t } from '../../i18n';
import { useUiStore } from '../../store/ui';
import { restoreGridScroll } from '../../store/gridScroll';
import { Icon } from '../sidebar/icons';
import { FaceTitle } from '../ui/FaceTitle';
import { Tooltip } from '../ui/Tooltip';
import { useViewSummary } from './useViewSummary';
import { useFaceActions } from '../faces/FaceActions';
import { rowKey, useSelectionStore } from '../../store/selection';
import type { FaceRow } from '../../features/library-grid/types';
import './similarHeader.css';

/**
 * Dải tiêu đề của view "Giống với …": nằm trên lưới (dưới thanh công cụ, dính khi cuộn) để thanh công cụ giữ nguyên bộ lọc.
 * Đầu dải là nút Quay lại; tên font gốc vẽ bằng chính font đó (khi đã nạp), kèm kiểu và số kết quả.
 */
export function SimilarHeader({ api }: { api: Api }): React.JSX.Element | null {
  const scope = useUiStore(s => s.similarScope);
  const closeSimilar = useUiStore(s => s.closeSimilar);
  const { count } = useViewSummary(api);
  const sample = useUiStore(s => s.sample);
  const faceActions = useFaceActions();
  const selected = useSelectionStore(st => st.rows);
  if (!scope) return null;
  const row = scope.row;
  const picked = !!row && selected.has(rowKey(row));
  /** Thẻ Gốc chọn như thẻ thường: click = chọn riêng, ⌘/⇧-click = thêm/bỏ khỏi vùng chọn. */
  const onClick = (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }) => {
    if (!row) return;
    const st = useSelectionStore.getState(); const key = rowKey(row);
    if (e.metaKey || e.ctrlKey || e.shiftKey) {
      if (st.rows.has(key)) { st.remove([row]); if (useUiStore.getState().selectedId === key) useUiStore.getState().select([...useSelectionStore.getState().rows.keys()].at(-1) ?? null); }
      else { st.add([row]); useUiStore.getState().select(key); }
      return;
    }
    st.replace([row], null); useUiStore.getState().select(key);
  };
  /** Chuột phải: thẻ Gốc đã trong vùng chọn → menu cả vùng chọn; chưa → chọn riêng nó (như Finder). */
  const onMenu = (e: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>) => {
    if (!row || !faceActions) return;
    e.preventDefault();
    const st = useSelectionStore.getState(); const key = rowKey(row);
    let targets: FaceRow[];
    if (st.rows.has(key)) targets = [...st.rows.values()];
    else { st.replace([row], null); useUiStore.getState().select(key); targets = [row]; }
    const el = e.currentTarget;
    const at = 'clientX' in e ? { x: e.clientX, y: e.clientY } : { x: el.getBoundingClientRect().left + 8, y: el.getBoundingClientRect().bottom };
    faceActions.openMenu(targets, at, { keyboard: !('clientX' in e), returnFocus: el });
  };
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
    <div className="fa-sim-src" data-testid="similar-source-card" data-ticked={picked || undefined} role="button" tabIndex={0} aria-pressed={picked}
      aria-label={t('sim.srcCardAria', { name: scope.name })}
      onClick={e => { if (!scope.row) return; onClick(e); }} onContextMenu={onMenu}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { if (e.target === e.currentTarget && scope.row) { e.preventDefault(); onClick({ metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey }); } } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) onMenu(e); }}>
      <div className="fa-sim-src-top">
        <FaceTitle as="b" api={api} face={scope.face} className="fa-sim-src-name">{scope.name}</FaceTitle>
        <Tooltip label={t('sim.sourceTip')}><span className="fa-sim-src-badge" data-testid="source-badge-card">{t('sim.sourceBadge')}</span></Tooltip>
      </div>
      <FaceTitle as="div" api={api} face={scope.face} className="fa-sim-src-sample">{sample.trim() || scope.name}</FaceTitle>
    </div>
    </div>
  );
}

/** Lưới chờ của view Similar: cùng ô skeleton nhấp nháy như lưới thư viện (ui/skeleton.css), không vòng xoay. */
export function SimilarSkeleton(): React.JSX.Element {
  return (
    <div className="fa-sim-skel" data-testid="similar-skeleton" role="status" aria-busy="true" aria-label={t('grid.loading')}>
      {Array.from({ length: 18 }, (_, i) => <div key={i} className="fa-cell fa-cell-skeleton fa-skel" style={{ '--k': i % 6 } as React.CSSProperties} />)}
    </div>
  );
}
