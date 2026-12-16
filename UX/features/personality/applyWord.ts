// Áp một gợi ý từ tính cách: xoá chữ tìm, lọc theo chiều, sắp TẠM theo chiều đó (sort đã lưu giữ nguyên).
import type { PersonalityDimDto } from '../../bindings';
import { useUiStore } from '../../store/ui';

export function applyPersonaWord(dim: PersonalityDimDto): void {
  const ui = useUiStore.getState();
  ui.setQuery('');
  const now = ui.filters.personality ?? [];
  ui.setFilters({ ...ui.filters, personality: now.includes(dim) ? now : [...now, dim] });
  useUiStore.setState({ wordSort: dim });
}
