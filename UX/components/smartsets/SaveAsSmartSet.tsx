// "Lưu thành Smart Set" ở chân popover bộ lọc: gom bộ lọc đang bật thành luật; khoá khi có phần chưa có trường luật.
import { useShallow } from 'zustand/react/shallow';
import { t, type I18nKey } from '../../i18n';
import { filtersToRules } from '../../features/smart-sets/rules';
import { useFilterBar } from '../../store/filterBar';
import { openSmartSetEditor } from '../../store/smartEditor';
import { toMetadataQuery, useUiStore } from '../../store/ui';
import { Tooltip } from '../ui/Tooltip';

export function SaveAsSmartSet(): React.JSX.Element | null {
  const s = useUiStore(useShallow(st => ({ view: st.view, query: st.query, viOnly: st.viOnly, filters: st.filters })));
  const q = toMetadataQuery(s);
  // Danh sách đang mở (Font Set / Smart Set khác) không phải điều kiện của bộ lọc; ghi vào luật chỉ gây vòng tham chiếu.
  if (s.view.startsWith('col:')) delete q.collectionId;
  const { rules, blockers } = filtersToRules(q);
  if (!rules && !blockers.length) return null;
  const blocked = blockers.length > 0;
  const what = blockers.map(b => t(`smart.blocker.${b}` as I18nKey)).join(', ');
  const btn = (
    <button type="button" className="fa-fb-clear fa-sm-save" data-testid="save-smart-set" disabled={blocked}
      onClick={() => openSmartSetEditor({ rules: rules!, onSaved: c => { const ui = useUiStore.getState(); ui.setView(`col:${c.id}`); ui.setFilters({}); useFilterBar.getState().clear(); } })}>{t('smart.fromfilter')}</button>
  );
  return blocked ? <Tooltip label={t('smart.fromfilter.blocked', { what })}><span>{btn}</span></Tooltip> : btn;
}
