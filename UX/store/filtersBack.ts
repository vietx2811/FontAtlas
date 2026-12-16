// Rời Google Fonts về Library: bộ lọc của Library được cất khi vào GF và hiện lại ở đây (store/ui.ts swapFilters).
// Báo gọn số bộ lọc đang bật để người dùng không tưởng đã "reset" (reset ở trang GF chỉ xoá bộ lọc của GF).
import { filterChips } from '../components/main/FilterChips';
import { t } from '../i18n';
import { clearAllFilters } from './filterBar';
import { useNoticeStore } from './notices';
import { useTagsStore } from './tags';
import { useUiStore } from './ui';

export function noticeLibraryFiltersBack(): void {
  const s = useUiStore.getState();
  if (s.view === 'gf') return;
  const n = filterChips(s.filters, [], s.view, useTagsStore.getState().tags).length;
  if (!n) return;
  useNoticeStore.getState().push({ kind: 'info', key: 'lib-filters-back', text: t('fbar.libBack', { n }), action: { label: t('fgroup.clearAll'), run: clearAllFilters } });
}
