// Chiều tính cách đang lọc hiện thẳng trên thanh (không giấu trong "Thêm"); × thì bỏ.
import { dimName } from '../../features/personality/personality';
import { t, tn } from '../../i18n';
import { applyWithUndo } from '../../store/filterBar';
import { useUiStore } from '../../store/ui';
import { filterChips } from '../main/FilterChips';

export function PersonaBarChips(): React.JSX.Element | null {
  const filters = useUiStore(s => s.filters);
  const dims = filters.personality ?? [];
  if (!dims.length) return null;
  const remove = (id: string) => {
    const chip = filterChips(filters).find(c => c.id === id);
    if (chip) applyWithUndo(chip.remove(filters), t('fhist.toast', { label: chip.label }));
  };
  return (
    <ul className="fa-fg-persona" aria-label={t('fgrp.active')}>
      {dims.map(dim => (
        <li key={dim} data-testid={`persona-chip-${dim}`}>
          <span>{tn('per.active', { name: dimName(dim) })}</span>
          <button type="button" aria-label={t('fbar.remove', { name: tn('per.active', { name: dimName(dim) }) })} onClick={() => remove(`personality:${dim}`)}>×</button>
        </li>
      ))}
    </ul>
  );
}
