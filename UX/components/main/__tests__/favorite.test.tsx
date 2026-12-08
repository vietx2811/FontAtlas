import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import type { Api } from '../../../api';
import { useNoticeStore } from '../../../store/notices';
import { useFavoriteStore, useStarDelta } from '../../../store/selection';
import { useUiStore } from '../../../store/ui';
import { FaceActionsProvider } from '../../faces/FaceActions';
import { Sidebar } from '../../sidebar/Sidebar';
import { Library } from '../Library';
import { TopBar } from '../TopBar';

const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const initial = useUiStore.getState();
const faceStar = () => screen.getAllByRole('gridcell')[0].querySelector<HTMLButtonElement>('.fa-star')!;
const famStar = (i = 0) => screen.getAllByTestId('family-favorite')[i];

async function mount(api: Api, group = false) {
  render(<FaceActionsProvider api={api}><Library api={api} width={1300} height={800} /></FaceActionsProvider>);
  await settle();
  if (group) { act(() => useUiStore.getState().setGroupByFamily(true)); await settle(); }
}

beforeEach(() => { useUiStore.setState(initial, true); useFavoriteStore.setState({ overrides: new Map() }); useStarDelta.getState().reset(); });
afterEach(cleanup);

describe('nút Yêu thích', () => {
  it('nút sao nằm TRÊN vùng chữ mẫu (vùng đó có position/mask nên che mất nút nếu không có z-index)', () => {
    const css = readFileSync(resolve(__dirname, '../../../features/library-grid/familyCard.css'), 'utf8');
    expect(css).toMatch(/\.fa-fam \.fa-star \{[^}]*z-index: [1-9]/);
  });

  it('thẻ face: sao đổi ngay khi bấm; lưu hỏng thì trả lại và báo lỗi', async () => {
    const api = createMockApi();
    let fail!: (e: Error) => void;
    vi.spyOn(api, 'setFavorite').mockImplementationOnce(() => new Promise<void>((_, rej) => { fail = rej; }));
    await mount(api);
    expect(faceStar().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(faceStar());
    expect(faceStar().getAttribute('aria-pressed')).toBe('true');
    await act(async () => { fail(new Error('đĩa đầy')); });
    await settle();
    expect(faceStar().getAttribute('aria-pressed')).toBe('false');
    expect(useNoticeStore.getState().notices.some(n => n.kind === 'error' && n.text.includes('đĩa đầy'))).toBe(true);
  });

  it('thẻ family: sao đổi ngay, và vẫn nhận bấm khi một việc bật font còn đang chạy', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'activateFamily').mockImplementation(() => new Promise(() => {}));
    const fav = vi.spyOn(api, 'setFamilyFavorite').mockImplementation(() => new Promise(() => {}));
    await mount(api, true);
    fireEvent.click(screen.getAllByTestId('family-active')[0]);
    fireEvent.click(famStar(1));
    expect(fav).toHaveBeenCalledTimes(1);
    expect(famStar(1).getAttribute('aria-pressed')).toBe('true');
  });

  it('đổi yêu thích theo family xoá dấu tạm theo face, để thẻ face không hiện sao cũ', async () => {
    const api = createMockApi();
    await mount(api, true);
    useFavoriteStore.setState({ overrides: new Map([[1, true]]) });
    fireEvent.click(famStar(0));
    await settle();
    expect(useFavoriteStore.getState().overrides.size).toBe(0);
  });

  it('trong mục Yêu thích, bỏ sao thì số trên tiêu đề giảm theo', async () => {
    const api = createMockApi();
    const rows = (await api.queryFaces({ limit: 2 })).items;
    for (const r of rows) await api.setFavorite({ hashHex: r.hashHex, faceIndex: r.faceIndex }, true);
    useUiStore.getState().setView('star');
    render(<FaceActionsProvider api={api}><TopBar api={api} /><Library api={api} width={1300} height={800} /></FaceActionsProvider>);
    await settle();
    expect(screen.getByTestId('view-count').textContent).toBe('2');
    fireEvent.click(faceStar());
    await settle();
    expect(screen.getByTestId('view-count').textContent).toBe('1');
  });

  it('số Yêu thích ở thanh bên đổi ngay khi bấm sao; lưu hỏng thì trả lại', async () => {
    const api = createMockApi();
    let fail!: (e: Error) => void;
    vi.spyOn(api, 'setFavorite').mockImplementationOnce(() => new Promise<void>((_, rej) => { fail = rej; }));
    render(<FaceActionsProvider api={api}><Sidebar api={api} /><Library api={api} width={1300} height={800} /></FaceActionsProvider>);
    await settle();
    const nav = () => document.querySelector('[data-nav-id="star"]')!.textContent!.replace(/\D/g, '');
    expect(nav()).toBe('0');
    fireEvent.click(faceStar());
    expect(nav()).toBe('1');
    await act(async () => { fail(new Error('x')); });
    await settle();
    expect(nav()).toBe('0');
  });
});
