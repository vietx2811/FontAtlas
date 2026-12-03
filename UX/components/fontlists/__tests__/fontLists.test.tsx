import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useUiStore } from '../../../store/ui';
import { FontListsPage } from '../FontListsPage';

const initial = useUiStore.getState();
const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

describe('Font Lists view', () => {
  beforeEach(() => useUiStore.setState(initial, true));
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('mỗi danh sách một hàng; danh sách rỗng không bật được; bấm tên mở danh sách', async () => {
    const api = createMockApi();
    const f = (await api.queryFaces({ limit: 2 })).items;
    const a = await api.createCollection('QA đầy', null); await api.addToCollection(a.id, f.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex })));
    await api.createCollection('QA rỗng', null);
    render(<FontListsPage api={api} />); await settle();
    const row = (name: string) => screen.getAllByTestId('fl-row').find(r => r.textContent!.includes(name))!;
    expect(row('QA rỗng').querySelector('[data-testid=fl-activate]')!.getAttribute('aria-disabled')).toBe('true');
    expect(row('QA đầy').querySelector('[data-testid=fl-activate]')!.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(row('QA đầy').querySelector('[data-testid=fl-open]')!);
    expect(useUiStore.getState().view).toBe(`col:${a.id}`);
  });
});
