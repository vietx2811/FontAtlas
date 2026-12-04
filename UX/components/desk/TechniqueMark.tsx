import type { WhyDto } from '../../bindings';
import { t } from '../../i18n';
import { Tooltip } from '../ui/Tooltip';
import { whyText } from './pickerSources';
import { splitReasons, techniqueOf } from './techniques';

/** Nhãn kỹ thuật (thuật ngữ EN, tooltip giải thích) + số điểm khớp/lệch, chi tiết trong tooltip. */
export function TechniqueMark({ reasons, style, testId, hideOff }: { reasons: readonly WhyDto[]; style?: string | null; testId?: string; /** Cảnh báo đã hiện bằng note-mark ở góc. */ hideOff?: boolean }): React.JSX.Element | null {
  const tq = techniqueOf(reasons, style);
  if (!reasons.length && tq === 'other') return null;
  const { match, off } = splitReasons(reasons);
  const count = (list: WhyDto[], kind: 'match' | 'off') => {
    if (!list.length) return null;
    const label = [t(`tech.${kind}`, { n: list.length }), ...list.map(whyText).filter(Boolean)].join(' · ');
    return <Tooltip label={label}><span className="fa-tech-count" data-testid={`tech-${kind}`} data-kind={kind} role="img" tabIndex={0} aria-label={label}>{kind === 'match' ? '✓' : '!'}{list.length}</span></Tooltip>;
  };
  return (
    <span className="fa-tech" data-testid="tech-mark" data-tech={tq}>
      {tq !== 'other' && <Tooltip label={t(`tech.${tq}.tip`)}><span className="fa-tech-name" data-testid={testId} data-term={`style.${tq}`} tabIndex={0}>{t(`style.${tq}`)}</span></Tooltip>}
      {count(match, 'match')}{!hideOff && count(off, 'off')}
    </span>
  );
}
