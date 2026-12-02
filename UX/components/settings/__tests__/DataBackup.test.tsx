import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { formatDate, setLocale } from '../../../i18n';
import { useNoticeStore } from '../../../store/notices';
import { tipOf } from '../../../test/tip';
import { DataBackup } from '../DataBackup';
import { Settings } from '../Settings';

afterEach(() => { cleanup(); setLocale('vi'); });
const when = (ms: number) => formatDate(ms, { dateStyle: 'medium', timeStyle: 'short' });

describe('Cài đặt → Dữ liệu → Sao lưu dữ liệu', () => {
  it('danh sách bản sao lưu (mới nhất trước) có thời điểm, dung lượng, loại tự động/thủ công; tooltip nói chỉ dữ liệu app, không gồm font', async () => {
    const api = createMockApi();
    render(<DataBackup api={api} />);
    const rows = await screen.findAllByTestId('bk-row');
    expect(rows.map(r => r.dataset.id)).toEqual(['bk-3', 'bk-2', 'bk-1']);
    expect(within(rows[0]!).getByTestId('bk-when').textContent).toBe(when(1_764_662_400_000));
    expect(rows[1]!.dataset.kind).toBe('auto');
    expect(screen.getByTestId('bk-count').textContent).toBe('3 bản');
    expect(await tipOf(screen.getByTestId('bk-tip'))).toContain('KHÔNG gồm file font');
    expect(await tipOf(within(rows[1]!).getByRole('img'))).toContain('tự sao lưu');
  });

  it('Sao lưu ngay: thêm một bản mới lên đầu danh sách + toast', async () => {
    const api = createMockApi();
    useNoticeStore.setState({ notices: [] });
    render(<DataBackup api={api} />);
    await screen.findAllByTestId('bk-row');
    fireEvent.click(screen.getByTestId('bk-now'));
    await waitFor(() => expect(screen.getAllByTestId('bk-row')).toHaveLength(4));
    expect(screen.getAllByTestId('bk-row')[0]!.dataset.kind).toBe('manual');
    expect(useNoticeStore.getState().notices.some(n => n.text === 'Đã sao lưu dữ liệu')).toBe(true);
  });

  it('Sao lưu ngay lỗi: báo câu dễ hiểu, danh sách không đổi', async () => {
    const api = createMockApi({ backup: { failNow: true } });
    render(<DataBackup api={api} />);
    await screen.findAllByTestId('bk-row');
    fireEvent.click(screen.getByTestId('bk-now'));
    expect((await screen.findByTestId('bk-error')).textContent).toContain('kiểm tra chỗ trống');
    expect(screen.getAllByTestId('bk-row')).toHaveLength(3);
  });

  it('Khôi phục có xác nhận: hộp nói dữ liệu hiện tại bị thay, tự sao lưu trước, cần mở lại; Huỷ không gọi gì', async () => {
    const api = createMockApi();
    const restore = vi.spyOn(api, 'backupRestore');
    render(<DataBackup api={api} />);
    const rows = await screen.findAllByTestId('bk-row');
    fireEvent.click(within(rows[2]!).getByTestId('bk-restore'));
    expect(screen.getByTestId('bk-dlg-body').textContent).toContain('tự sao lưu trạng thái hiện tại trước');
    expect(screen.getByRole('dialog').textContent).toContain('mở lại Font Atlas');
    expect(screen.getByRole('dialog').textContent).toContain('Font không bị đổi hay xoá');
    fireEvent.click(screen.getByTestId('bk-dlg-cancel'));
    expect(screen.queryByTestId('bk-dlg-body')).toBeNull();
    expect(restore).not.toHaveBeenCalled();
    fireEvent.click(within(rows[2]!).getByTestId('bk-restore'));
    fireEvent.click(screen.getByTestId('bk-dlg-ok'));
    await waitFor(() => expect(restore).toHaveBeenCalledWith('bk-1'));
    await waitFor(() => expect(screen.queryByTestId('bk-dlg-body')).toBeNull());
    // BE tự sao lưu trạng thái trước khi khôi phục → có thêm một bản "tự động"
    await waitFor(() => expect(screen.getAllByTestId('bk-row')).toHaveLength(4));
    expect(screen.getAllByTestId('bk-row')[0]!.dataset.kind).toBe('auto');
  });

  it('Khôi phục lỗi (busy / not_found / io) hiện câu riêng', async () => {
    for (const [code, text] of [['busy', 'Đang có việc khác'], ['not_found', 'Không thấy bản sao lưu này'], ['io', 'kiểm tra chỗ trống']] as const) {
      const api = createMockApi({ backup: { failRestore: code } });
      render(<DataBackup api={api} />);
      fireEvent.click(within((await screen.findAllByTestId('bk-row'))[0]!).getByTestId('bk-restore'));
      fireEvent.click(screen.getByTestId('bk-dlg-ok'));
      expect((await screen.findByTestId('bk-error')).textContent).toContain(text);
      cleanup();
    }
  });

  it('chưa có bản nào: câu rỗng; backend chưa có lệnh: không hiện mục và báo onProbe(false)', async () => {
    render(<DataBackup api={createMockApi({ backup: { empty: true } })} />);
    expect((await screen.findByTestId('bk-empty')).textContent).toBe('Chưa có bản sao lưu nào.');
    cleanup();
    const probe = vi.fn();
    render(<DataBackup api={createMockApi({ backup: { unsupported: true } })} onProbe={probe} />);
    await waitFor(() => expect(probe).toHaveBeenCalledWith(false));
    expect(screen.queryByTestId('data-backup')).toBeNull();
  });

  it('nằm trong Settings → Dữ liệu và thay nút sao lưu cũ; English đủ chuỗi', async () => {
    setLocale('en');
    const api = createMockApi();
    render(<Settings api={api} onClose={() => {}} onRerunOnboarding={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Data' }));
    expect(await screen.findByTestId('data-backup')).toBeTruthy();
    expect(screen.getByTestId('data-backup').textContent).toContain('Data backup');
    expect(screen.queryByTestId('backup-path')).toBeNull();
    expect(await tipOf(screen.getByTestId('bk-tip'))).toContain('Font files are NOT included');
    expect(screen.getByTestId('bk-count').textContent).toBe('3 backups');
  });
});
