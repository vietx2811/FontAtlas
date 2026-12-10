import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { CmdError, type BootEvent } from '../../../api';
import { useNoticeStore } from '../../../store/notices';
import { BootGate } from '../BootGate';
import { t } from '../../../i18n';

const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const app = <div data-testid="app">thư viện</div>;
beforeEach(() => useNoticeStore.setState({ notices: [] }));

describe('BootGate', { timeout: 15000 }, () => {
  it('ready and settled: straight to the library', async () => {
    render(<BootGate api={createMockApi()}>{app}</BootGate>);
    expect(await screen.findByTestId('app', {}, { timeout: 8000 })).toBeTruthy(); // chờ theo kết quả, không theo số lượt
  });

  it('first run: onboarding first, the library after "Vào thư viện"', async () => {
    const api = createMockApi({ firstRun: true });
    await api.setOnboardingStep('end');
    await api.setSettings({ uiLang: 'vi' }); // jsdom báo en-US; BootGate đọc ngôn ngữ đã lưu
    render(<BootGate api={api}>{app}</BootGate>);
    const h1 = await screen.findByRole('heading', { level: 1 }, { timeout: 8000 });
    expect(screen.queryByTestId('app')).toBeNull();
    expect(h1.textContent).toBe('Sẵn sàng');
    // Onboarding có thể render lại (reload trạng thái) khi máy bận, làm nút đã tìm bị tách khỏi DOM.
    // Luôn bấm nút hiện tại cho tới khi vào thư viện; finish() là idempotent.
    await waitFor(() => {
      if (!screen.queryByTestId('app')) fireEvent.click(screen.queryByRole('button', { name: 'Bắt đầu' }) ?? screen.getByRole('button', { name: 'Vào thư viện' }));
      expect(screen.getByTestId('app')).toBeTruthy();
    }, { timeout: 8000 });
  });

  it('shows what the backend is doing until it is ready, then moves on', async () => {
    const api = createMockApi();
    let push: (e: BootEvent) => void = () => {};
    const legacy = { found: false, preview: null, imported: null, resolved: null, error: null };
    vi.spyOn(api, 'startupStatus')
      .mockResolvedValueOnce({ phase: 'starting', storeError: null, libraryRecreated: false, userBackup: null, backupDir: null, legacy })
      .mockResolvedValue({ phase: 'ready', storeError: null, libraryRecreated: false, userBackup: null, backupDir: null, legacy });
    vi.spyOn(api, 'bootSubscribe').mockImplementation(async l => { push = l; return () => {}; });
    render(<BootGate api={api}>{app}</BootGate>);
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Đang mở thư viện/), { timeout: 8000 });
    expect(screen.queryByTestId('app')).toBeNull();
    act(() => push({ type: 'phase', phase: 'indexing' }));
    expect(screen.getByRole('status').textContent).toMatch(/chỉ mục/);
    act(() => push({ type: 'phase', phase: 'ready' }));
    expect(await screen.findByTestId('app', {}, { timeout: 8000 })).toBeTruthy();
  });

  it('a failed start shows the code and message with a retry, never a blank window', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'startupStatus').mockResolvedValue({ phase: 'failed', storeError: { code: 'store_unavailable', message: 'không mở được user.db', detail: null }, libraryRecreated: false, userBackup: '/b/user.db.bak', backupDir: null, legacy: { found: false, preview: null, imported: null, resolved: null, error: null } });
    render(<BootGate api={api}>{app}</BootGate>);
    // Chọn đúng alert lỗi khởi động; timer mock của test trước có thể đẩy thêm alert quét nguồn.
    const alert = (await screen.findByText(/store_unavailable/, {}, { timeout: 8000 })).closest('[role="alert"]') as HTMLElement;
    expect(alert).not.toBeNull();
    expect(alert.textContent).toMatch(/store_unavailable/);
    expect(alert.textContent).toMatch(/không mở được user.db/);
    expect(alert.textContent).toMatch(/\/b\/user\.db\.bak/);
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeTruthy();
    expect(screen.queryByTestId('app')).toBeNull();
  });

  it('a rebuilt library is explained once, with the reassurance that personal data is intact', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'startupStatus').mockResolvedValue({ phase: 'ready', storeError: null, libraryRecreated: true, userBackup: null, backupDir: null, legacy: { found: false, preview: null, imported: null, resolved: null, error: null } });
    render(<BootGate api={api}>{app}</BootGate>);
    await waitFor(() => expect(useNoticeStore.getState().notices.length).toBeGreaterThan(0), { timeout: 8000 });
    expect(useNoticeStore.getState().notices[0].text).toMatch(/Thư viện đã được tạo lại.*yêu thích.*còn nguyên/);
  });

  it('an error from startup_status itself is shown as a failure too', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'startupStatus').mockRejectedValue(new CmdError('internal', 'boom'));
    render(<BootGate api={api}>{app}</BootGate>);
    expect((await screen.findByText(/boom/, {}, { timeout: 8000 })).closest('[role="alert"]')).not.toBeNull();
  });
  it('a late phase event never pulls a ready gate back to loading', async () => {
    const api = createMockApi();
    let emit: ((e: BootEvent) => void) | undefined;
    vi.spyOn(api, 'bootSubscribe').mockImplementation(async l => { emit = l; return () => {}; });
    render(<BootGate api={api}>{app}</BootGate>);
    await screen.findByTestId('app', {}, { timeout: 8000 });
    act(() => emit?.({ type: 'phase', phase: 'scanning' } as BootEvent));
    await settle();
    expect(screen.getByTestId('app')).toBeTruthy();
  });
});

describe('BootGate: library from a newer version', () => {
  const failed = (backupDir: string | null) => ({ phase: 'failed' as const, storeError: { code: 'newer_schema', message: 'user: schema v26, app hỗ trợ tới v21', detail: null }, libraryRecreated: false, userBackup: null, backupDir, legacy: { found: false, preview: null, imported: null, resolved: null, error: null } });

  it('explains in plain words, opens the backup folder, and keeps restore steps and code collapsed', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'startupStatus').mockResolvedValue(failed('/data/backups'));
    const open = vi.spyOn(api, 'revealBackups');
    render(<BootGate api={api}>{app}</BootGate>);
    const h1 = await screen.findByRole('heading', { level: 1, name: t('boot.newer.title') }, { timeout: 8000 });
    const alert = h1.closest('[role="alert"]') as HTMLElement;
    expect(alert.textContent).toContain(t('boot.newer.body'));
    expect(alert.textContent).toContain(t('boot.newer.orRestore'));
    expect(alert.querySelector('details')?.textContent).toContain('/data/backups');
    expect(alert.querySelector('details')?.textContent).toContain(t('boot.newer.restore'));
    expect(screen.getByRole('button', { name: t('boot.newer.open') }).className).toBe('fa-boot-second');
    expect(alert.querySelector('details')?.open).toBe(false);
    expect(alert.querySelector('details')?.textContent).toContain('newer_schema');
    fireEvent.click(screen.getByRole('button', { name: t('boot.newer.open') }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('app')).toBeNull();
  });

  it('without a backup folder offers only retry', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'startupStatus').mockResolvedValue(failed(null));
    render(<BootGate api={api}>{app}</BootGate>);
    await screen.findByRole('heading', { level: 1, name: t('boot.newer.title') }, { timeout: 8000 });
    expect(screen.queryByRole('button', { name: t('boot.newer.open') })).toBeNull();
    expect(screen.getByRole('button', { name: t('boot.retry') })).toBeTruthy();
  });
});
