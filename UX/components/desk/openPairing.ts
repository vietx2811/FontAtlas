import type { Api } from '../../api';
import { t } from '../../i18n';
import { useNoticeStore } from '../../store/notices';
import { useUiStore } from '../../store/ui';
import { createPairing } from './pairingName';

/** Mở một Pairing trong Studio ở Combo chính (không có thì Combo đầu; chưa có Combo nào thì tạo một). */
export async function openPairing(api: Api, id: number): Promise<void> {
  const c = await api.openCase(id);
  const combo = c.combos.find(x => x.isMain) ?? c.combos[0] ?? (await api.createCombo(c.id));
  useUiStore.getState().openDesk({ caseId: c.id, comboId: combo.id, role: combo.slots[0]?.role ?? 'display', trial: null });
}

/** Nút "Pairing mới" (thanh trên và thanh bên): tạo, mở ngay trong Studio, thanh bên đếm lại; lỗi thì báo. */
export async function newPairing(api: Api): Promise<void> {
  try {
    const c = await createPairing(api);
    await openPairing(api, c.id);
    useUiStore.getState().bumpLibrary(false);
  } catch (e) {
    useNoticeStore.getState().push({ kind: 'error', text: t('desk.opFail', { msg: e instanceof Error ? e.message : String(e) }) });
  }
}
