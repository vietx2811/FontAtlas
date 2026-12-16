import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FexAdapter } from '../../../api/fex';
import { createMockApi } from '../../../api/mock';
import { createMockFex } from '../../../api/mockFex';
import { FontListsPage } from '../../fontlists/FontListsPage';
import { FexImportDialog } from '../FexImportDialog';

const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const click = async (id: string) => { fireEvent.click(screen.getByTestId(id)); await settle(); };
const open = (fex: FexAdapter, onChanged = vi.fn(), onClose = vi.fn()) => {
  render(<FexImportDialog fex={fex} onClose={onClose} onChanged={onChanged} />);
  return { onChanged, onClose };
};
const value = (id: string) => screen.getByTestId(`fex-stat-${id}`).querySelector('b')!.textContent;
const text = (id: string) => screen.getByTestId(`fex-stat-${id}`).textContent;

describe('Nhập từ FontExplorer X', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('chọn tệp → xem trước bằng số, chưa ghi gì', async () => {
    const fex = createMockFex();
    const imp = vi.spyOn(fex, 'import');
    open(fex);
    expect(screen.queryByTestId('fex-import')).toBeNull();
    await click('fex-pick');
    expect(['sets', 'tags', 'matched'].map(value)).toEqual(['4', '3', '25']); // 26 lượt, 25 font: một font ở 2 Set
    expect(text('matched')).toBe('25font có trong thư viện');
    // phần bị bỏ qua: một hàng phụ, câu có danh từ, không phải ô số to
    expect(['unmatched', 'smart', 'empty'].map(text)).toEqual(['1 font không tìm thấy', '2 Smart Set bỏ qua', '1 Set rỗng bỏ qua']);
    expect(screen.getByTestId('fex-skipped').querySelector('b')).toBeNull();
    expect(imp).not.toHaveBeenCalled();
  });

  it('tên chỉ hiện khi bấm vào số; ô cần để ý có dấu "!"', async () => {
    open(createMockFex());
    await click('fex-pick');
    expect(screen.queryByTestId('fex-detail')).toBeNull();
    expect(screen.getByTestId('fex-stat-unmatched').parentElement!.querySelector('.fa-note')).not.toBeNull();
    expect(screen.getByTestId('fex-stat-sets').parentElement!.querySelector('.fa-note')).toBeNull();
    await click('fex-stat-unmatched');
    expect(screen.getByTestId('fex-detail').querySelector('h3')!.textContent).toBe('font không tìm thấy · 1');
    expect(screen.getByTestId('fex-detail').querySelector('ul')!.textContent).toContain('FexGone-Regular');
    await click('fex-stat-unmatched');
    expect(screen.queryByTestId('fex-detail')).toBeNull();
  });

  it('nhập → báo kết quả → Hoàn tác; Set đã sửa được nêu tên', async () => {
    const fex = createMockFex({ edited: ['Khách A'] });
    const undo = vi.spyOn(fex, 'undo');
    const { onChanged } = open(fex);
    await click('fex-pick');
    await click('fex-import');
    expect(screen.getByTestId('fex-done').textContent).toBe('Đã tạo 4 Set · 3 tag');
    expect(screen.queryByTestId('fex-stat-matched')).toBeNull(); // khác màn xem trước
    expect(onChanged).toHaveBeenCalledTimes(1);
    await click('fex-undo');
    expect(undo).toHaveBeenCalledWith('mock-fex-1');
    expect(screen.getByTestId('fex-undone').textContent).toBe('Đã hoàn tác: xoá 4 Set');
    expect(text('edited')).toBe('1 Set đã sửa sau khi nhập');
    expect(onChanged).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('fex-undo')).toBeNull();
  });

  it('huỷ chọn tệp thì ở lại; tệp hỏng báo lỗi và chọn lại được', async () => {
    const fex = createMockFex();
    const pick = vi.spyOn(fex, 'pickFile').mockResolvedValueOnce(null);
    vi.spyOn(fex, 'preview').mockRejectedValueOnce(new Error('not a FEX database'));
    open(fex);
    await click('fex-pick');
    expect(screen.queryByRole('alert')).toBeNull();
    await click('fex-pick');
    expect(screen.getByRole('alert').textContent).toContain('not a FEX database');
    await click('fex-pick');
    expect(value('sets')).toBe('4');
    expect(pick).toHaveBeenCalledTimes(3);
  });

  it('không có gì để nhập thì nút Nhập tắt', async () => {
    open(createMockFex({ empty: true }));
    await click('fex-pick');
    expect((screen.getByTestId('fex-import') as HTMLButtonElement).disabled).toBe(true);
  });

  it('nhập lại cùng tệp: báo đã nhập rồi, nêu tên Set, nút Nhập tắt', async () => {
    open(createMockFex({ already: true }));
    await click('fex-pick');
    expect(screen.getByTestId('fex-preview').textContent).toContain('đã nhập rồi');
    expect((screen.getByTestId('fex-import') as HTMLButtonElement).disabled).toBe(true);
    await click('fex-stat-already');
    expect(screen.getByTestId('fex-detail').textContent).toContain('Khách A');
  });

  it('tệp không phải FontExplorer (mã not_fex_db) có câu riêng', async () => {
    const fex = createMockFex();
    vi.spyOn(fex, 'preview').mockRejectedValueOnce({ code: 'not_fex_db', message: 'raw' });
    open(fex);
    await click('fex-pick');
    expect(screen.getByRole('alert').textContent).toContain('không phải cơ sở dữ liệu FontExplorer X');
  });

  it('đang nhập thì không đóng được bằng Esc', async () => {
    const fex = createMockFex();
    vi.spyOn(fex, 'import').mockReturnValue(new Promise(() => {}));
    const { onClose } = open(fex);
    await click('fex-pick');
    await click('fex-import');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('demo: nhập xong trang có Set mới; "Xem Set" đóng hộp và đánh dấu chúng; hoàn tác gỡ đi', async () => {
    const api = createMockApi();
    const before = (await api.listCollections()).length;
    render(<FontListsPage api={api} fex={createMockFex({ api })} />); await settle();
    await click('fl-fex'); await click('fex-pick'); await click('fex-import');
    expect((await api.listCollections()).length).toBe(before + 4);
    await click('fex-view');
    expect(screen.queryByTestId('fex-view')).toBeNull();
    const fresh = screen.getAllByTestId('fl-row').filter(r => r.hasAttribute('data-new'));
    expect(fresh.map(r => r.querySelector('[data-testid=fl-open]')!.textContent).sort()).toEqual(['Dự án Tết – Đặc biệt', 'InDesign · Poster', 'Khách A', 'Rất lớn']);
    await click('fl-fex'); await click('fex-pick'); await click('fex-import'); await click('fex-undo');
    expect((await api.listCollections()).length).toBe(before + 4); // chỉ gỡ lần nhập thứ hai
  });

  it('trang Font Sets chỉ có nút nhập khi có backend', async () => {
    render(<FontListsPage api={createMockApi()} fex={null} />); await settle();
    expect(screen.queryByTestId('fl-fex')).toBeNull();
    cleanup();
    render(<FontListsPage api={createMockApi()} fex={createMockFex()} />); await settle();
    await click('fl-fex');
    expect(screen.getByTestId('fex-pick')).not.toBeNull();
  });
});
