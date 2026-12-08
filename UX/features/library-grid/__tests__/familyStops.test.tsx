import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CardStyleDto, FamilyCardDto } from '../../../bindings';
import { FamilyCard } from '../FamilyCard';
import { createPreviewSource } from '../familyPreview';
import { familyStops, variationOf } from '../familyStops';

const at = (wght: number, wdth = 100) => [{ tag: 'wght', value: wght }, { tag: 'wdth', value: wdth }];
const instances = [{ name: 'Light', coords: at(300) }, { name: 'Regular', coords: at(400) }, { name: 'Condensed Bold', coords: at(700, 75) }];
const vf = { name: 'Regular', weight: 400, italic: false, postscriptName: null, face: { hashHex: 'ab', faceIndex: 0 }, availability: 'inactive', coords: at(400), instances, fileSize: 1234 } as unknown as CardStyleDto;
const card = { key: { source: 'library', family: 'Vari' }, family: 'Vari', styles: [vf], styleCount: 1, previewStyle: 0, availability: 'inactive', isFavorite: false, tagIds: [], axes: [], license: '', viMissing: null } as unknown as FamilyCardDto;

describe('điểm rê của thẻ family', () => {
  it('toạ độ thành font-variation-settings; font tĩnh không đặt', () => {
    expect(variationOf(at(700, 75))).toBe('"wght" 700, "wdth" 75');
    expect(variationOf([])).toBeUndefined();
  });

  it('họ biến 1–2 style rê qua instance, bắt đầu ở đúng vị trí mặc định; họ nhiều style thì rê qua style', () => {
    const got = familyStops([vf], 0);
    expect(got.stops.map(s => s.name)).toEqual(['Light', 'Regular', 'Condensed Bold']);
    expect(got.at).toBe(1);
    expect(familyStops([vf, vf, vf], 0).stops).toHaveLength(3);
    expect(familyStops([vf, vf], 0).stops).toHaveLength(3); // chung một file: không lặp
    expect(familyStops([{ ...vf, instances: [] }], 0).stops.map(s => s.name)).toEqual(['Regular']);
  });

  it('thẻ một style biến: ⌥←/⌥→ đổi trục mà không nạp lại font', async () => {
    const preview = vi.fn(async () => ({ family: 'v', weight: null, italic: false }));
    render(<FamilyCard card={card} preview={preview} />);
    await act(async () => {});
    const el = screen.getByTestId('family-card');
    const sample = () => (el.querySelector('.fa-fam-sample') as HTMLElement).style.fontVariationSettings;
    expect(sample()).toBe('"wght" 400, "wdth" 100');
    fireEvent.keyDown(el, { key: 'ArrowRight', altKey: true });
    await act(async () => {});
    expect(sample()).toBe('"wght" 700, "wdth" 75');
    expect(screen.getByTestId('family-style').textContent).toBe('Condensed Bold');
    expect(preview).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('family-ghost')).toBeNull();
  });

  it('nạp face kèm kích thước file để loader tính ngân sách', async () => {
    const acquire = vi.fn(async () => 'x');
    await createPreviewSource({ previewFamilyStyle: vi.fn(), gfPreviewCancel: vi.fn() }, { acquire, release: vi.fn() } as never)(card, 0);
    expect(acquire.mock.calls[0]).toEqual([{ hashHex: 'ab', faceIndex: 0, fileSize: 1234 }, { soft: false, urgent: false }]);
  });
});
