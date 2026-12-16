import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FamilyCardDto } from '../../../bindings';
import { FamilyCard } from '../FamilyCard';
import type { PreviewSource } from '../familyPreview';
import { isFastScroll, type ScrollMark } from '../useFastScroll';

const card: FamilyCardDto = {
  key: { source: 'library', family: 'Lora' }, family: 'Lora', styleCount: 1, previewStyle: 0, availability: 'local', isFavorite: false, license: 'ofl', licenseReview: false,
  tagIds: [], axes: [], viMissing: null, scripts: [], scriptsSome: [], styles: [{ name: 'Regular', weight: 400, italic: false, coords: [], availability: 'local', fileSize: 1 }],
} as unknown as FamilyCardDto;

afterEach(cleanup);

describe('isFastScroll', () => {
  const run = (moves: Array<[number, number]>) => moves.reduce<{ m: ScrollMark | null; fast: boolean }>((a, [top, t]) => { const r = isFastScroll(a.m, top, t); return { m: r.mark, fast: r.fast }; }, { m: null, fast: false }).fast;
  it('lăn liên tục nhanh → nhanh', () => expect(run([[0, 0], [700, 60], [1400, 120]])).toBe(true));
  it('một cú nhảy đơn lẻ → không (dừng rồi là tải ngay)', () => expect(run([[0, 0], [90000, 500]])).toBe(false));
  it('cuộn chậm → không', () => expect(run([[0, 0], [20, 60], [40, 120]])).toBe(false));
});

describe('thẻ khi đang lướt', () => {
  let asked = 0;
  const preview: PreviewSource = async () => { asked++; return { family: 'fa-x', weight: null, italic: false }; };
  beforeEach(() => { asked = 0; });
  it('thẻ đang thấy xin mẫu với urgent để chen trước hàng dự phòng', async () => {
    const seen: (boolean | undefined)[] = [];
    const p: PreviewSource = async (_c, _i, o) => { seen.push(o?.urgent); return { family: 'fa-x', weight: null, italic: false }; };
    await act(async () => { render(<FamilyCard card={card} preview={p} inView />); });
    await act(async () => { render(<FamilyCard card={card} preview={p} />); });
    expect(seen).toEqual([true, undefined]);
  });
  it('không xin mẫu, hiện tên họ; hết lướt thì xin và vẽ mẫu', async () => {
    const { rerender } = render(<FamilyCard card={card} preview={preview} sample="Xin chào" defer />);
    expect(asked).toBe(0);
    expect(screen.getByTestId('family-preview').textContent).toBe('Lora');
    await act(async () => { rerender(<FamilyCard card={card} preview={preview} sample="Xin chào" />); });
    expect(asked).toBe(1);
    expect(screen.getByTestId('family-preview').textContent).toBe('Xin chào');
  });
});
