import type { Api } from '../../api';
import { formatNumber, t } from '../../i18n';
import { useNoticeStore } from '../../store/notices';
import { useUiStore } from '../../store/ui';
import { libErr } from './SyncDialog';

/** Dùng Organized Library cũ làm Library: chuyển file, báo kết quả kèm Hoàn tác (organized_resort_undo). Trả true nếu chuyển được. */
export async function runAdopt(api: Api, onChanged?: () => void): Promise<boolean> {
  const push = useNoticeStore.getState().push;
  try {
    const r = await api.libraryAdoptOrganized();
    push({
      kind: 'info', text: t('lib.adopt.done', { n: formatNumber(r.moved) }) + (r.failed > 0 ? t('lib.adopt.failed', { n: formatNumber(r.failed) }) : ''),
      action: { label: t('lib.adopt.undo'), run: () => { void api.organizedResortUndo(r.batchId).then(() => { push({ kind: 'info', text: t('lib.adopt.undone') }); useUiStore.getState().bumpLibrary(true); onChanged?.(); }, e => push({ kind: 'error', text: libErr(e) })); } },
    });
    useUiStore.getState().bumpLibrary(true);
    onChanged?.();
    return true;
  } catch (e) { push({ kind: 'error', text: libErr(e) }); return false; }
}
