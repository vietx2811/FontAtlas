// "Phân tích lại": gọi backend (tiến độ hiện ở khay việc nền), báo tóm tắt, làm tươi đúng các thẻ bị ảnh hưởng (tại chỗ, giữ cuộn và lựa chọn).
import type { Api, FaceKeyDto } from '../../api';
import type { ReanalyzeReportDto } from '../../bindings';
import { formatNumber, t, tn } from '../../i18n';
import { useNoticeStore } from '../../store/notices';
import { useUiStore } from '../../store/ui';

const PAGE = 2000;
const say = (kind: 'info' | 'error', text: string): void => void useNoticeStore.getState().push({ kind, text });
const fail = (e: unknown): void => say('error', t('reanalyze.fail', { msg: (e as { message?: string } | null)?.message ?? String(e) }));

export function reanalyzeSummary(r: ReanalyzeReportDto): { kind: 'info' | 'error'; text: string } {
  const skips = [
    ['reanalyze.failed', r.failed], ['reanalyze.changed', r.changed], ['reanalyze.missing', r.skippedMissing],
    ['reanalyze.cloud', r.skippedCloud], ['reanalyze.adobe', r.skippedAdobe],
  ] as const;
  const parts = [
    tn('reanalyze.done', { n: r.files }),
    ...skips.flatMap(([key, n]) => (n > 0 ? [t(key, { n: formatNumber(n) })] : [])),
    ...(r.cancelled ? [t('reanalyze.cancelled')] : []),
  ];
  return { kind: r.files === 0 && r.failed > 0 ? 'error' : 'info', text: parts.join(' · ') };
}

/** `full`: nạp lại cả lưới + thư viện (cả nguồn). Mặc định chỉ làm tươi tại chỗ (contentRev); file đổi nội dung (changed > 0) cũng nạp đầy đủ vì phải quét lại. */
export async function runReanalyze(api: Api, faces: readonly FaceKeyDto[], opts: { full?: boolean } = {}): Promise<void> {
  const unique = [...new Map(faces.map(f => [`${f.hashHex}:${f.faceIndex}`, { hashHex: f.hashHex, faceIndex: f.faceIndex }])).values()];
  if (!unique.length) return;
  try {
    const report = await api.reanalyzeFaces(unique);
    const s = reanalyzeSummary(report);
    say(s.kind, s.text);
    if (report.files + report.failed > 0) {
      if (opts.full || report.changed > 0) useUiStore.getState().bumpLibrary(true);
      else useUiStore.getState().bumpContent();
    }
  } catch (e) { fail(e); }
}

/** Mọi font của một nguồn (thư mục hoặc Library). */
export async function runReanalyzeSource(api: Api, sourceId: number): Promise<void> {
  const faces: FaceKeyDto[] = [];
  try {
    for (;;) {
      const page = await api.queryFaces({ sourceIds: [sourceId], offset: faces.length, limit: PAGE });
      faces.push(...page.items);
      if (!page.items.length || faces.length >= page.total) break;
    }
  } catch (e) { fail(e); return; }
  await runReanalyze(api, faces, { full: true });
}
