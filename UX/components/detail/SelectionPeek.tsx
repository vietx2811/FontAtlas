import { formatNumber, t, tn } from '../../i18n';
import { useFamilySelection } from '../../store/familySelection';
import { clearSelection, rowKey, useFavoriteStore, useSelectionStore } from '../../store/selection';
import { useUiStore } from '../../store/ui';
import { useFaceActions } from '../faces/FaceActions';
import { GroupActions } from '../main/GroupActions';
import { compareRows, pairRows } from '../main/SelectionPill';
import { Icon, type IconName } from '../sidebar/icons';
import type { MenuAnchor, MenuEntry } from '../ui/Menu';
import './selectionPeek.css';

const NAMES = 12;
/** Có đang chọn nhiều thứ không (Side Peek khi đó hiện bảng tóm tắt thay cho chi tiết một font). */
export function useMultiSelected(): boolean {
  const families = useFamilySelection(s => s.cards.size);
  const faces = useSelectionStore(s => s.rows.size);
  return families > 1 || faces > 1;
}

function Body({ count, facts, names, entries, onClear }: { count: string; facts: string[]; names: string[]; entries: (at: () => MenuAnchor) => MenuEntry[]; onClear(): void }): React.JSX.Element {
  return (
    <aside className="fa-panel fa-peek-sel" aria-label={t('det.panel')} data-testid="selection-peek">
      <div className="fa-peek-head">
        <h2 data-testid="peek-count">{count}</h2>
        {facts.length > 0 && <p data-testid="peek-facts">{facts.join(' · ')}</p>}
      </div>
      <ul className="fa-peek-names">
        {names.slice(0, NAMES).map((n, i) => <li key={i}>{n}</li>)}
        {names.length > NAMES && <li className="more">{t('peek.more', { n: formatNumber(names.length - NAMES) })}</li>}
      </ul>
      <GroupActions className="fa-peek-acts" entries={entries} />
      <button type="button" className="fa-peek-clear" onClick={onClear}>{t('sel.clear')} <kbd aria-hidden>⎋</kbd></button>
    </aside>
  );
}

function Faces(): React.JSX.Element | null {
  const actions = useFaceActions();
  const selected = useSelectionStore(s => s.rows);
  const active = useUiStore(s => s.active);
  const available = useUiStore(s => s.available);
  useFavoriteStore(s => s.overrides);
  const rows = [...selected.values()];
  const families = new Set(rows.map(r => r.family)).size;
  const usable = rows.filter(r => !r.missing);
  const part = usable.length < rows.length ? t('fam.applies', { n: usable.length, m: rows.length }) : undefined;
  const on = usable.filter(r => active.has(r.hashHex) || available.has(r.hashHex)).length;
  const allOn = usable.length > 0 && on === usable.length;
  const ico = (name: IconName) => <Icon name={name} size={15} />;
  const entries = (at: () => MenuAnchor): MenuEntry[] => {
    if (!actions) return [];
    const allFav = rows.every(actions.isFavorite);
    return [
      { id: 'active', icon: ico('power'), label: t(allOn ? 'sel.deactivate' : 'sel.activate'), hint: part, disabled: !usable.length, onSelect: () => void actions.setActive(usable, !allOn) },
      { id: 'fav', icon: ico('star'), label: t(allFav ? 'sel.unfav' : 'sel.fav'), onSelect: () => void actions.setFavorite(rows, !allFav) },
      { id: 'lists', icon: ico('folder'), label: t('fam.lists'), onSelect: () => actions.openProjectMenu(rows, at()) },
      { id: 'compare', icon: ico('compare'), label: t('topbar.compare'), onSelect: () => compareRows(rows) },
      { id: 'pair', icon: ico('pair'), label: t('topbar.pairThese'), onSelect: () => pairRows(rows) },
      { id: 'more', icon: ico('tag'), label: t('peek.moreActions'), onSelect: () => actions.openMenu(rows, at()) },
    ];
  };
  return <Body count={tn('peek.faces', { n: formatNumber(rows.length) })} names={rows.map(r => `${r.family} ${r.subfamily}`)}
    facts={[tn('peek.ofFamilies', { n: formatNumber(families) }), ...(on ? [t('peek.active', { n: formatNumber(on) })] : [])]}
    entries={entries} onClear={clearSelection} key={rows.map(rowKey)[0]} />;
}

function Families(): React.JSX.Element | null {
  const cards = useFamilySelection(s => s.cards);
  const actions = useFamilySelection(s => s.actions);
  if (!actions) return null;
  const targets = [...cards.values()];
  const styles = targets.reduce((n, c) => n + c.styleCount, 0);
  const on = targets.filter(c => c.availability === 'active').length;
  const cloud = targets.filter(c => c.availability === 'notDownloaded').length;
  return <Body count={tn('peek.families', { n: formatNumber(targets.length) })} names={targets.map(c => c.family)}
    facts={[tn('peek.faces', { n: formatNumber(styles) }), ...(on ? [t('peek.active', { n: formatNumber(on) })] : []), ...(cloud ? [t('peek.cloud', { n: formatNumber(cloud) })] : [])]}
    entries={at => actions.entries(targets, at)} onClear={actions.clear} />;
}

export function SelectionPeek(): React.JSX.Element | null {
  const families = useFamilySelection(s => s.cards.size);
  const faces = useSelectionStore(s => s.rows.size);
  if (families > 1) return <Families />;
  return faces > 1 ? <Faces /> : null;
}
