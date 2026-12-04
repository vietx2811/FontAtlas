import { describe, expect, it } from 'vitest';
import { groupFamilies, type PickItem } from '../pickerSources';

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
});
