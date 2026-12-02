import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActivationReportDto } from '../../../api';
import { createMockApi } from '../../../api/mock';
import { setLocale } from '../../../i18n';
import { useNoticeStore } from '../../../store/notices';
import { useUiStore } from '../../../store/ui';
import { busyFaces, busyN, busyPart, pushBusyOnly } from '../busyNotice';
import { useActivationFlow } from '../useActivationFlow';

const rep = (kinds: string[], extra: Record<string, unknown> = {}): ActivationReportDto => ({ results: kinds.map((k, i) => ({ hashHex: `h${i}`, requestedFaces: [0], outcome: { kind: k } })) as never, changed: 0, needsConfirmation: 0, failed: 0, busy: 0, busyHashes: [], ...extra } as unknown as ActivationReportDto);
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

describe('font đang bận (sau Tắt hết / đổi scope / chuyển font)', () => {
  beforeEach(() => { setLocale('vi'); useNoticeStore.setState({ notices: [] }); });
  afterEach(() => setLocale('vi'));

  it('số và danh sách font cùng một nguồn (kết quả theo file); chỉ khi không có kết quả theo file mới dùng report.busy', () => {
    expect(busyN(rep(['deactivated', 'busy', 'busy']))).toBe(2);
    expect(busyN(rep(['busy', 'busy'], { busy: 9 }))).toBe(2); // khớp nút Thử lại, không lấy 9
    expect(busyN(rep([], { busy: 5 }))).toBe(5);
    expect(busyN(rep(['busy'], { busy: 3, busyHashes: ['h0', 'x1', 'x2'] }))).toBe(3); // busyHashes bổ sung font mà results không còn; số = số hash trong danh sách
    expect(busyFaces(rep(['busy'], { busyHashes: ['h0', 'x1'] }))).toEqual([{ hashHex: 'h0', faceIndex: 0 }, { hashHex: 'x1', faceIndex: 0 }]);
    expect(busyFaces(rep(['busy', 'deactivated', 'busy']))).toEqual([{ hashHex: 'h0', faceIndex: 0 }, { hashHex: 'h2', faceIndex: 0 }]);
    expect(busyPart(rep(['deactivated']))).toBeNull();
  });

  it('câu số ít/nhiều ở cả hai ngôn ngữ', () => {
    expect(busyPart(rep(['busy']))).toBe('1 font đang bận, sẽ thử lại');
    setLocale('en');
    expect(busyPart(rep(['busy']))).toBe('1 font busy, will retry');
    expect(busyPart(rep(['busy', 'busy']))).toBe('2 fonts busy, will retry');
  });

  it('pushBusyOnly: im lặng khi không bận (và không phải thử lại); bận → một thông báo + Thử lại; thử lại xong thì nói đã xong, không đẩy tóm tắt rỗng', () => {
    const retry = vi.fn();
    pushBusyOnly(rep(['deactivated']), retry); expect(useNoticeStore.getState().notices).toHaveLength(0);
    pushBusyOnly(rep(['busy', 'busy']), retry);
    const n = useNoticeStore.getState().notices.at(-1)!; expect(n.text).toBe('2 font đang bận, sẽ thử lại'); expect(n.action?.label).toBe('Thử lại');
    act(() => n.action!.run()); expect(retry).toHaveBeenCalledTimes(1);
    useNoticeStore.setState({ notices: [] });
    pushBusyOnly(rep(['deactivated']), retry, true);
    expect(useNoticeStore.getState().notices.map(x => x.text)).toEqual(['Đã xong: không còn font nào bận.']);
  });

  it('đổi scope gặp font bận → thông báo gộp (không báo từng file); Thử lại gọi lại set_scope với đúng font bận', async () => {
    const api = createMockApi();
    const spy = vi.spyOn(api, 'activationSetScope').mockResolvedValueOnce(rep(['busy', 'busy'])).mockResolvedValue(rep(['activated']));
    const { result } = renderHook(() => useActivationFlow(api));
    await act(async () => { await result.current.setScope([{ hashHex: 'h0', faceIndex: 0 }, { hashHex: 'h1', faceIndex: 0 }], 'persistent'); });
    const notices = useNoticeStore.getState().notices;
    expect(notices).toHaveLength(1); expect(notices[0].text).toMatch(/^2 font đang bận/);
    await act(async () => { notices[0].action!.run(); await new Promise(r => setTimeout(r, 0)); });
    expect(spy).toHaveBeenLastCalledWith([{ hashHex: 'h0', faceIndex: 0 }, { hashHex: 'h1', faceIndex: 0 }], 'persistent');
    expect(useNoticeStore.getState().notices.at(-1)!.text).toBe('Đã xong: không còn font nào bận.');
  });

});
