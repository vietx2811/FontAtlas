import { describe, expect, it } from 'vitest';
import { groupFamilies, notFamily, type PickItem } from '../pickerSources';

const item = (hashHex: string, family: string, sub = 'Regular'): PickItem => ({ face: { hashHex, faceIndex: 0 }, row: { family, fullName: `${family} ${sub}` } as PickItem['row'], summary: '' });

describe('groupFamilies', () => {
  it('mỗi họ một thẻ theo thứ hạng; bản trùng tên khác hash và kiểu khác vào cùng thẻ', () => {
    const input = [item('a', 'Dancing Script'), item('b', 'Playfair'), item('c', 'dancing script '), item('d', 'Playfair', 'Italic')];
    const out = groupFamilies(input);
    expect(out.map(i => i.face.hashHex)).toEqual(['a', 'b']);
    expect(out.map(i => i.alts?.map(a => a.face.hashHex))).toEqual([['c'], ['d']]);
    expect(groupFamilies(input)[0].alts).toHaveLength(1);
    expect(input[0].alts).toBeUndefined();
  });
  it('vai chữ nền: họ được đại diện bằng Regular đứng; họ chỉ có Thin thì không gợi ý (trừ khi không còn gì)', () => {
    const w = (h: string, family: string, weightClass: number, isItalic = false): PickItem => ({ ...item(h, family), row: { family, weightClass, isItalic } as PickItem['row'] });
    const input = [w('a', 'Public Sans', 100), w('b', 'Roboto', 400, true), w('c', 'Public Sans', 400), w('d', 'Roboto', 400), w('e', 'Hair', 100)];
    expect(groupFamilies(input, true).map(i => i.face.hashHex)).toEqual(['c', 'd']);
    expect(groupFamilies(input).map(i => i.face.hashHex)).toEqual(['a', 'b', 'e']);
    expect(groupFamilies([w('e', 'Hair', 100)], true)).toHaveLength(1);
  });
  it('họ của font neo không nằm trong gợi ý ghép', () => {
    expect(notFamily([item('a', 'Playfair Display'), item('b', 'Roboto')], 'playfair display ').map(i => i.face.hashHex)).toEqual(['b']);
  });
});
