// Xuất Font Set ra thư mục: CHÉP file (không di chuyển) qua `export_faces_to_folder`, rồi báo kết quả bằng toast
// (số file đã chép, số font bị bỏ qua, nút Hiện trong Finder). Việc ≥8 font hiện ở khay Tác vụ (task.export).
import type { Api, FaceKeyDto } from '../../api';
import { t, tn } from '../../i18n';
import { useNoticeStore } from '../../store/notices';

export async function exportFaces(api: Api, faces: FaceKeyDto[], dest: string, opts: { zip?: boolean; zipName?: string } = {}): Promise<void> {
  const push = useNoticeStore.getState().push;
  try {
    const r = await api.exportFacesToFolder(faces, dest, { zip: !!opts.zip, zipName: opts.zip ? opts.zipName ?? null : null });
    const skipped = r.skipped.length;
    const text = r.cancelled
      ? tn('export.cancelled', { n: r.copied })
      : opts.zip ? tn(skipped ? 'export.zipSkipped' : 'export.zipDone', { n: r.copied, skipped })
      : skipped ? tn('export.doneSkipped', { n: r.copied, skipped }) : tn('export.done', { n: r.copied });
    push({ kind: 'info', key: 'export-done', ttlMs: 12000, text, action: { label: t('export.reveal'), run: () => { void api.revealLocation(r.target).catch(() => undefined); } } });
  } catch (e) {
    push({ kind: 'error', key: 'export-fail', text: t('export.fail', { msg: (e as Error)?.message ?? String(e) }) });
  }
}
