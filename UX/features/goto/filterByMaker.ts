import type { MakerKindDto, MakerRefDto } from '../../bindings';
import { useMakersStore } from '../../store/makers';
import { useUiStore } from '../../store/ui';

const FIELD = { foundry: 'foundries', designer: 'designers' } as const;

/** Bấm tên hãng / người thiết kế ở chi tiết: lọc theo đúng người đó, giữ các bộ lọc khác. Nơi không lọc được theo hãng (Google Fonts, "Tương tự", đang mở một họ) thì về Library. */
export function filterByMaker(kind: MakerKindDto, maker: MakerRefDto): void {
  useMakersStore.getState().remember(kind, [maker]);
  const ui = useUiStore.getState();
  if (ui.view === 'gf' || ui.similarScope || ui.familyScope) ui.setView('all');
  const { filters, setFilters } = useUiStore.getState();
  setFilters({ ...filters, [FIELD[kind]]: [maker.key] });
}
