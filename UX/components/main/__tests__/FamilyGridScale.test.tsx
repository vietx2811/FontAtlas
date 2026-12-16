// 100.000 họ: lưới chỉ giữ các trang quanh chỗ đang xem; dữ liệu đổi thì chỉ đọc lại các trang đó.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMockApi } from '../../../api/mock';
import type { Api } from '../../../api';
import type { FamilyCardDto, FamilyQueryDto } from '../../../bindings';
import { useUiStore } from '../../../store/ui';
import { useFamilySelection } from '../../../store/familySelection';
import { FaceActionsProvider } from '../../faces/FaceActions';
import { FamilyGrid } from '../FamilyGrid';

const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const initial = useUiStore.getState();
const TOTAL = 100_000;

async function mount() {
  const base = createMockApi();
  const sample = (await base.queryFamilies({ sources: ['library'] })).items[0]!;
  const calls: FamilyQueryDto[] = [];
  const api: Api = {
    ...base,
    queryFamilies: async q => {
      calls.push(q as FamilyQueryDto);
      const offset = q.offset ?? 0;
      const items: FamilyCardDto[] = Array.from({ length: Math.min(q.limit ?? 100, TOTAL - offset) }, (_, i) => ({ ...sample, family: `F${offset + i}`, key: { ...sample.key, family: `F${offset + i}` } }));
      return { total: TOTAL, offset, items, excludedUnmeasured: 0 };
    },
  };
  render(<FaceActionsProvider api={api}><FamilyGrid api={api} loader={null} query={{}} sample="" width={1300} height={800} /></FaceActionsProvider>);
  await settle();
  return calls;
}
const scrollTo = async (top: number) => { const box = screen.getByTestId('family-grid'); box.scrollTop = top; fireEvent.scroll(box); await settle(); };
const offsets = (calls: FamilyQueryDto[]) => calls.map(c => c.offset ?? 0);

describe('FamilyGrid ở 100k họ', () => {
  beforeEach(() => { useUiStore.setState(initial, true); useFamilySelection.getState().clear(); });

  it('chỉ vẽ vài hàng quanh chỗ đang xem', async () => {
    await mount();
    expect(screen.getAllByTestId('family-slot').length).toBeLessThan(60);
  });

  it('dữ liệu đổi sau khi cuộn xa: chỉ đọc lại các trang quanh chỗ đang xem', async () => {
    const calls = await mount();
    for (let i = 1; i <= 30; i++) await scrollTo(i * 8_000);
    expect(new Set(offsets(calls)).size).toBeGreaterThan(8);
    calls.length = 0;
    act(() => useUiStore.getState().bumpContent()); await settle();
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.length).toBeLessThanOrEqual(4);
  });

  it('trang ở xa bị bỏ khỏi state, cuộn về thì đọc lại', async () => {
    const calls = await mount();
    for (let i = 1; i <= 30; i++) await scrollTo(i * 8_000);
    calls.length = 0;
    await scrollTo(0);
    expect(offsets(calls)).toContain(0);
    expect(screen.getAllByTestId('family-slot').length).toBeGreaterThan(0);
  });
});
