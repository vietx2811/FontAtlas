import { useMemo } from 'react';
import type { Api } from '../../api';
import { useUiStore } from '../../store/ui';
import { useSelectionStore } from '../../store/selection';
import { SelectionBar } from './SelectionBar';
import { FamilyInfo } from './FamilyInfo';
import { Icon } from '../sidebar/icons';
import { SearchField } from './SearchField';
import { useViewSummary } from './useViewSummary';
import './topbar.css';
import { filterChips, useSources } from './FilterChips';
import { Tooltip } from '../ui/Tooltip';
import { ViewOptions } from './ViewOptions';
import { t } from '../../i18n';
import { FilterBar } from '../filter/FilterBar';
import { FilterGroups } from '../filter/FilterGroups';
import { useFilterBar } from '../../store/filterBar';
import { CloudChip } from '../zero/CloudBanner';

export function TopBar({ api }: { api: Api }): React.JSX.Element {
  const { title, count } = useViewSummary(api);
  const familyScope = useUiStore(s => s.familyScope);
  const filters = useUiStore(s => s.filters);
  const setView = useUiStore(s => s.setView);
  const viOnly = useUiStore(s => s.viOnly);
  const setViOnly = useUiStore(s => s.setViOnly);
  const layout = useUiStore(s => s.layout);
  const setLayout = useUiStore(s => s.setLayout);
  const selected = useSelectionStore(s => s.rows);
  const selectedRows = useMemo(() => [...selected.values()], [selected]);
  const showSelection = selectedRows.length >= 2;
  const view = useUiStore(s => s.view);
  useSources(api); // nguồn dùng cho nhãn "Thư viện" của tóm tắt bộ lọc
  const hasFilters = filterChips(filters, [], view).length > 0;
  const pinned = useFilterBar(s => s.chips.some(c => c.pinned));
  const chipRow = hasFilters || pinned;
  return (
    <header className={`fa-topbar${familyScope ? ' has-family' : ''} has-groups${familyScope || showSelection || chipRow ? ' has-row' : ''}`}>
      <div className="fa-ttl">
        {familyScope && <><Tooltip label={t('main.scopeTip', { shown: count ?? '…', total: familyScope.faces.length, filtered: hasFilters ? t('main.filteredSuffix') : '' })}><button type="button" className="fa-family-chip" aria-label={t('main.scopeAria', { name: familyScope.name })} onClick={() => setView('all')}><Icon name="back" size={14} /><span>{t('main.library')}</span></button></Tooltip><span className="fa-crumb-sep" aria-hidden>›</span></>}
        <h1>{familyScope ? familyScope.name : title}</h1>{count !== null && <span className="fa-cnt" data-testid="view-count">{count}</span>}</div>
      <CloudChip api={api} />
      <SearchField onWarm={() => {
        // Đệm thẻ bị bỏ khi dữ liệu đổi (kể cả lúc mới mở app): dựng lại trong lúc người dùng còn đang gõ.
        void api.queryFamilies({ sources: ['library'], limit: 1 }).catch(() => {});
      }} />
      <Tooltip label={t('main.viOnlyTip')}><button type="button" className="fa-vi-toggle" aria-pressed={viOnly} onClick={() => setViOnly(!viOnly)}>Ặ vi</button></Tooltip>
      <ViewOptions />
      <div className="fa-seg" role="group" aria-label={t('main.layoutGroup')}>
        <Tooltip label={t('main.gridTip')}><button type="button" className="fa-iconbtn" aria-pressed={layout === 'grid'} aria-label={t('main.grid')} onClick={() => setLayout('grid')}><Icon name="grid" size={16} /></button></Tooltip>
        <Tooltip label={t('main.listTip')}><button type="button" className="fa-iconbtn" aria-pressed={layout === 'list'} aria-label={t('main.list')} onClick={() => setLayout('list')}><Icon name="list" size={16} /></button></Tooltip>
      </div>
      <FilterGroups api={api} />
      {chipRow && <FilterBar api={api} count={count} />}
      {(familyScope || showSelection) && <div className="fa-family-row">
        {familyScope && <FamilyInfo api={api} family={familyScope.name} />}
        {showSelection && <SelectionBar rows={selectedRows} />}
      </div>}
    </header>
  );
}
