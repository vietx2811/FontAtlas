import { describe, expect, it } from 'vitest';
import { cardTags } from '../cardParts';

const card = (cls: string | null, category: string | null = null) => ({ tagIds: [1], class: cls, category });
const labels = (cls: string | null, category?: string | null) => cardTags(card(cls, category), new Map([[1, 'brand']]), new Set()).map(x => x.label);

describe('chip class trên thẻ', () => {
  it('class không chắc hoặc chưa phân loại thì không có chip class', () => {
    expect(labels('uncertain')).toEqual(['brand']);
    expect(labels('unclassified', 'serif')).toEqual(['brand']);
  });
  it('class đã biết vẫn có chip', () => {
    expect(labels('serif')).toEqual(['brand', 'Serif']);
    expect(labels(null, 'display')).toEqual(['brand', 'Display']);
  });
});
