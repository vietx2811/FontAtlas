import { formatNumber, t, tn } from '../../i18n';
import { useFamilySelection } from '../../store/familySelection';
import { Tooltip } from '../ui/Tooltip';
import { GroupActions } from './GroupActions';
import './selectionBar.css';

/** Thanh chọn nhiều family (cùng chỗ và kiểu với thanh chọn nhiều font). */
export function FamilySelectionBar(): React.JSX.Element | null {
  const cards = useFamilySelection(s => s.cards);
  const actions = useFamilySelection(s => s.actions);
  if (cards.size < 2 || !actions) return null;
  const targets = [...cards.values()];
  return (
    <div className="fa-selbar" role="toolbar" aria-label={tn('fam.menu', { n: targets.length })} data-testid="family-selbar">
      <span className="fa-selbar-n" data-testid="selection-count">{tn('peek.families', { n: formatNumber(targets.length) })}</span>
      <span className="fa-selbar-sep" aria-hidden />
      <GroupActions iconOnly className="fa-selbar-acts" entries={at => actions.entries(targets, at)} />
      <span className="fa-selbar-sep" aria-hidden />
      <Tooltip label={t('sel.clear')} shortcut="Esc"><button type="button" onClick={actions.clear}>{t('sel.clear')}</button></Tooltip>
    </div>
  );
}
