import { CmdError, type Api } from '../../api';
import { t } from '../../i18n';
import { useNoticeStore } from '../../store/notices';

/** Xoá một Font List (backend tắt font trước) kèm toast Hoàn tác thật. Dùng chung cho thanh bên và trang Font Lists. */
export async function deleteFontList(api: Api, list: { id: number; name: string }, o: { deleted(): unknown; restored(): unknown; fail(message: string): void }): Promise<void> {
  const say = (e: unknown) => o.fail(e instanceof CmdError && e.code === 'undo_expired' ? t('err.undo_expired') : t('side.opFail', { msg: (e as Error)?.message ?? String(e) }));
  try {
    const { token } = await api.deleteFontList(list.id);
    await o.deleted();
    // Cùng tên xoá lần nữa phải mang token mới: gỡ toast cũ trước (store bỏ qua toast trùng chữ).
    const key = `del-col-${list.id}`;
    useNoticeStore.getState().dismissKey(key);
    useNoticeStore.getState().push({ kind: 'info', key, ttlMs: 10000, text: t('smenu.delCol.done', { name: list.name }), action: { label: t('smenu.undo'), run: () => { void api.restoreFontList(token).then(() => o.restored()).catch(say); } } });
  } catch (e) { say(e); }
}
