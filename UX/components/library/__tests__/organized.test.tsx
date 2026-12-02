import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useNoticeStore } from '../../../store/notices';
import { issueSummary } from '../OrganizedImportDialog';
import { undoRelocate } from '../RelocateDialog';


describe('B7 — Organized Library (Cài đặt ▸ Thư viện)', () => {
  beforeEach(() => useNoticeStore.setState({ notices: [] }));
  afterEach(cleanup);

  it('issueSummary gộp theo mã', () => {
    expect(issueSummary([{ code: 'cloud_not_downloaded' }, { code: 'cloud_not_downloaded' }, { code: 'verify_failed' }])).toBe('2 chưa tải về máy; 1 chép xong nhưng kiểm nội dung không khớp');
  });

  it('Hoàn tác chuyển font: gọi activation_relocate_to với đường cũ đã ghi; báo số font không chuyển ngược được', async () => {
    const api = createMockApi();
    const spy = vi.spyOn(api, 'activationRelocateTo').mockResolvedValue({ results: [{ hashHex: 'aa', requestedFaces: [0], outcome: { kind: 'activated' } }, { hashHex: 'bb', requestedFaces: [0], outcome: { kind: 'missing_file' } }] as never, changed: 1, needsConfirmation: 0, failed: 1, busy: 0, busyHashes: [] });
    await undoRelocate(api, [{ face: { hashHex: 'aa', faceIndex: 0 }, path: '/Users/example/Fonts/a.ttf' }, { face: { hashHex: 'bb', faceIndex: 0 }, path: '/Users/example/Fonts/b.ttf' }]);
    expect(spy).toHaveBeenCalledWith([{ face: { hashHex: 'aa', faceIndex: 0 }, path: '/Users/example/Fonts/a.ttf' }, { face: { hashHex: 'bb', faceIndex: 0 }, path: '/Users/example/Fonts/b.ttf' }]);
    const n = useNoticeStore.getState().notices.at(-1)!; expect(n.kind).toBe('error'); expect(n.text).toMatch(/1 font về đường cũ/); expect(n.text).toMatch(/1 font không chuyển ngược được/);
  });
});
