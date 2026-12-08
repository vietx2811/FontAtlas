import { useEffect, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { CmdError, type SettingsDto } from '../../../api';
import { type AiActivationEvent } from '../../../api/aiActivation';
import { setLocale, t } from '../../../i18n';
import { createNoticeStore } from '../../../store/notices';
import { NoticeStack } from '../../NoticeStack';
import { AiActivationLog } from '../AiActivationLog';
import { AiActivationToasts, aiActivationText, undoErrorKey } from '../AiActivationToasts';

type Api = ReturnType<typeof createMockApi> & { emit(e: Omit<AiActivationEvent, 'logId'>): AiActivationEvent };
const mk = (o: Parameters<typeof createMockApi>[0] = {}) => createMockApi(o) as Api;
const nowSec = () => Math.floor(Date.now() / 1000);
afterEach(() => { cleanup(); setLocale('vi'); });

const Harness = ({ api, init }: { api: Api; init?: boolean }) => {
  const [s, setS] = useState<SettingsDto | null>(null);
  useEffect(() => { void (async () => { if (init !== undefined) await api.setSettings({ aiMcpActivate: init } as Partial<SettingsDto>); setS(await api.getSettings()); })(); }, [api, init]);
  return s ? <AiActivationLog api={api} s={s} patch={async p => { setS(await api.setSettings(p)); }} /> : null;
};
describe('AI bật/tắt font — công tắc', () => {
  it('mặc định BẬT; tắt rồi bật lại; lỗi lưu thì giữ nguyên', async () => {
    const api = mk();
    render(<Harness api={api} />);
    const sw = await screen.findByTestId('ai-activate-switch');
    expect(sw.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(sw);
    await waitFor(() => expect(sw.getAttribute('aria-checked')).toBe('false'));
    api.setSettings = async () => { throw new Error('x'); };
    fireEvent.click(sw);
    await screen.findByTestId('ai-activate-error');
    expect(sw.getAttribute('aria-checked')).toBe('false');
  });
  it('đọc lại giá trị đã lưu là tắt', async () => {
    render(<Harness api={mk()} init={false} />);
    await waitFor(() => expect(screen.getByTestId('ai-activate-switch').getAttribute('aria-checked')).toBe('false'));
  });
});

describe('AI bật/tắt font — toast', () => {
  it('hiện "vừa bật n font" + Hoàn tác; bấm gọi undoAiActivation', async () => {
    const api = mk(); const store = createNoticeStore();
    render(<><AiActivationToasts api={api} store={store} /><NoticeStack store={store} /></>);
    await act(async () => { await Promise.resolve(); });
    let ev!: AiActivationEvent;
    await act(async () => { ev = api.emit({ app: 'Claude Code', action: 'activate', done: 3, skipped: 1, failed: 0, undoUntil: nowSec() + 30 }); });
    expect((await screen.findByRole('status')).textContent).toContain('Claude Code vừa bật 3 font'); // Sonner dựng toast ở nhịp sau
    expect(screen.getByRole('status').textContent).toContain('bỏ qua 1');
    fireEvent.click(screen.getByRole('button', { name: 'Hoàn tác' }));
    await waitFor(async () => expect((await api.listAiLog(0, 10)).entries.find(e => e.id === ev.logId)?.undone).toBe(true));
  });
  it('hết hạn Hoàn tác thì toast không có nút; không có gì làm thì không hiện', async () => {
    const api = mk(); const store = createNoticeStore();
    render(<><AiActivationToasts api={api} store={store} /><NoticeStack store={store} /></>);
    await act(async () => { await Promise.resolve(); });
    await act(async () => { api.emit({ app: 'Cursor', action: 'deactivate', done: 2, skipped: 0, failed: 0, undoUntil: nowSec() - 5 }); });
    expect((await screen.findByRole('status')).textContent).toContain('Cursor vừa tắt 2 font');
    expect(screen.queryByRole('button', { name: 'Hoàn tác' })).toBeNull();
    await act(async () => { api.emit({ app: 'Cursor', action: 'activate', done: 0, skipped: 0, failed: 0, undoUntil: nowSec() + 30 }); });
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });
  it('en: câu đúng', () => {
    setLocale('en');
    expect(aiActivationText({ app: 'Claude', action: 'activate', done: 3, skipped: 0, failed: 1 })).toBe('Claude just activated 3 fonts (1 failed)');
    expect(t('ai.act.undo')).toBe('Undo');
  });
});

describe('AI bật/tắt font — nhật ký', () => {
  const entry = (id: number, o: object = {}) => ({ id, at: nowSec() - id * 60, app: 'Claude Code', action: 'activate' as const, done: 3, skipped: 0, failed: 0, requested: 3, skipCodes: [], undone: false, canUndo: true, ...o });
  it('liệt kê, hoàn tác từ nhật ký, xoá nhật ký', async () => {
    const api = mk({ aiActivation: { log: [entry(1), entry(2, { skipped: 2, skipCodes: ['rate_limited', 'busy'] }), entry(3, { undone: true, canUndo: false })] } });
    render(<Harness api={api} />);
    expect(await screen.findAllByTestId('ai-log-row')).toHaveLength(3);
    expect(screen.getAllByTestId('ai-log-undo')).toHaveLength(2);
    expect(screen.getByTestId('ai-log-undone')).toBeTruthy();
    expect(screen.getByTestId('ai-log-skipped').textContent).toContain('bỏ qua 2');
    fireEvent.click(screen.getAllByTestId('ai-log-undo')[0]);
    await waitFor(() => expect(screen.getAllByTestId('ai-log-undo')).toHaveLength(1));
    fireEvent.click(screen.getByTestId('ai-log-clear'));
    expect((await screen.findByTestId('ai-log-clear-note')).textContent).toMatch(/CẢ nhật ký/);
    fireEvent.click(screen.getByTestId('ai-log-clear-cancel'));
    await waitFor(() => expect(screen.queryByTestId('ai-log-clear-note')).toBeNull());
    expect(screen.getAllByTestId('ai-log-row')).toHaveLength(3); // Huỷ: giữ nguyên
    fireEvent.click(screen.getByTestId('ai-log-clear'));
    fireEvent.click(await screen.findByTestId('ai-log-clear-confirm'));
    await screen.findByTestId('ai-log-empty');
    expect(screen.queryAllByTestId('ai-log-row')).toHaveLength(0);
  });
  it('nút xoá bật khi CHỈ nhật ký gửi có dòng; tắt khi cả hai trống', async () => {
    const api = mk({ aiActivation: { shareLog: [{ at: nowSec() - 60, app: 'Claude Code', kind: 'path', bytes: 0, licenseClass: 'unknown' }] } });
    render(<Harness api={api} />);
    await screen.findByTestId('ai-log-empty');
    await waitFor(() => expect(screen.getByTestId('ai-log-clear').getAttribute('aria-disabled')).toBeNull());
    cleanup();
    render(<Harness api={mk()} />);
    await screen.findByTestId('ai-log-empty');
    expect(screen.getByTestId('ai-log-clear').getAttribute('aria-disabled')).toBe('true');
  });
  it('đang mở mà AI vừa bật/tắt: bảng tự có dòng mới; nhiều sự kiện dồn không nạp chồng; huỷ đăng ký khi đóng', async () => {
    const api = mk();
    const spy = vi.spyOn(api, 'listAiLog');
    const { unmount } = render(<Harness api={api} />);
    await screen.findByTestId('ai-log-empty');
    const n0 = spy.mock.calls.length;
    await act(async () => { api.emit({ app: 'Claude Code', action: 'activate', done: 3, skipped: 0, failed: 0, undoUntil: nowSec() + 30 }); });
    await waitFor(() => expect(screen.getAllByTestId('ai-log-row')).toHaveLength(1));
    await act(async () => { for (let i = 0; i < 5; i++) api.emit({ app: 'Cursor', action: 'deactivate', done: 1, skipped: 0, failed: 0, undoUntil: nowSec() + 30 }); });
    await waitFor(() => expect(screen.getAllByTestId('ai-log-row')).toHaveLength(6));
    expect(spy.mock.calls.length - n0).toBeLessThan(8); // 6 sự kiện → không quá một lượt nạp mỗi sự kiện, dồn khi đang nạp
    unmount();
    const after = spy.mock.calls.length;
    await act(async () => { api.emit({ app: 'Cursor', action: 'activate', done: 1, skipped: 0, failed: 0, undoUntil: nowSec() + 30 }); });
    expect(spy.mock.calls.length).toBe(after);
  });
  it('bản chạy thật chưa có lệnh: ẩn nhật ký, công tắc vẫn dùng được', async () => {
    const api = mk({ aiActivation: { unsupported: true } });
    render(<Harness api={api} />);
    // chờ phần thân render xong trước: lúc còn rỗng thì "không có nhật ký" đúng một cách vô nghĩa
    await screen.findByTestId('ai-activate-switch');
    await waitFor(() => expect(screen.queryByTestId('ai-log')).toBeNull());
  });
});

describe('AI bật/tắt font — lỗi hoàn tác', () => {
  it('mã lỗi thành chuỗi đúng; hoàn tác một phần hiện ở nhật ký', async () => {
    expect(undoErrorKey(new CmdError('already_undone', 'x'))).toBe('ai.act.undo.done');
    expect(undoErrorKey(new CmdError('undo_partial', 'x'))).toBe('ai.act.undo.partial');
    expect(undoErrorKey(new CmdError('app_busy', 'x'))).toBe('ai.act.undo.busy');
    expect(undoErrorKey(new Error('boom'))).toBe('ai.act.undo.fail');
    const api = mk({ aiActivation: { log: [{ id: 1, at: nowSec(), app: 'Claude', action: 'activate', requested: 2, done: 2, skipped: 0, failed: 0, skipCodes: [], undone: false, canUndo: true }] } });
    api.undoAiActivation = async () => { throw new CmdError('undo_partial', 'x'); };
    render(<Harness api={api} />);
    fireEvent.click(await screen.findByTestId('ai-log-undo'));
    expect((await screen.findByTestId('ai-log-error')).textContent).toBe('Hoàn tác được một phần.');
  });
});
