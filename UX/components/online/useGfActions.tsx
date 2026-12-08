// Việc trên một họ Google Fonts (menu chuột phải + khung xem nhanh): bật/tắt, chỉ tải, cập nhật, gỡ bản tải có Hoàn tác.
import { useState } from 'react';
import type { Api } from '../../api';
import type { FamilyCardDto } from '../../bindings';
import { t } from '../../i18n';
import { useNoticeStore } from '../../store/notices';
import { useOnlineStore } from '../../store/online';
import { Modal } from '../Modal';
import { codeOf, errText } from './gfText';

export function useGfActions(api: Api) {
  const push = useNoticeStore(s => s.push);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [removing, setRemoving] = useState<FamilyCardDto | null>(null);
  const bump = () => useOnlineStore.getState().bump();
  const fail = (e: unknown) => push({ kind: 'error', text: errText(codeOf(e)) });
  const run = (c: FamilyCardDto, go: () => Promise<unknown>) => {
    setPending(p => new Set(p).add(c.family));
    void go().catch(fail).finally(() => { setPending(p => { const n = new Set(p); n.delete(c.family); return n; }); bump(); });
  };
  const confirmRemove = () => {
    const c = removing; if (!c) return;
    setRemoving(null);
    // BE từ chối gỡ họ đang bật (lỗi `active`): tắt trước, đúng như hộp xác nhận đã nói.
    const wasActive = c.availability === 'active';
    void (wasActive ? api.gfDeactivate(c.family) : Promise.resolve()).then(() => api.gfRemoveDownload(c.family)).then(r => {
      bump();
      push({ kind: 'info', key: `gf-rm:${c.family}`, text: t('on.rm.done', { family: c.family }), action: { label: t('on.undo'), run: () => {
        void api.gfUndoRemove(r.undoToken).then(() => (wasActive ? api.gfDownload(c.family, true) : undefined)).then(bump, fail);
      } } });
    }, fail);
  };
  return {
    pending,
    activate: (c: FamilyCardDto) => run(c, () => api.gfDownload(c.family, true)),
    deactivate: (c: FamilyCardDto) => run(c, () => api.gfDeactivate(c.family)),
    download: (c: FamilyCardDto) => run(c, () => api.gfDownload(c.family, false)),
    update: (c: FamilyCardDto) => run(c, () => api.gfUpdate(c.family)),
    remove: setRemoving,
    dialog: removing && (
      <Modal title={t('on.rm.title', { family: removing.family })} onClose={() => setRemoving(null)}>
        <p data-testid="gf-rm-body">{t(removing.availability === 'active' ? 'on.rm.bodyActive' : 'on.rm.body')}</p>
        <div className="fa-modal-actions"><button type="button" autoFocus onClick={() => setRemoving(null)}>{t('on.rm.cancel')}</button><button type="button" className="danger" data-testid="gf-rm-confirm" onClick={confirmRemove}>{t('on.rm.ok')}</button></div>
      </Modal>
    ),
  };
}
export type GfActions = ReturnType<typeof useGfActions>;
