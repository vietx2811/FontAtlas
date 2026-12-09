// Tự cập nhật: backend giữ trạng thái (kiểm, tải, cài); FE chỉ vẽ, báo một lần mỗi bản mới và chuyển lỗi thành lời.
import { create } from 'zustand';
import type { Api, UpdateStatusDto } from '../api';
import { hasKey, t } from '../i18n';
import { useNoticeStore } from './notices';
import { useInboxStore } from './inbox';

export const useUpdateStore = create<{ status: UpdateStatusDto | null }>()(() => ({ status: null }));
const KEY = 'update';
let announced: string | null = null;
export const resetUpdate = (): void => { announced = null; useUpdateStore.setState({ status: null }); };

export const updateErrorText = (e: { code?: string; message?: string }): string =>
  e.code && hasKey(`err.${e.code}`) ? t(`err.${e.code}` as never) : t('err.generic', { code: e.code ?? e.message ?? '?' });
export const updatePercent = (s: UpdateStatusDto): number | null =>
  s.totalBytes && s.totalBytes > 0 ? Math.min(100, Math.round((s.downloadedBytes / s.totalBytes) * 100)) : null;

function apply(api: Api, status: UpdateStatusDto): void {
  useUpdateStore.setState({ status });
  if (status.phase === 'available' && status.version && announced !== status.version) {
    announced = status.version;
    const text = t('upd.available', { v: status.version });
    const action = { label: t('upd.restart'), run: () => void updateAndRestart(api) };
    useNoticeStore.getState().push({ kind: 'info', key: KEY, ttlMs: Infinity, text, action });
    useInboxStore.getState().add({ key: KEY, group: 'action', icon: 'up', title: text, action });
  }
  if (status.phase === 'upToDate') useInboxStore.getState().removeKey(KEY);
}

/** Nghe sự kiện trước rồi đọc trạng thái: lần kiểm lúc mở app có thể xong trước khi giao diện kịp nghe. */
export async function startUpdateSync(api: Api): Promise<() => void> {
  const off = await api.updateSubscribe(s => apply(api, s));
  apply(api, await api.updateStatus());
  return off;
}

let installing = false;
export async function updateAndRestart(api: Api): Promise<void> {
  if (installing) return;
  installing = true;
  const notices = useNoticeStore.getState();
  try {
    const now = await api.updateStatus();
    if (now.phase !== 'ready') {
      notices.push({ kind: 'info', key: KEY, ttlMs: Infinity, text: t('upd.downloading', { v: now.version ?? '' }) });
      useUpdateStore.setState({ status: await api.updateDownload() });
    }
    notices.push({ kind: 'info', key: KEY, ttlMs: Infinity, text: t('upd.installing') });
    await api.updateInstall();
  } catch (e) {
    notices.push({ kind: 'error', key: KEY, text: updateErrorText(e as { code?: string; message?: string }) });
  } finally { installing = false; }
}
