import { describe, expect, it } from 'vitest';
import { userTagsFirst } from '../../../store/tags';
import { cardTags, faceTags } from '../cardParts';

const all = [{ id: 1, name: 'Calm', source: 'google' }, { id: 2, name: 'Menu', source: 'user' }, { id: 3, name: 'Zine', source: 'user' }];

describe('user tags come before Google Fonts tags', () => {
  it('orders a tag list, keeping the order inside each kind', () => {
    expect(userTagsFirst(all).map(t => t.name)).toEqual(['Menu', 'Zine', 'Calm']);
  });

  it('family card chips: a user tag is not pushed out by a Google one; a filtered tag still leads', () => {
    const names = new Map(userTagsFirst(all).map(t => [t.id, t.name]));
    const card = { tagIds: [1, 2, 3], class: null, category: null };
    expect(cardTags(card, names, new Set()).map(c => c.label)).toEqual(['Menu', 'Zine', 'Calm']);
    expect(cardTags(card, names, new Set([1])).map(c => c.label)).toEqual(['Calm', 'Menu', 'Zine']);
  });

  it('face card chips follow the same order', () => {
    expect(faceTags(all, new Set()).map(c => c.label)).toEqual(['Menu', 'Zine', 'Calm']);
  });
});
