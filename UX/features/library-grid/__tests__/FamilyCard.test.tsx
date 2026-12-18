import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { FamilyCardDto } from '../../../bindings';
import { CmdError } from '../../../api/types';
import { FamilyCard, SCRUB_LOAD_MS } from '../FamilyCard';
import { useCardFields } from '../../../store/cardFields';
import { bucketFor, cardHeight } from '../types';
import { tipOf } from '../../../test/tip';
import { defaultStyleIndex } from '../useHoverScrub';
import { PREVIEW_FILES_MAX, createPreviewSource, type PreviewSource } from '../familyPreview';

const style = (name: string, weight: number, italic = false) => ({ name, weight, italic, postscriptName: null, face: null, availability: 'local' as const, coords: [], instances: [], fileSize: null });
const card = (o: Partial<FamilyCardDto> = {}): FamilyCardDto => ({
  key: { source: 'library', family: 'Lora' }, family: 'Lora', availability: 'local', measured: true, category: null, class: 'serif', designers: [], license: 'OFL', licenseReview: false,
  axes: [], subsets: [], vi: 'full', viMissing: 0, styleCount: 3, styles: [style('Light', 300), style('Regular', 400), style('Bold', 700)], previewStyle: null, isFavorite: false, tagIds: [], updateAvailable: false, localCopy: false, dateAdded: null, ...o,
});
const preview: PreviewSource = async (_c, i) => ({ family: `f${i}`, weight: null, italic: false });

