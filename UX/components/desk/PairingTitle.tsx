import { useState } from 'react';
import type { Api } from '../../api';
import { t } from '../../i18n';
import { useNoticeStore } from '../../store/notices';
import { useUiStore } from '../../store/ui';
import { BetaBadge } from '../ui/BetaBadge';
import { Tooltip } from '../ui/Tooltip';
import { Icon } from '../sidebar/icons';

/** Tên Pairing đang mở trên thanh trên: bấm để đổi tên tại chỗ; kèm nhãn Preview. */
export function PairingTitle({ api, id, name, onRenamed }: { api: Api; id: number; name: string; onRenamed: (name: string) => void }): React.JSX.Element {
  const [editing, setEditing] = useState(false);
  const commit = async (raw: string) => {
    setEditing(false);
    const next = raw.trim();
    if (!next || next === name) return;
    try { const c = await api.updateCase(id, { name: next }); onRenamed(c.name); useUiStore.getState().bumpLibrary(false); }
    catch (e) { useNoticeStore.getState().push({ kind: 'error', text: t('desk.opFail', { msg: e instanceof Error ? e.message : String(e) }) }); }
  };
  return (
    <span className="fa-desk-title">
      {editing ? (
        <input className="fa-inline-input" data-testid="desk-title-input" aria-label={t('side.renamePairing')} autoFocus defaultValue={name} onFocus={e => e.currentTarget.select()}
          onBlur={e => void commit(e.currentTarget.value)}
          onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } else if (e.key === 'Escape') { e.preventDefault(); e.currentTarget.value = name; e.currentTarget.blur(); } }} />
      ) : (
        <Tooltip label={`${name} · ${t('side.renamePairing')}`}>
          <button type="button" className="fa-desk-name" data-testid="desk-title" onClick={() => setEditing(true)}><span>{name}</span><Icon name="edit" size={12} /></button>
        </Tooltip>
      )}
      <BetaBadge />
    </span>
  );
}
