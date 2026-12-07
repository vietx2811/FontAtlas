import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FamilyCardDto } from '../../../bindings';
import { FamilyCard, STYLE_FADE_MS, variationOf } from '../FamilyCard';
import { PRELOAD_AFTER_MS, preloadOrder } from '../useStylePreload';

const style = (weight: number) => ({ name: `W${weight}`, weight, italic: false, face: { hashHex: String(weight), faceIndex: 0 }, availability: 'inactive' });
const card = { key: { source: 'library', family: 'Demo' }, family: 'Demo', styles: [style(300), style(400), style(700)], styleCount: 3, previewStyle: 1, availability: 'inactive', isFavorite: false, tagIds: [], axes: [], license: '', viMissing: null } as unknown as FamilyCardDto;

describe('nạp trước và chuyển style trên thẻ family', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('họ biến thể: vị trí trục theo style, kẹp trong dải; họ tĩnh không đặt', () => {
    const axes = [{ tag: 'wght', min: 200, max: 800 }, { tag: 'slnt', min: -10, max: 0 }];
    expect(variationOf(axes, { weight: 900, italic: true })).toBe('"wght" 800, "slnt" -10');
    expect(variationOf(axes, { weight: 400, italic: false })).toBe('"wght" 400, "slnt" 0');
    expect(variationOf([], { weight: 400, italic: false })).toBeUndefined();
  });

  it('chỉ nạp trước hai style kề', () => {
    expect(preloadOrder([1, 2, 3, 4, 5], 2)).toEqual([1, 3]);
    expect(preloadOrder([1, 2, 3], 0)).toEqual([1]);
    expect(preloadOrder([1, 2, 3], 2)).toEqual([1]);
  });

  it('lướt thì cửa sổ nạp trước dời theo, và cả lưới chỉ một thẻ được nạp trước', async () => {
    const five = { ...card, styles: [100, 300, 400, 700, 900].map(style), styleCount: 5, previewStyle: 2 } as FamilyCardDto;
    const live = new Map<string, number>();
    const preview = vi.fn(async (c: FamilyCardDto, i: number, o?: { idle?: boolean }) => {
      const k = `${c.family}${i}`;
      if (o?.idle) live.set(k, (live.get(k) ?? 0) + 1);
      return { family: `f${k}`, weight: null, italic: false, release: () => { if (o?.idle) live.set(k, live.get(k)! - 1); } };
    });
    const other = { ...five, key: { source: 'library', family: 'Hai' }, family: 'Hai' } as FamilyCardDto;
    render(<><FamilyCard card={five} preview={preview} /><FamilyCard card={other} preview={preview} /></>);
    await act(async () => {});
    const [a, b] = screen.getAllByTestId('family-card');
    const heldKeys = () => [...live].filter(([, n]) => n > 0).map(([k]) => k).sort();
    fireEvent.pointerEnter(a);
    await act(async () => { vi.advanceTimersByTime(PRELOAD_AFTER_MS); });
    expect(heldKeys()).toEqual(['Demo1', 'Demo3']);
    for (let n = 0; n < 2; n++) { fireEvent.keyDown(a, { key: 'ArrowRight' }); await act(async () => { vi.advanceTimersByTime(STYLE_FADE_MS); }); }
    expect(heldKeys()).toEqual(['Demo3', 'Demo4']); // đang ở style 4: style 1 đã trả, chỉ giữ style kề và style đang hiện
    fireEvent.pointerEnter(b);
    await act(async () => { vi.advanceTimersByTime(PRELOAD_AFTER_MS); });
    expect(heldKeys()).toEqual(['Hai1', 'Hai3']);
  });

  it('rê vào thẻ nạp trước, đổi style hiện ngay kèm lớp mờ, rời thẻ trả font', async () => {
    const release = vi.fn();
    const preview = vi.fn(async (_c: FamilyCardDto, i: number) => ({ family: `f${i}`, weight: null, italic: false, release }));
    render(<FamilyCard card={card} preview={preview} />);
    await act(async () => {});
    const el = screen.getByTestId('family-card');
    fireEvent.pointerEnter(el);
    await act(async () => { vi.advanceTimersByTime(PRELOAD_AFTER_MS); });
    expect(preview.mock.calls.map(c => c[1])).toEqual([1, 0, 2]); // style đang hiện + hai style kề
    fireEvent.keyDown(el, { key: 'ArrowRight' });
    await act(async () => {}); // đã nạp trước: không chờ SCRUB_LOAD_MS
    expect(screen.getByTestId('family-preview').dataset.loaded).toBe('f2');
    expect(screen.getByTestId('family-ghost')).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(STYLE_FADE_MS); });
    expect(screen.queryByTestId('family-ghost')).toBeNull();
    release.mockClear();
    fireEvent.pointerLeave(el);
    expect(release.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});
