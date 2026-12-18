import { describe, expect, it } from 'vitest';
import { filterChips } from '../../main/FilterChips';
import { groupOfChip, typeOfChip } from '../filterTypes';

describe('filterTypes', () => {
  it('every active filter is counted by exactly one group button', () => {
    const chips = filterChips({ classes: ['serif'], italic: true, vi: 'full', license: ['ofl'], favoritesOnly: true, tagIds: [4], sourceIds: [2], weightClass: [400, 700], rawAxisRanges: [{ axis: 'stem', range: [0.1, 0.2] }] }, [], 'all');
    expect(Object.fromEntries(chips.map(c => [c.id, groupOfChip(c.id)]))).toEqual({ vi: 'language', 'license:ofl': 'more', italic: 'properties', favorites: 'more', 'source:2': 'more', 'tag:4': 'google', 'class:serif': 'category', weightClass: 'properties', 'axis:stem': 'properties' });
    expect(typeOfChip('tag:4')).toBe('tags');
  });
  it('ignores what the view already forces; the duplicates page ignores tags', () => {
    expect(filterChips({ favoritesOnly: true }, [], 'star')).toEqual([]);
    expect(filterChips({ tagIds: [4] }, [], 'dups')).toEqual([]);
  });
});
