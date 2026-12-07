import { t, formatNumber } from '../../i18n';
import { Icon, type IconName } from '../sidebar/icons';
import { Tooltip } from '../ui/Tooltip';

export type TrayTab = 'added' | 'smart';
const TABS: ReadonlyArray<{ id: TrayTab; icon: IconName }> = [{ id: 'added', icon: 'pin' }, { id: 'smart', icon: 'bolt' }];

/** Tab ngang trên đầu khay (Added / Smart): icon + nhãn ngắn + số. `role=tablist` dọc; ←/→ chuyển tab, Enter/Space chọn. */
export function VerticalTabs({ tab, onTab, counts }: { tab: TrayTab; onTab(t: TrayTab): void; counts: Partial<Record<TrayTab, number>> }): React.JSX.Element {
  const move = (e: React.KeyboardEvent, i: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault(); e.stopPropagation();
    const n = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
    onTab(n.id);
    (e.currentTarget.parentElement?.querySelector(`[data-tab="${n.id}"]`) as HTMLElement | null)?.focus();
  };
  return (
    <div className="fa-tray-tabs" role="tablist" aria-orientation="horizontal" aria-label={t('tray.tabs')} data-testid="tray-tabs">
      {TABS.map((x, i) => (
        <Tooltip key={x.id} label={t(`tray.tab.${x.id}.tip` as 'tray.tab.added.tip')}>
          <button type="button" role="tab" id={`tray-tab-${x.id}`} data-tab={x.id} data-testid={`tray-tab-${x.id}`} aria-selected={tab === x.id} tabIndex={tab === x.id ? 0 : -1}
            onClick={() => onTab(x.id)} onKeyDown={e => move(e, i)}>
            <Icon name={x.icon} size={16} />
            <span>{t(`tray.tab.${x.id}` as 'tray.tab.added')}</span>
            {counts[x.id] !== undefined && <i>{formatNumber(counts[x.id]!)}</i>}
          </button>
        </Tooltip>
      ))}
    </div>
  );
}
