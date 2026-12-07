import { useRef, useState } from 'react';
import type { Api, CaseSettingsDto, CaseSummaryDto, FaceKeyDto, NewComboDto } from '../../../api';
import { t } from '../../../i18n';
import { useNoticeStore } from '../../../store/notices';
import { useUiStore } from '../../../store/ui';
import { createPairing } from '../../desk/pairingName';
import { Menu, type MenuAnchor, type MenuEntry } from '../../ui/Menu';
import { Tooltip } from '../../ui/Tooltip';
import { Icon } from '../../sidebar/icons';

type Props = { api: Api; face: FaceKeyDto; candidate: FaceKeyDto | null; role: 'display' | 'body'; settings: CaseSettingsDto };

const same = (a: FaceKeyDto, b: FaceKeyDto) => a.hashHex === b.hashHex && a.faceIndex === b.faceIndex;
const recentFirst = (list: CaseSummaryDto[]) => [...list].sort((a, b) => b.openedAt - a.openedAt);

/**
 * Hai nút dưới cặp đang xem ở side peek. Cặp luôn thành MỘT Combo riêng, không ghi đè Combo cũ;
 * đã có Combo y hệt thì mở lại nó.
 */
export function PairActions({ api, face, candidate, role, settings }: Props): React.JSX.Element {
  const [menu, setMenu] = useState<{ anchor: MenuAnchor; cases: CaseSummaryDto[] } | null>(null);
  const busy = useRef(false);
  const other = role === 'display' ? 'body' : 'display';
  const fail = (e: unknown) => useNoticeStore.getState().push({ kind: 'error', text: t('peek.openFail', { msg: e instanceof Error ? e.message : String(e) }) });

  /** `target`: id Pairing, 'latest' = mở gần nhất (chưa có thì tạo), 'new' = luôn tạo. */
  const add = async (target: number | 'latest' | 'new') => {
    if (busy.current) return;
    busy.current = true;
    try {
      let id = typeof target === 'number' ? target : target === 'latest' ? recentFirst(await api.listCases())[0]?.id : undefined;
      id ??= (await createPairing(api, settings)).id;
      const slots: NewComboDto['slots'] = [{ role, face }, ...(candidate ? [{ role: other, face: candidate }] : [])];
      const c = await api.openCase(id);
      let combo = c.combos.find(b => b.slots.length === slots.length && slots.every(s => b.slots.some(x => x.role === s.role && same(x.key, s.face))));
      const empty = combo ? undefined : c.combos.find(b => b.slots.length === 0);
      if (empty) { for (const s of slots) combo = await api.setComboSlot(empty.id, s.role, s.face); }
      combo ??= (await api.createCombos(id, [{ name: null, template: null, slots }]))[0];
      useUiStore.getState().openDesk({ caseId: id, comboId: combo.id, role: other, trial: null });
      useUiStore.getState().bumpLibrary(false);
    } catch (e) { fail(e); } finally { busy.current = false; }
  };

  const entries: MenuEntry[] = menu ? [
    ...(menu.cases.length ? [{ type: 'label' as const, text: t('peek.addTo.head') }] : []),
    ...menu.cases.map(c => ({ id: `case-${c.id}`, label: c.name, hint: String(c.faceCount), icon: <Icon name="pair" size={14} />, onSelect: () => void add(c.id) })),
    ...(menu.cases.length ? [{ type: 'sep' as const }] : []),
    { id: 'case-new', label: t('desk.newPairing'), icon: <Icon name="plus" size={14} />, onSelect: () => void add('new') },
  ] : [];

  return (
    <div className="fa-pair-actions">
      <Tooltip label={t('peek.newCombo.tip', { role: role === 'display' ? 'Display' : 'Body' })}>
        <button type="button" className="fa-pair-new" data-testid="open-desk" onClick={() => void add('latest')}><Icon name="plus" size={14} />{t('peek.newCombo')}</button>
      </Tooltip>
      <button type="button" className="fa-pair-addto" data-testid="pair-add-to" aria-haspopup="menu" aria-expanded={!!menu}
        onClick={e => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (menu) { setMenu(null); return; }
          api.listCases().then(list => setMenu({ anchor: { rect }, cases: recentFirst(list) }), fail);
        }}>{t('peek.addTo')}<span aria-hidden> ▾</span></button>
      {menu && <Menu anchor={menu.anchor} label={t('peek.addTo')} entries={entries} onClose={() => setMenu(null)} />}
    </div>
  );
}
