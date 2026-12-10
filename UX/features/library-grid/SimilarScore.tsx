import { Tooltip } from '../../components/ui/Tooltip';
import { faceKey, useUiStore } from '../../store/ui';
import { t } from '../../i18n';
import { Icon } from '../../components/sidebar/icons';

/** Huy hiệu điểm giống (vd 92%) trên thẻ, chỉ khi lưới đang ở view "Giống với …". Nhỏ, trung tính, nghĩa nằm ở tooltip. */
export function SimilarScore({ row }: { row: { hashHex: string; faceIndex: number } }): React.JSX.Element | null {
  const score = useUiStore(s => s.similarScope?.scores[faceKey({ hashHex: row.hashHex, faceIndex: row.faceIndex })]);
  if (score === undefined) return null;
  const pct = Math.round(score * 100);
  return <Tooltip label={t('sim.score', { pct })}><span className="fa-score" data-testid="similar-score" tabIndex={0}>{pct}%</span></Tooltip>;
}

/** Thao tác nhanh khi rê vào thẻ ở view "Giống với …": mở Compare đúng cặp (font gốc, font này), không cần chọn trước. */
export function CompareWithSource({ row }: { row: { hashHex: string; faceIndex: number } }): React.JSX.Element | null {
  const scope = useUiStore(s => s.similarScope);
  if (!scope) return null;
  return (
    <Tooltip label={t('sim.cmpSource', { name: scope.name })}>
      <button type="button" className="fa-star fa-cmpsrc" data-testid="compare-with-source" aria-label={t('sim.cmpSourceShort')}
        onClick={e => { e.stopPropagation(); useUiStore.getState().openCompare([scope.face, { hashHex: row.hashHex, faceIndex: row.faceIndex }]); }} onKeyDown={e => e.stopPropagation()}>
        <Icon name="compare" size={15} />
      </button>
    </Tooltip>
  );
}
