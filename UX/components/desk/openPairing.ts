import type { Api } from '../../api';
import { useUiStore } from '../../store/ui';

/** Mở một Pairing trong Studio ở Combo chính (không có thì Combo đầu; chưa có Combo nào thì tạo một). */
export async function openPairing(api: Api, id: number): Promise<void> {
  const c = await api.openCase(id);
  const combo = c.combos.find(x => x.isMain) ?? c.combos[0] ?? (await api.createCombo(c.id));
  useUiStore.getState().openDesk({ caseId: c.id, comboId: combo.id, role: combo.slots[0]?.role ?? 'display', trial: null });
}
