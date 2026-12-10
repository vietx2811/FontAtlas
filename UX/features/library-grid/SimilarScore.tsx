import { Tooltip } from '../../components/ui/Tooltip';
import { faceKey, useUiStore } from '../../store/ui';
import { t } from '../../i18n';

/** Huy hiệu điểm giống (vd 92%) trên thẻ, chỉ khi lưới đang ở view "Giống với …". Nhỏ, trung tính, nghĩa nằm ở tooltip. */
export function SimilarScore({ row }: { row: { hashHex: string; faceIndex: number } }): React.JSX.Element | null {
  const score = useUiStore(s => s.similarScope?.scores[faceKey({ hashHex: row.hashHex, faceIndex: row.faceIndex })]);
  if (score === undefined) return null;
  const pct = Math.round(score * 100);
  return <Tooltip label={t('sim.score', { pct })}><span className="fa-score" data-testid="similar-score" tabIndex={0}>{pct}%</span></Tooltip>;
}
