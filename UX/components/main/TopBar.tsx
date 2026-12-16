import { useMemo, useRef } from 'react';
import { usePersonalityDims } from '../../store/personality';
import { useTopbarHeight } from './useTopbarHeight';
import type { Api } from '../../api';
import { useUiStore } from '../../store/ui';
import { useSelectionStore } from '../../store/selection';
import { useFamilySelection } from '../../store/familySelection';
import { FamilySelectionBar } from './FamilySelectionBar';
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
import { FilterGroups } from '../filter/FilterGroups';

export function TopBar({ api }: { api: Api }): React.JSX.Element {
  const { title, count } = useViewSummary(api);
  const familyScope = useUiStore(s => s.familyScope);
  const similarScope = useUiStore(s => s.similarScope);
  const filters = useUiStore(s => s.filters);
  const setView = useUiStore(s => s.setView);
  const layout = useUiStore(s => s.layout);
  const setLayout = useUiStore(s => s.setLayout);
  const selected = useSelectionStore(s => s.rows);
  const selectedRows = useMemo(() => [...selected.values()], [selected]);
  const showFamilies = useFamilySelection(s => s.cards.size >= 2);
  const showSelection = selectedRows.length >= 2;
  const view = useUiStore(s => s.view);
  const header = useRef<HTMLElement>(null);
  useTopbarHeight(header);
  useSources(api); // nguồn dùng cho nhãn "Thư viện" của tóm tắt bộ lọc
  const hasFilters = filterChips(filters, [], view).length > 0;
  return (
    <header ref={header} className={`fa-topbar${familyScope || similarScope ? ' has-family' : ''} has-groups${familyScope || showSelection || showFamilies ? ' has-row' : ''}`}>
      <div className="fa-ttl">
        {familyScope && <><Tooltip label={t('main.scopeTip', { shown: count ?? '…', total: familyScope.faces.length, filtered: hasFilters ? t('main.filteredSuffix') : '' })}><button type="button" className="fa-family-chip" aria-label={t('main.scopeAria', { name: familyScope.name })} onClick={() => setView('all')}><Icon name="back" size={14} /><span>{t('main.library')}</span></button></Tooltip><span className="fa-crumb-sep" aria-hidden>›</span></>}
        <h1>{familyScope ? familyScope.name : similarScope ? t('sim.allTitle', { name: similarScope.name }) : title}</h1>{count !== null && !similarScope?.loading && <span className="fa-cnt" data-testid="view-count">{count}</span>}</div>
      {/* Cụm tìm + lọc nằm bên phải, tách khỏi điều hướng bên trái. */}
      <div className="fa-tools">
        <SearchField onWarm={() => {
          // Đệm thẻ bị bỏ khi dữ liệu đổi (kể cả lúc mới mở app): dựng lại trong lúc người dùng còn đang gõ.
          void api.queryFamilies({ sources: ['library'], limit: 1 }).catch(() => {});
          void usePersonalityDims.getState().load(api);
        }} />
        <FilterGroups api={api} count={count} />
      </div>
      <span className="fa-tools-sep" aria-hidden />
      {/* Nhóm "Hiển thị" ở mép phải: tuỳ chọn thẻ (mắt) + kiểu lưới/danh sách, một viên. */}
      <div className="fa-display" role="group" aria-label={t('main.displayGroup')}>
      <ViewOptions api={api} />
      <div className="fa-seg" role="group" aria-label={t('main.layoutGroup')}>
        <Tooltip label={t('main.gridTip')}><button type="button" className="fa-iconbtn" aria-pressed={layout === 'grid'} aria-label={t('main.grid')} onClick={() => setLayout('grid')}><Icon name="grid" size={16} /></button></Tooltip>
        <Tooltip label={t('main.listTip')}><button type="button" className="fa-iconbtn" aria-pressed={layout === 'list'} aria-label={t('main.list')} onClick={() => setLayout('list')}><Icon name="list" size={16} /></button></Tooltip>
      </div>
      </div>
      {(familyScope || showSelection || showFamilies) && <div className="fa-family-row">
        {familyScope && <FamilyInfo api={api} family={familyScope.name} />}
        {showSelection && <SelectionBar rows={selectedRows} />}
        {showFamilies && <FamilySelectionBar />}
      </div>}
    </header>
  );
}
