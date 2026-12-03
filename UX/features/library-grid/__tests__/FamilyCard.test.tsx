import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { FamilyCardDto } from '../../../bindings';
import { CmdError } from '../../../api/types';
import { FamilyCard, cardTags } from '../FamilyCard';
import { defaultStyleIndex } from '../useHoverScrub';
import type { PreviewSource } from '../familyPreview';

const style = (name: string, weight: number, italic = false) => ({ name, weight, italic, postscriptName: null, face: null, availability: 'local' as const });
const card = (o: Partial<FamilyCardDto> = {}): FamilyCardDto => ({
  key: { source: 'library', family: 'Lora' }, family: 'Lora', availability: 'local', measured: true, category: null, class: 'serif', designers: [], license: 'OFL', licenseReview: false,
  axes: [], subsets: [], vi: 'full', viMissing: 0, styleCount: 3, styles: [style('Light', 300), style('Regular', 400), style('Bold', 700)], previewStyle: null, isFavorite: false, tagIds: [], updateAvailable: false, localCopy: false, dateAdded: null, ...o,
});
const preview: PreviewSource = async (_c, i) => ({ family: `f${i}`, weight: null, italic: false });
const names = new Map([[1, 'Báo cáo'], [2, 'Việt hoá'], [3, 'Tạp chí']]);

describe('FamilyCard', () => {
  it('style mặc định: Regular, không có thì gần 400 và thẳng', () => {
    expect(defaultStyleIndex([style('Light', 300), style('Regular', 400)], null)).toBe(1);
    expect(defaultStyleIndex([style('Italic', 400, true), style('Medium', 500)], null)).toBe(1);
    expect(defaultStyleIndex([style('A', 100), style('B', 900)], 1)).toBe(1);
  });
  it('tag: đang lọc trước, rồi của người dùng, rồi class', () => {
    expect(cardTags(card({ tagIds: [1, 2] }), names, new Set([2])).map(x => [x.label, x.hot])).toEqual([['Việt hoá', true], ['Báo cáo', false], ['Serif', false]]);
  });
  it('rê ngang đổi style, rời chuột về mặc định; ←/→ bằng bàn phím', async () => {
    render(<FamilyCard card={card()} preview={preview} />);
    const el = screen.getByTestId('family-card');
    el.getBoundingClientRect = () => ({ left: 0, width: 228 }) as DOMRect;
    await waitFor(() => expect(screen.getByTestId('family-preview').dataset.loaded).toBe('f1'));
    fireEvent(el, new MouseEvent('pointermove', { bubbles: true, clientX: 220 }));
    expect(screen.getByTestId('family-style').textContent).toBe('Bold');
    await waitFor(() => expect(screen.getByTestId('family-preview').dataset.loaded).toBe('f2'));
    fireEvent.pointerLeave(el);
    expect(screen.getByTestId('family-style').textContent).toBe('Regular');
    fireEvent.keyDown(el, { key: 'ArrowLeft' });
    expect(screen.getByTestId('family-style').textContent).toBe('Light');
  });
  it('giấy phép chỉ khi lọc; cần xem lại có "!"; "+N" mở lớp phủ, Esc đóng; nút không mở thẻ', () => {
    const open = vi.fn(); const fav = vi.fn();
    const { rerender } = render(<FamilyCard card={card({ tagIds: [1, 2, 3] })} preview={preview} tagNames={names} onOpen={open} onToggleFavorite={fav} />);
    expect(screen.queryByTestId('family-license')).toBeNull();
    expect(screen.queryByTestId('family-review')).toBeNull();
    fireEvent.click(screen.getByTestId('family-more'));
    expect(screen.getByTestId('family-tags-pop').children).toHaveLength(4);
    fireEvent.keyDown(screen.getByTestId('family-more'), { key: 'Escape' });
    expect(screen.queryByTestId('family-tags-pop')).toBeNull();
    fireEvent.click(screen.getByTestId('family-favorite'));
    expect(fav).toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    rerender(<FamilyCard card={card({ licenseReview: true, license: 'commercial' })} preview={preview} showLicense />);
    expect(screen.getByTestId('family-license').textContent).toBe('commercial');
    expect(screen.getByTestId('family-review').getAttribute('aria-label')).toContain('commercial');
  });
  it('Google chưa tải: huy hiệu G, nút tải; lỗi offline nói rõ', async () => {
    const off: PreviewSource = async () => { throw new CmdError('offline', 'x'); };
    render(<FamilyCard card={card({ key: { source: 'google', family: 'Lora' }, availability: 'notDownloaded' })} preview={off} onToggleActive={() => {}} />);
    expect(screen.getByTestId('family-source').textContent).toBe('G');
    expect(screen.getByTestId('family-active').getAttribute('aria-label')).toBe('Tải và bật');
    expect((await screen.findByTestId('family-error')).textContent).toMatch(/ngoại tuyến/);
  });
});
