import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { setLocale } from '../../../i18n';
import { openSmartSetEditor, useSmartEditor } from '../../../store/smartEditor';
import { useUiStore } from '../../../store/ui';
import { SmartSetEditorHost } from '../SmartSetEditor';

const wait = (ms = 400) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const mount = () => { const api = createMockApi(); render(<SmartSetEditorHost api={api} />); return api; };
afterEach(() => { useSmartEditor.getState().close(); vi.restoreAllMocks(); setLocale('vi'); });

describe('hộp soạn Smart Set', () => {
  it('chưa có điều kiện: Lưu bị khoá và có gợi ý; tên mặc định đã điền', async () => {
    mount(); act(() => openSmartSetEditor());
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect((screen.getByLabelText('Tên Smart Set') as HTMLInputElement).value).toBe('Smart Set mới');
    expect((screen.getByRole('button', { name: 'Lưu Smart Set' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Thêm điều kiện để xem số font khớp.')).toBeTruthy();
  });

  it('thêm điều kiện Yêu thích=Có → xem trước số font → lưu gọi createSmartSet với luật đúng', async () => {
    const api = mount();
    const create = vi.spyOn(api, 'createSmartSet');
    const onSaved = vi.fn();
    act(() => openSmartSetEditor({ onSaved }));
    fireEvent.click(screen.getByRole('button', { name: /\+ Điều kiện/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Chọn trường' }));
    fireEvent.click(document.querySelector<HTMLElement>('[data-field="italic"]')!);
    await wait();
    expect(document.querySelector('.fa-sm-big')?.textContent).toMatch(/\d/);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu Smart Set' }));
    await wait(50);
    expect(create).toHaveBeenCalledWith('Smart Set mới', null, { match: 'all', rules: [{ field: 'italic', op: 'is', value: true }] });
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ smart: true }));
    expect(useSmartEditor.getState().req).toBeNull();
  });

  it('tạo mới không có onSaved (vd. từ thanh bên): mở luôn Smart Set vừa tạo; sửa thì giữ nguyên trang đang xem', async () => {
    const api = mount();
    useUiStore.getState().setView('all');
    act(() => openSmartSetEditor());
    fireEvent.click(screen.getByRole('button', { name: /\+ Điều kiện/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Chọn trường' }));
    fireEvent.click(document.querySelector<HTMLElement>('[data-field="italic"]')!);
    await wait();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu Smart Set' }));
    await wait(50);
    const made = (await api.listCollections()).find(c => c.smart)!;
    expect(useUiStore.getState().view).toBe(`col:${made.id}`);
    useUiStore.getState().setView('all');
    act(() => openSmartSetEditor({ id: made.id, name: made.name }));
    await wait();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu Smart Set' }));
    await wait(50);
    expect(useUiStore.getState().view).toBe('all');
  });

  it('Personality: chỉ mức Cao, kèm nhãn Beta trong menu trường', async () => {
    mount(); act(() => openSmartSetEditor());
    fireEvent.click(screen.getByRole('button', { name: /\+ Điều kiện/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Chọn trường' }));
    expect(document.querySelector('.fa-sm-fieldmenu [data-testid="beta-badge"]')).toBeTruthy();
    fireEvent.click(document.querySelector<HTMLElement>('[data-field="competence"]')!);
    expect(document.querySelector('[data-field="competence"].fa-sm-row .fa-sm-chip')?.textContent).toContain('Cao');
  });

  it('sửa Smart Set có sẵn: nạp luật từ BE rồi gọi updateSmartSet', async () => {
    const api = mount();
    const c = await api.createSmartSet('X', null, { match: 'all', rules: [{ field: 'italic', op: 'is', value: true }] });
    const upd = vi.spyOn(api, 'updateSmartSet');
    act(() => openSmartSetEditor({ id: c.id, name: 'X' }));
    await wait(100);
    expect(document.querySelector('[data-field="italic"].fa-sm-row')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Không' }));
    await wait();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu Smart Set' }));
    await wait(50);
    expect(upd).toHaveBeenCalledWith(c.id, { match: 'all', rules: [{ field: 'italic', op: 'is', value: false }] });
  });

  it('English locale', () => {
    setLocale('en'); mount(); act(() => openSmartSetEditor());
    expect(screen.getByText('New Smart Set')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save Smart Set' })).toBeTruthy();
  });
});
