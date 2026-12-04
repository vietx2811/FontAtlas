import type { Api } from '../../api';
import type { FaceRowDto } from '../../bindings';
import { numberText, unitText } from '../detail/tabs/measurements';
import { TermTip, termName } from '../ui/terms';
import { useStripFaces } from './DetailStrip';

const ART: Record<string, React.ReactNode> = {
  x_height_em: <path d="M2 13h12M2 7h12M8 7v6" />,
  contrast: <><circle cx="8" cy="8" r="6" /><path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor" /></>,
  aperture: <path d="M12.5 4.5a6 6 0 1 0 0 7" />,
};
const METRICS = ['x_height_em', 'contrast', 'aperture'] as const;
/** Độ tương phản là tỷ số: chỉ in số, tên đơn vị nằm ở tooltip thuật ngữ. */
const valueText = (k: string, v: number, unit: string | null): string => numberText(v, unit) + (k === 'contrast' ? '' : unitText(unit));

/** Số đo chính của font trong một vai: icon + số, thuật ngữ có tooltip. Số chưa đo được thì không hiện. */
export function ZoneMeta({ api, row }: { api: Api; row: FaceRowDto }): React.JSX.Element | null {
  const { a } = useStripFaces(api, row, null);
  const shown = METRICS.flatMap(k => { const m = a?.metrics[k]; return m && m.value !== null ? [{ k, m }] : []; });
  if (!shown.length) return null;
  return (
    <ul className="fa-zone-metrics" data-testid="zone-metrics">
      {shown.map(({ k, m }) => (
        <li key={k}><TermTip term={k}><span aria-label={`${termName(k)} ${valueText(k, m.value!, m.unit)}`}>
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>{ART[k]}</svg>{valueText(k, m.value!, m.unit)}
        </span></TermTip></li>
      ))}
    </ul>
  );
}
