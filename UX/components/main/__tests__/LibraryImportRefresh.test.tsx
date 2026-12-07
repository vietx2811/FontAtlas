import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { setLocale, tn } from '../../../i18n';
import { useUiStore } from '../../../store/ui';
import { FaceActionsProvider } from '../../faces/FaceActions';
import { Library } from '../Library';

const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
afterEach(() => setLocale('vi'));

describe('sau khi chép vào Library', () => {
  // taskHub chỉ bumpLibrary(false) khi chép xong (không có sự kiện quét) → lưới đang mở (All) phải tự đọc lại.
  it('lưới nạp lại truy vấn khi contentRev tăng', async () => {
    const api = createMockApi();
    const query = vi.spyOn(api, 'queryFaces');
    render(<FaceActionsProvider api={api}><Library api={api} width={1300} height={800} /></FaceActionsProvider>);
    await settle();
    const before = query.mock.calls.length;
    act(() => useUiStore.getState().bumpLibrary(false)); // yêu thích/tag: không tải lại cả lưới
    await settle();
    expect(query.mock.calls.length).toBe(before);
    act(() => useUiStore.getState().bumpContent());
    await settle();
    expect(query.mock.calls.length).toBeGreaterThan(before);
  });
  it('view lọc theo tag: bỏ tag (bumpLibrary) phải nạp lại lưới', async () => {
    const api = createMockApi();
    const query = vi.spyOn(api, 'queryFaces');
    useUiStore.getState().setTag('1');
    render(<FaceActionsProvider api={api}><Library api={api} width={1300} height={800} /></FaceActionsProvider>);
    await settle();
    const before = query.mock.calls.length;
    act(() => useUiStore.getState().bumpLibrary(false));
    await settle();
    expect(query.mock.calls.length).toBeGreaterThan(before);
    act(() => useUiStore.getState().setTag(null));
  });
  it('toast đếm font chia số ít/nhiều ở tiếng Anh', () => {
    setLocale('en');
    expect(tn('lib.drop.files', { n: 1 })).toBe('Copying 1 font into the Library');
    expect(tn('lib.drop.files', { n: 2 })).toBe('Copying 2 fonts into the Library');
    expect(tn('lib.drop.alreadyIn', { n: 1 })).toBe('1 font is already in the Library');
    expect(tn('lib.copy.queued', { n: 1 })).toBe('Queued 1 font to copy into the Library (see the Tasks tray)');
    setLocale('vi');
    expect(tn('lib.drop.files', { n: 1 })).toBe('Đang chép 1 font vào Library');
  });
});
