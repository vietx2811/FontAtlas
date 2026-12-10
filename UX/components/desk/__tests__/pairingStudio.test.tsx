import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useUiStore } from '../../../store/ui';
import { Sidebar } from '../../sidebar/Sidebar';
import { PairingStudioEmpty } from '../PairingStudioEmpty';

const settle = async () => { for (let i = 0; i < 10; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const initial = useUiStore.getState();
const entry = () => screen.getByRole('button', { name: /^Pairing Studio/ });

describe('Pairing Studio', () => {
  beforeEach(() => useUiStore.setState(initial, true));

  it('mục thanh bên luôn có; chưa có Pairing thì mở màn trống; tạo xong vào Studio', async () => {
    const api = createMockApi();
    for (const c of await api.listCases()) await api.deleteCase(c.id);
    function Host() { const studio = useUiStore(s => s.studio); return <><Sidebar api={api} />{studio && <PairingStudioEmpty api={api} />}</>; }
    render(<Host />); await settle();
    expect(entry().getAttribute('aria-label')).toBe('Pairing Studio 0');
    fireEvent.click(entry()); await settle();
    expect(screen.getByTestId('studio-empty')).toBeTruthy();
    fireEvent.click(screen.getByTestId('studio-create')); await settle();
    expect(useUiStore.getState().desk).not.toBeNull();
    expect(useUiStore.getState().studio).toBe(false);
    expect(entry().getAttribute('aria-label')).toBe('Pairing Studio 1');
  });
  it('có Pairing thì mở cái gần nhất; đổi mục khác thì đóng', async () => {
    const api = createMockApi();
    for (const c of await api.listCases()) await api.deleteCase(c.id);
    await api.createCase('Cũ');
    await new Promise(r => setTimeout(r, 5));
    const recent = await api.createCase('Mới');
    render(<Sidebar api={api} />); await settle();
    fireEvent.click(entry()); await settle();
    const first = (await api.listCases())[0];
    expect([recent.id, first.id]).toContain(useUiStore.getState().desk?.caseId);
    act(() => useUiStore.getState().setView('all'));
    expect(useUiStore.getState().desk).toBeNull();
  });
  it('Esc thoát Studio (như màn Pairing); Esc của bộ gõ hoặc khi đang gõ ô nhập thì không', async () => {
    const api = createMockApi();
    for (const c of await api.listCases()) await api.deleteCase(c.id);
    act(() => useUiStore.getState().openStudio());
    render(<PairingStudioEmpty api={api} />); await settle();
    const input = document.createElement('input'); document.body.appendChild(input); input.focus();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(useUiStore.getState().studio).toBe(true);
    input.remove();
    fireEvent.keyDown(document.body, { key: 'Escape', isComposing: true });
    expect(useUiStore.getState().studio).toBe(true);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(useUiStore.getState().studio).toBe(false);
  });
});
