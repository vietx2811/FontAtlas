import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useUiStore } from '../../../store/ui';
import { Sidebar } from '../../sidebar/Sidebar';
import { PairingTitle } from '../PairingTitle';
import { applyAutoName, createPairing } from '../pairingName';

const settle = async () => { for (let i = 0; i < 10; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const initial = useUiStore.getState();

async function twoFaces(api: ReturnType<typeof createMockApi>) {
  const rows = (await api.queryFaces({ limit: 60 })).items;
  const a = rows[0];
  const b = rows.find(r => r.family !== a.family)!;
  return [a, b].map(r => ({ row: r, key: { hashHex: r.hashHex, faceIndex: r.faceIndex } }));
}

describe('tên Pairing', () => {
  beforeEach(() => useUiStore.setState(initial, true));

  it('Pairing mới đổi tên theo Display + Body; một font thì giữ tên mặc định', async () => {
    const api = createMockApi();
    const c = await createPairing(api);
    const combo = await api.createCombo(c.id);
    const [a, b] = await twoFaces(api);
    await api.setComboSlot(combo.id, 'body', b.key);
    expect(await applyAutoName(api, c.id)).toBeNull();
    await api.setComboSlot(combo.id, 'display', a.key);
    expect(await applyAutoName(api, c.id)).toBe(`${a.row.family} + ${b.row.family}`);
    expect(await applyAutoName(api, c.id)).toBeNull();
  });

  it('người dùng đã sửa tên, hoặc Pairing cũ chưa đánh dấu → không đổi', async () => {
    const api = createMockApi();
    const [a, b] = await twoFaces(api);
    const mine = await createPairing(api);
    await api.updateCase(mine.id, { name: 'Tết 2027' });
    const old = await api.createCase('Pairing 9');
    for (const c of [mine, old]) {
      const combo = await api.createCombo(c.id);
      await api.setComboSlot(combo.id, 'display', a.key);
      await api.setComboSlot(combo.id, 'body', b.key);
      expect(await applyAutoName(api, c.id)).toBeNull();
    }
    expect((await api.getCase(mine.id)).name).toBe('Tết 2027');
  });

  it('trùng tên với Pairing khác thì thêm số', async () => {
    const api = createMockApi();
    const [a, b] = await twoFaces(api);
    await api.createCase(`${a.row.family} + ${b.row.family}`);
    const c = await createPairing(api);
    const combo = await api.createCombo(c.id);
    await api.setComboSlot(combo.id, 'display', a.key);
    await api.setComboSlot(combo.id, 'body', b.key);
    expect(await applyAutoName(api, c.id)).toBe(`${a.row.family} + ${b.row.family} 2`);
  });

  it('bấm tên để sửa: Enter lưu, Esc bỏ', async () => {
    const api = createMockApi();
    const c = await createPairing(api);
    let shown = c.name;
    const view = render(<PairingTitle api={api} id={c.id} name={shown} onRenamed={n => { shown = n; }} />);
    fireEvent.click(screen.getByTestId('desk-title'));
    const input = () => screen.getByTestId('desk-title-input') as HTMLInputElement;
    fireEvent.change(input(), { target: { value: 'Bỏ đi' } });
    fireEvent.keyDown(input(), { key: 'Escape' }); await settle();
    expect((await api.getCase(c.id)).name).toBe(c.name);
    fireEvent.click(screen.getByTestId('desk-title'));
    fireEvent.change(input(), { target: { value: 'Menu quán' } });
    fireEvent.blur(input()); await settle();
    expect((await api.getCase(c.id)).name).toBe('Menu quán');
    expect(shown).toBe('Menu quán');
    view.unmount();
  });

  it('＋ ở thanh bên tạo Pairing và mở ngay trong Studio', async () => {
    const api = createMockApi();
    const before = (await api.listCases()).length;
    render(<Sidebar api={api} />); await settle();
    fireEvent.click(screen.getByTestId('side-new-pairing')); await settle();
    const cases = await api.listCases();
    expect(cases.length).toBe(before + 1);
    expect(cases.map(x => x.id)).toContain(useUiStore.getState().desk?.caseId);
  });
});
