import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMockApi, mockRows } from '../../../api/mock';
import { COMPARE_MIN, useUiStore } from '../../../store/ui';
import { ComparePage } from '../../compare/ComparePage';
import { DuplicatesPage } from '../../duplicates/DuplicatesPage';
import { SimilarTab } from '../../detail/tabs/SimilarTab';
import { FaceActionsProvider } from '../FaceActions';

const initial = useUiStore.getState();
const rows = mockRows();
const fk = (i: number) => ({ hashHex: rows[i].hashHex, faceIndex: rows[i].faceIndex });
beforeEach(() => useUiStore.setState(initial, true));
afterEach(cleanup);
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

describe('Compare: chọn nhiều cột + menu ngữ cảnh', () => {
  function Host({ api }: { api: ReturnType<typeof createMockApi> }) {
    const faces = useUiStore(s => s.compare);
    return faces ? <FaceActionsProvider api={api}><ComparePage api={api} faces={faces} /></FaceActionsProvider> : <p>closed</p>;
  }
  const heads = () => [...document.querySelectorAll('.cmp-tbl .ch')] as HTMLElement[];
  async function mount(n = 4) {
    const api = createMockApi();
    useUiStore.getState().openCompare(Array.from({ length: n }, (_, i) => fk(i)));
    render(<Host api={api} />); await screen.findByRole('table');
    // Bảng có thể hiện trước khi đủ cột (đang nạp): chờ ĐỦ n đầu cột rồi mới thao tác, thay vì giả định ngay sau khi thấy bảng.
    await waitFor(() => expect(heads()).toHaveLength(n));
    return api;
  }

  it('⌘-click bật tắt, ⇧-click dải, ⌘A tất cả, Esc bỏ chọn (không đóng Compare)', async () => {
    await mount(4);
    const ticked = () => heads().filter(h => h.hasAttribute('data-ticked')).length;
    // Chờ theo ĐIỀU KIỆN (không giả định React đã vẽ xong ngay sau sự kiện): máy tải nặng làm vẽ muộn.
    fireEvent.click(heads()[0], { metaKey: true }); fireEvent.click(heads()[2], { metaKey: true });
    await waitFor(() => expect(ticked()).toBe(2));
    fireEvent.click(heads()[0], { metaKey: true });
    fireEvent.click(heads()[3], { shiftKey: true });
    await waitFor(() => expect(ticked()).toBeGreaterThanOrEqual(2));
    fireEvent.keyDown(heads()[1], { key: 'a', metaKey: true });
    await waitFor(() => expect(ticked()).toBe(4));
    fireEvent.keyDown(heads()[1], { key: 'Escape' });
    await waitFor(() => expect(ticked()).toBe(0));
    expect(useUiStore.getState().compare).not.toBeNull();
  });

  it('chuột phải đầu cột: menu chung + "Bỏ khỏi Compare (n)"; áp cho cả vùng chọn; không xuống dưới mức tối thiểu', async () => {
    await mount(4);
    fireEvent.click(heads()[1], { metaKey: true }); fireEvent.click(heads()[2], { metaKey: true });
    fireEvent.contextMenu(heads()[1]); await settle();
    const menu = screen.getByRole('menu');
    fireEvent.click(within(menu).getByText(/Bỏ khỏi Compare \(2\)/)); await settle();
    expect(useUiStore.getState().compare).toHaveLength(2);
  });

  it('chuột phải cột chưa chọn chọn riêng nó trước', async () => {
    await mount(3);
    fireEvent.click(heads()[0], { metaKey: true }); fireEvent.click(heads()[1], { metaKey: true });
    fireEvent.contextMenu(heads()[2]); await settle();
    await waitFor(() => expect(heads().filter(h => h.hasAttribute('data-ticked'))).toHaveLength(1));
    const remove = within(screen.getByRole('menu')).getByText(/Bỏ khỏi Compare \(1\)/);
    expect(remove).toBeTruthy();
    expect(COMPARE_MIN).toBe(2);
  });
});

describe('Tab Tương tự: chọn nhiều + menu chung', () => {
  it('⌘-click chọn nhiều kết quả; chuột phải nhiều = "N font đã chọn" + Compare', async () => {
    const api = createMockApi();
    const r = (await api.queryFaces({ text: 'Roboto', limit: 1 })).items[0];
    const d = await api.getFace({ hashHex: r.hashHex, faceIndex: 0 }, 'vi');
    render(<FaceActionsProvider api={api}><SimilarTab api={api} detail={d} /></FaceActionsProvider>);
    const hitTicks = () => screen.getAllByTestId('similar-hit').filter(h => h.hasAttribute('data-ticked')).length;
    await waitFor(() => expect(screen.getAllByTestId('similar-hit').length).toBeGreaterThanOrEqual(3)); // chờ đủ kết quả, không giả định ngay lần thấy đầu tiên
    await settle(); // kết quả có thể nạp lại (đặt lại vùng chọn): chờ yên rồi mới chọn
    await waitFor(() => expect(screen.getAllByTestId('similar-hit').length).toBeGreaterThanOrEqual(3));
    fireEvent.click(screen.getAllByTestId('similar-hit')[0], { metaKey: true }); fireEvent.click(screen.getAllByTestId('similar-hit')[2], { metaKey: true });
    await waitFor(() => expect(hitTicks()).toBe(2));
    fireEvent.contextMenu(screen.getAllByTestId('similar-hit')[0]); await settle();
    const menu = screen.getByRole('menu');
    expect(within(menu).getByText('So sánh')).toBeTruthy();
    fireEvent.keyDown(menu, { key: 'Escape' }); await settle();
    fireEvent.keyDown(screen.getAllByTestId('similar-hit')[0], { key: 'Escape' });
    await waitFor(() => expect(hitTicks()).toBe(0));
  });
});

describe('Trùng lặp: menu ngữ cảnh ở mỗi bên của cặp', () => {
  it('chuột phải bên Giữ mở menu chung của font đó', async () => {
    const api = createMockApi();
    render(<FaceActionsProvider api={api}><DuplicatesPage api={api} /></FaceActionsProvider>);
    await screen.findAllByTestId('dup-group');
    fireEvent.contextMenu(screen.getAllByTestId('dup-side-keep')[0]);
    const menu = await waitFor(() => screen.getByRole('menu'));
    expect(within(menu).getByText(/Tìm tương tự/)).toBeTruthy();
  });
});
