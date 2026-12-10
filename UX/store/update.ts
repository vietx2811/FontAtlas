// Tự cập nhật: backend giữ trạng thái (kiểm, tải, cài); FE chỉ vẽ, báo một lần mỗi bản mới và chuyển lỗi thành lời.
import { create } from 'zustand';
import type { Api, UpdateStatusDto } from '../api';
import { hasKey, t } from '../i18n';
import { useNoticeStore } from './notices';
import { useInboxStore } from './inbox';
import { afterSplash } from '../components/splash/splashState';

type UpdateUi = { status: UpdateStatusDto | null; overlay: boolean; skipped: string | null };
export const useUpdateStore = create<UpdateUi>()(() => ({ status: null, overlay: false, skipped: null }));
/** Bản người dùng đã chọn "Bỏ qua" (đúng chuỗi phiên bản); bản mới hơn thì báo lại. Lưu ở khoá chung, không cần đổi backend. */
export const SKIP_KEY = 'ui.update.skipped';
export const openUpdateOverlay = (): void => useUpdateStore.setState({ overlay: true });
export const closeUpdateOverlay = (): void => useUpdateStore.setState({ overlay: false });
function clearAnnouncement(): void { useNoticeStore.getState().dismissKey(KEY); useInboxStore.getState().removeKey(KEY); }
export async function skipUpdate(api: Api, version: string): Promise<void> {
  useUpdateStore.setState({ skipped: version, overlay: false });
  clearAnnouncement();
  try { await api.setSetting(SKIP_KEY, version); } catch (e) { console.warn('skip update not saved', e); }
}
const KEY = 'update';
let announced: string | null = null;
export const resetUpdate = (): void => { announced = null; useUpdateStore.setState({ status: null, overlay: false, skipped: null }); };

export const updateErrorText = (e: { code?: string; message?: string }): string =>
  e.code && hasKey(`err.${e.code}`) ? t(`err.${e.code}` as never) : t('err.generic', { code: e.code ?? e.message ?? '?' });
export const updatePercent = (s: UpdateStatusDto): number | null =>
  s.totalBytes && s.totalBytes > 0 ? Math.min(100, Math.round((s.downloadedBytes / s.totalBytes) * 100)) : null;

function announce(version: string): void {
  const text = t('upd.available', { v: version });
  const action = { label: t('upd.view'), run: openUpdateOverlay };
  useNoticeStore.getState().push({ kind: 'info', key: KEY, ttlMs: Infinity, text, action });
  useInboxStore.getState().add({ key: KEY, group: 'action', icon: 'up', title: text, action });
}

function apply(status: UpdateStatusDto): void {
  useUpdateStore.setState({ status });
  if (status.phase === 'available' && status.version && announced !== status.version && useUpdateStore.getState().skipped !== status.version) {
    const v = status.version;
    announced = v;
    // Không báo khi splash/onboarding còn hiện: xếp hàng tới khi app sẵn sàng, rồi kiểm lại (có thể đã bỏ qua hoặc hết bản mới).
    afterSplash(() => { const cur = useUpdateStore.getState(); if (cur.skipped !== v && cur.status?.version === v && cur.status.phase !== 'upToDate') announce(v); });
  }
  if (status.phase === 'upToDate') useInboxStore.getState().removeKey(KEY);
}

/** Nghe sự kiện trước rồi đọc trạng thái: lần kiểm lúc mở app có thể xong trước khi giao diện kịp nghe. */
export async function startUpdateSync(api: Api): Promise<() => void> {
  try { useUpdateStore.setState({ skipped: await api.getSetting(SKIP_KEY) }); } catch { /* không đọc được: coi như chưa bỏ qua bản nào */ }
  const off = await api.updateSubscribe(s => apply(s));
  apply(await api.updateStatus());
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
