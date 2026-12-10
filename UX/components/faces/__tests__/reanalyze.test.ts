import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '../../../api';
import type { ReanalyzeReportDto } from '../../../bindings';
import { useNoticeStore } from '../../../store/notices';
import { useUiStore } from '../../../store/ui';
import { reanalyzeSummary, runReanalyze, runReanalyzeSource } from '../reanalyze';

const rep = (over: Partial<ReanalyzeReportDto> = {}): ReanalyzeReportDto =>
  ({ files: 2, faces: 3, failed: 0, changed: 0, skippedMissing: 0, skippedCloud: 0, skippedAdobe: 0, cancelled: false, ...over });
const key = (n: number) => ({ hashHex: `h${n}`, faceIndex: 0 });

describe('reanalyze', () => {
  beforeEach(() => useNoticeStore.setState({ notices: [] }));

  it('summary counts files and names every skip reason', () => {
    expect(reanalyzeSummary(rep())).toEqual({ kind: 'info', text: 'Đã phân tích lại 2 file' });
    const s = reanalyzeSummary(rep({ failed: 1, changed: 2, skippedMissing: 3, skippedCloud: 4, skippedAdobe: 5, cancelled: true }));
    expect(s.text).toBe('Đã phân tích lại 2 file · 1 file lỗi, giữ kết quả cũ · 2 file đã đổi nội dung (quét lại nguồn) · 3 không thấy file · 4 chưa tải từ cloud · 5 do Adobe Fonts quản lý · đã dừng giữa chừng');
    expect(reanalyzeSummary(rep({ files: 0, failed: 1 })).kind).toBe('error');
  });

  it('sends each face once and reports', async () => {
    const reanalyzeFaces = vi.fn().mockResolvedValue(rep());
    await runReanalyze({ reanalyzeFaces } as unknown as Api, [key(1), key(2), key(1)]);
    expect(reanalyzeFaces).toHaveBeenCalledWith([key(1), key(2)]);
    expect(useNoticeStore.getState().notices.map(n => n.text)).toEqual(['Đã phân tích lại 2 file']);
  });

  it('re-analyzing faces refreshes in place: no grid remount, no libraryRev bump', async () => {
    const reanalyzeFaces = vi.fn().mockResolvedValue(rep({ files: 1, faces: 1 }));
    const b = useUiStore.getState();
    await runReanalyze({ reanalyzeFaces } as unknown as Api, [key(1)]);
    const a = useUiStore.getState();
    expect(a.gridRev).toBe(b.gridRev);
    expect(a.libraryRev).toBe(b.libraryRev);
    expect(a.contentRev).toBe(b.contentRev + 1);
  });

  it('falls back to the full reload when a file changed on disk', async () => {
    const reanalyzeFaces = vi.fn().mockResolvedValue(rep({ changed: 1 }));
    const before = useUiStore.getState().gridRev;
    await runReanalyze({ reanalyzeFaces } as unknown as Api, [key(1)]);
    expect(useUiStore.getState().gridRev).toBe(before + 1);
  });

  it('does not touch the library when nothing was analyzed', async () => {
    const reanalyzeFaces = vi.fn().mockResolvedValue(rep({ files: 0, failed: 0 }));
    const b = useUiStore.getState();
    await runReanalyze({ reanalyzeFaces } as unknown as Api, [key(1)]);
    expect(useUiStore.getState()).toMatchObject({ gridRev: b.gridRev, libraryRev: b.libraryRev, contentRev: b.contentRev });
  });

  it('does nothing without faces; reports a failed call', async () => {
    const reanalyzeFaces = vi.fn().mockRejectedValue(new Error('bận'));
    const api = { reanalyzeFaces } as unknown as Api;
    await runReanalyze(api, []);
    expect(reanalyzeFaces).not.toHaveBeenCalled();
    await runReanalyze(api, [key(1)]);
    expect(useNoticeStore.getState().notices[0]).toMatchObject({ kind: 'error', text: 'Không phân tích lại được: bận' });
  });

  it('a whole source: reads every page of faces, then re-analyzes them', async () => {
    const queryFaces = vi.fn()
      .mockResolvedValueOnce({ total: 3, items: [key(1), key(2)] })
      .mockResolvedValueOnce({ total: 3, items: [key(3)] });
    const reanalyzeFaces = vi.fn().mockResolvedValue(rep({ files: 3 }));
    const gridBefore = useUiStore.getState().gridRev;
    await runReanalyzeSource({ queryFaces, reanalyzeFaces } as unknown as Api, 7);
    expect(queryFaces.mock.calls.map(c => [c[0].sourceIds, c[0].offset])).toEqual([[[7], 0], [[7], 2]]);
    expect(reanalyzeFaces).toHaveBeenCalledWith([key(1), key(2), key(3)]);
    expect(useUiStore.getState().gridRev).toBe(gridBefore + 1); // cả nguồn: nạp lại đầy đủ
  });
});