describe('FamilyCard', () => {
  it('style mặc định: Regular, không có thì gần 400 và thẳng', () => {
    expect(defaultStyleIndex([style('Light', 300), style('Regular', 400)], null)).toBe(1);
    expect(defaultStyleIndex([style('Italic', 400, true), style('Medium', 500)], null)).toBe(1);
    expect(defaultStyleIndex([style('A', 100), style('B', 900)], 1)).toBe(1);
  });
  it('rê ngang đổi style, rời chuột về mặc định; ⌥←/⌥→ bằng bàn phím', async () => {
    render(<FamilyCard card={card()} preview={preview} />);
    const el = screen.getByTestId('family-card');
    el.getBoundingClientRect = () => ({ left: 0, width: 228 }) as DOMRect;
    await waitFor(() => expect(screen.getByTestId('family-preview').dataset.loaded).toBe('f1'));
    fireEvent(el, new MouseEvent('pointermove', { bubbles: true, clientX: 220 }));
    expect(screen.getByTestId('family-style').textContent).toBe('Bold');
    await waitFor(() => expect(screen.getByTestId('family-preview').dataset.loaded).toBe('f2'));
    fireEvent.pointerLeave(el);
    expect(screen.getByTestId('family-style').textContent).toBe('Regular');
    fireEvent.keyDown(el, { key: 'ArrowLeft', altKey: true });
    expect(screen.getByTestId('family-style').textContent).toBe('Light');
  });
  it('giấy phép chỉ khi bật; cần xem lại có "!"; nút không mở thẻ', () => {
    const open = vi.fn(); const fav = vi.fn();
    const { rerender } = render(<FamilyCard card={card()} preview={preview} onOpen={open} onToggleFavorite={fav} />);
    expect(screen.queryByTestId('family-license')).toBeNull();
    expect(screen.queryByTestId('family-review')).toBeNull();
    fireEvent.click(screen.getByTestId('family-favorite'));
    expect(fav).toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    rerender(<FamilyCard card={card({ licenseReview: true, license: 'commercial' })} preview={preview} />);
    expect(screen.queryByTestId('family-license')).toBeNull(); // giấy phép chỉ còn ở panel chi tiết
    expect(screen.queryByTestId('family-review')).toBeNull();
  });
  it('cùng bề mặt với thẻ kiểu đơn: lớp .fa-fam, cỡ theo lưới, đủ đầu (tên + info)/thân', () => {
    render(<FamilyCard card={card()} preview={preview} boxHeight={160} />);
    const el = screen.getByTestId('family-card');
    expect(el.classList.contains('fa-fam')).toBe(true);
    expect(el.style.height).toBe('160px');
    expect(el.querySelector('.fa-fam-head')).not.toBeNull();
    expect(el.querySelector('.fa-fam-preview')).not.toBeNull();
    expect(el.querySelector('.fa-fam-head > .fa-fam-name')).not.toBeNull();
    expect(el.querySelector('.fa-fam-head > .fa-fam-info')).not.toBeNull();
    expect(el.querySelector('.fa-fam-foot')).not.toBeNull(); // hàng tag riêng ở góc dưới trái
    expect(el.querySelector('.fa-fam-head .fa-fam-tags')).toBeNull(); // tag không còn nằm ở dòng info
  });
  it('dòng info: số kiểu · style; tag ở hàng riêng dưới chữ mẫu (một hàng, +n khi dư); dòng tên chỉ có chấm + tên', async () => {
    const names = new Map([[1, 'Brand'], [2, 'Một tag có tên rất dài không xuống dòng'], [3, 'Menu']]);
    render(<FamilyCard card={card({ tagIds: [1, 2, 3] })} preview={preview} tagNames={names} filteredTags={new Set([3])} onToggleActive={() => {}} />);
    const tags = screen.getAllByTestId('card-tag').map(e => e.textContent);
    expect(tags).toHaveLength(3); // chip phân loại ở ô riêng, rồi tới 2 tag người dùng (tag đang lọc đứng đầu)
    expect(tags[1]).toBe('Menu');
    expect(screen.getAllByTestId('card-tag')[0].getAttribute('tabindex')).toBe('0'); // chip phân loại
    expect(screen.getByTestId('card-tags-more').textContent).toBe('+1'); // tag dài
    const info = screen.getByTestId('family-card').querySelector('.fa-fam-info')!;
    const order = [screen.getByTestId('family-count'), screen.getByTestId('family-style')];
    expect(order.every(x => info.contains(x))).toBe(true);
    const foot = screen.getByTestId('family-card').querySelector('.fa-fam-foot')!;
    expect(foot.contains(screen.getByTestId('card-tags'))).toBe(true);
    expect(info.contains(screen.getByTestId('card-tags'))).toBe(false);
    expect(screen.getByTestId('family-card').querySelector('.fa-fam-preview')!.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // dưới chữ mẫu
    order.slice(1).forEach((x, i) => expect(order[i].compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
    expect(screen.getByTestId('family-active').closest('.fa-fam-name')!.firstElementChild).toBe(screen.getByTestId('family-active')); // chấm đứng đầu dòng tên
    expect(info.contains(screen.getByTestId('family-active'))).toBe(false); // dòng info không có chấm
    fireEvent.click(screen.getByTestId('card-tags-more'));
    expect(screen.getByTestId('card-tags-pop').querySelectorAll('[data-testid="card-tag"]')).toHaveLength(3); // popover chỉ còn tag người dùng; chip phân loại luôn ở dòng thẻ
  });
  it('chỉ 1 kiểu: như thẻ đơn (nhãn định dạng, không badge); ≥2 kiểu mới có badge', async () => {
    const one = card({ styleCount: 1, styles: [style('Regular', 400)] });
    const { rerender } = render(<FamilyCard card={one} preview={preview} loadFormat={async () => 'TTF'} />);
    expect((await screen.findByTestId('family-format')).textContent).toBe('TTF');
    expect(screen.queryByTestId('family-count')).toBeNull();
    rerender(<FamilyCard card={card()} preview={preview} loadFormat={async () => 'TTF'} />);
    expect(screen.getByTestId('family-count').textContent).toBe('+2 kiểu'); // gọn (mặc định)
    expect(screen.queryByTestId('family-format')).toBeNull();
    act(() => { useCardFields.getState().setDensity('comfortable'); });
    expect(screen.getByTestId('family-count').textContent).toBe('3');
    expect(screen.getByTestId('family-card').dataset.density).toBe('comfortable');
    act(() => { useCardFields.getState().reset(); });
  });
  it('thẻ gọn thấp hơn thẻ thoáng ít nhất 28% ở các cỡ chữ thường dùng (hàng tag chung 22px làm hẹp khoảng cách)', () => {
    for (const size of [24, 30, 36, 48]) expect(cardHeight(bucketFor(size), size, 'compact'), `${size}`).toBeLessThanOrEqual(cardHeight(bucketFor(size), size, 'comfortable') * 0.72);
  });
  it('lớp xếp chồng theo số kiểu: 1 kiểu không lớp, 2 kiểu một lớp, từ 3 kiểu hai lớp', () => {
    const el = () => screen.getByTestId('family-card');
    const { rerender } = render(<FamilyCard card={card({ styleCount: 42 })} preview={preview} />);
    expect(el().dataset.stack).toBe('2');
    rerender(<FamilyCard card={card()} preview={preview} />);
    expect(el().dataset.stack).toBe('2');
    rerender(<FamilyCard card={card({ styleCount: 2, styles: [style('Regular', 400), style('Bold', 700)] })} preview={preview} />);
    expect(el().dataset.stack).toBe('1');
    rerender(<FamilyCard card={card({ styleCount: 1, styles: [style('Regular', 400)] })} preview={preview} />);
    expect(el().dataset.stack).toBeUndefined();
  });
  it('nhãn nguồn là icon góc trên dòng tên, không nằm trong dòng info', () => {
    render(<FamilyCard card={card({ key: { source: 'google', family: 'Lora' } })} preview={preview} />);
    expect(screen.getByTestId('family-source').closest('.fa-fam-name')).not.toBeNull();
    expect(screen.getByTestId('family-source').closest('.fa-fam-info')).toBeNull();
  });
  it('chấm bật/tắt: 3 trạng thái, tooltip có số kiểu đang bật, bấm gọi một lần', async () => {
    const on = (n: number) => card({ styles: [style('Light', 300), style('Regular', 400), style('Bold', 700)].map((x, i) => ({ ...x, availability: i < n ? 'active' as const : 'local' as const })) });
    const toggle = vi.fn();
    const { rerender } = render(<FamilyCard card={on(1)} preview={preview} onToggleActive={toggle} />);
    const btn = () => screen.getByTestId('family-active');
    expect(btn().dataset.state).toBe('some');
    expect(btn().getAttribute('aria-pressed')).toBe('mixed');
    expect(btn().querySelector('.fa-dot')!.getAttribute('data-scope')).toBe('some');
    expect(await tipOf(btn())).toBe('Bật cả họ · Đang bật 1/3');
    fireEvent.click(btn()); expect(toggle).toHaveBeenCalledTimes(1);
    rerender(<FamilyCard card={on(0)} preview={preview} onToggleActive={toggle} />);
    expect(btn().dataset.state).toBe('none');
    expect(await tipOf(btn())).toBe('Bật cả họ · Chưa bật · 3 kiểu');
    rerender(<FamilyCard card={{ ...on(3), availability: 'active' }} preview={preview} onToggleActive={toggle} />);
    expect(btn().dataset.state).toBe('all');
    expect(await tipOf(btn())).toBe('Tắt cả họ · Đang bật 3/3');
  });
  it('Google chưa tải: huy hiệu G, nút tải; lỗi offline nói rõ', async () => {
    const off: PreviewSource = async () => { throw new CmdError('offline', 'x'); };
    render(<FamilyCard card={card({ key: { source: 'google', family: 'Lora' }, availability: 'notDownloaded' })} preview={off} onToggleActive={() => {}} />);
    expect(screen.getByTestId('family-source').textContent).toBe('G');
    expect(screen.getByTestId('family-active').getAttribute('aria-label')).toBe('Tải và bật');
    expect((await screen.findByTestId('family-error')).textContent).toMatch(/ngoại tuyến/);
  });

  it('tái sử dụng cho họ khác: không hiện font họ cũ trong lúc chờ', async () => {
    const slow: PreviewSource = async c => (c.family === 'Lora' ? { family: 'lora', weight: null, italic: false } : new Promise(() => {}));
    const { rerender } = render(<FamilyCard card={card()} preview={slow} />);
    await waitFor(() => expect(screen.getByTestId('family-preview').dataset.loaded).toBe('lora'));
    rerender(<FamilyCard card={card({ key: { source: 'library', family: 'Inter' }, family: 'Inter' })} preview={slow} />);
    expect(screen.getByTestId('family-preview').dataset.loaded).toBe('');
    expect(screen.getByTestId('family-preview').getAttribute('style') ?? '').toBe('');
  });
  it('lướt nhanh: chỉ nạp style con trỏ dừng lại, và font cũ chỉ được trả sau khi font mới lên', async () => {
    vi.useFakeTimers();
    try {
      const released: number[] = [];
      const spy = vi.fn(async (_c: FamilyCardDto, i: number) => ({ family: `f${i}`, weight: null, italic: false, release: () => { released.push(i); } }));
      render(<FamilyCard card={card()} preview={spy} />);
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      const el = screen.getByTestId('family-card');
      fireEvent.keyDown(el, { key: 'ArrowRight', altKey: true });
      await act(async () => { await vi.advanceTimersByTimeAsync(20); });
      fireEvent.keyDown(el, { key: 'ArrowLeft', altKey: true });
      fireEvent.keyDown(el, { key: 'ArrowLeft', altKey: true });
      expect(released).toEqual([]);
      await act(async () => { await vi.advanceTimersByTimeAsync(SCRUB_LOAD_MS + 5); });
      expect(spy.mock.calls.map(c => c[1])).toEqual([1, 0]);
      expect(released).toEqual([1]);
    } finally { vi.useRealTimers(); }
  });
  it('LRU font xem trước không gỡ font đang được dùng', async () => {
    const gone: string[] = [];
    class Face { constructor(public family: string) {} async load() { return this; } }
    vi.stubGlobal('FontFace', Face);
    const had = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', { configurable: true, value: { add() {}, delete: (f: Face) => { gone.push(f.family); return true; } } });
    try {
      let n = 0;
      const source = createPreviewSource({ gfPreviewCancel: async () => 0, previewFamilyStyle: async () => ({ file: `file${n++}`, url: 'u', axes: [], weight: null, italic: false }) }, null);
      const c = card({ styles: [style('Regular', 400)].map(x => ({ ...x })) });
      const cloud = { ...c, styles: [{ ...c.styles[0]!, face: null }] };
      const held = await source(cloud, 0);
      for (let i = 0; i < PREVIEW_FILES_MAX + 10; i += 1) (await source(cloud, 0))!.release!();
      expect(gone.length).toBeGreaterThan(0);
      expect(gone).not.toContain(held!.family);
    } finally {
      vi.unstubAllGlobals();
      if (had) Object.defineProperty(document, 'fonts', had); else delete (document as unknown as { fonts?: unknown }).fonts;
    }
  });
});
