import { useEffect, useState } from 'react';
import type { Api } from '../../api';
import { t } from '../../i18n';
import { useUiStore } from '../../store/ui';
import type { ComboSuggestionDto } from '../../bindings';
import { StudioGuide } from './StudioGuide';
import { openPairing } from './openPairing';
import { createPairing } from './pairingName';
import './desk.css';

/** Pairing Studio khi chưa có Pairing nào: một câu giải thích và nút tạo. */
export function PairingStudioEmpty({ api }: { api: Api }): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Esc thoát Studio như màn Pairing (không cướp Esc của ô nhập, hộp thoại hay bộ gõ).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.closest('[role=dialog]'))) return;
      e.preventDefault(); useUiStore.getState().closeDesk();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const create = async (starter?: ComboSuggestionDto) => {
    setBusy(true); setError(null);
    try {
      const c = await createPairing(api);
      if (starter) { const first = c.combos[0] ?? (await api.createCombo(c.id)); for (const s of starter.slots) await api.setComboSlot(first.id, s.role.name, s.face); }
      await openPairing(api, c.id);
      useUiStore.getState().bumpLibrary(false); // thanh bên đếm lại
    } catch (e) {
      setError(t('desk.opFail', { msg: e instanceof Error ? e.message : String(e) }));
      setBusy(false);
    }
  };
  return (
    <div className="fa-studio-empty" data-testid="studio-empty">
      <h1>{t('side.studio')}</h1>
      <p>{t('studio.empty')}</p>
      <button type="button" data-testid="studio-create" disabled={busy} onClick={() => void create()}>{t('studio.create')}</button>
      <StudioGuide api={api} busy={busy} onUse={c => void create(c)} />
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
