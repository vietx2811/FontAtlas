import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { setLocale } from '../../../i18n';
import { useSmartEditor } from '../../../store/smartEditor';
import { useUiStore } from '../../../store/ui';
import { SmartSetBar } from '../SmartSetBar';

const initial = useUiStore.getState();
const wait = (ms = 60) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
afterEach(() => { useUiStore.setState(initial, true); useSmartEditor.getState().close(); vi.restoreAllMocks(); setLocale('vi'); });

const setup = async (rules = { match: 'all', rules: [{ field: 'class', op: 'is', value: 'serif' }, { match: 'any', rules: [{ field: 'sincerity', op: 'is', value: 'high' }, { field: 'italic', op: 'is', value: true }] }] } as never) => {
  const api = createMockApi();
  const c = await api.createSmartSet('S', null, rules);
  useUiStore.getState().setView(`col:${c.id}`);
  render(<SmartSetBar api={api} />);
  await wait();
  return { api, c };
};

describe('trang Smart Set', () => {
  it('không hiện ở Font Set thường', async () => {
    const api = createMockApi();
    const c = await api.createCollection('Plain', null);
    useUiStore.getState().setView(`col:${c.id}`);
    render(<SmartSetBar api={api} />); await wait();
    expect(screen.queryByTestId('smart-bar')).toBeNull();
  });
  it('hiện chip luật nối "và", nhóm "một trong:", ghi chú danh sách động', async () => {
    await setup();
    const rules = screen.getByTestId('smart-rules');
    expect(rules.textContent).toContain('Phân loại');
    expect(rules.textContent).toContain('và');
    expect(rules.textContent).toContain('một trong:');
    expect(rules.textContent).toContain('Sincerity');
    expect(screen.getByText(/Danh sách tự cập nhật/)).toBeTruthy();
  });
  it('Bật N font gọi activateCollection; Sửa điều kiện mở hộp soạn đúng id', async () => {
    const { api, c } = await setup();
    const act1 = vi.spyOn(api, 'activationActivateCollection');
    fireEvent.click(screen.getByTestId('smart-activate'));
    await wait();
    expect(act1).toHaveBeenCalledWith(c.id);
    fireEvent.click(screen.getByTestId('smart-edit'));
    expect(useSmartEditor.getState().req).toMatchObject({ id: c.id, name: 'S' });
  });
  it('Bật thêm N khi BE báo newMatches', async () => {
    const api = createMockApi();
    const c = await api.createSmartSet('S', null, { match: 'all', rules: [{ field: 'italic', op: 'is', value: true }] });
    vi.spyOn(api, 'listCollections').mockResolvedValue([{ ...c, newMatches: 5 }]);
    useUiStore.getState().setView(`col:${c.id}`);
    render(<SmartSetBar api={api} />); await wait();
    expect(screen.getByTestId('smart-activate').textContent).toContain('Bật thêm 5');
  });
  it('0 font khớp: không có nút Bật, ghi chú vẫn là danh sách tự cập nhật (câu "chưa khớp" chỉ ở trạng thái trống)', async () => {
    await setup({ match: 'all', rules: [{ field: 'class', op: 'is', value: 'serif' }, { field: 'weight', op: 'gte', value: 999 }] } as never);
    expect(screen.queryByTestId('smart-activate')).toBeNull();
    expect(screen.getByText(/Danh sách tự cập nhật/)).toBeTruthy();
    expect(screen.queryByText(/chưa có font nào khớp/)).toBeNull();
    expect(screen.getByTestId('smart-edit')).toBeTruthy();
  });
  it('English', async () => {
    setLocale('en'); await setup();
    expect(screen.getByTestId('smart-edit').textContent).toContain('Edit conditions');
    expect(screen.getByTestId('smart-rules').textContent).toContain('one of:');
  });
});
