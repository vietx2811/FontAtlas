import { describe, expect, it } from 'vitest';
import { filterValues, removeType, typeOfChip, valueText } from '../filterTypes';

const values = (f: object, view = 'all', tags: Array<{ id: number; name: string }> = []) => filterValues(f as never, [], view, tags);

describe('filterTypes', () => {
  it('is empty without filters', () => { expect(values({}).size).toBe(0); });

  it('groups every value under its filter type; each axis is its own type', () => {
    const v = values({ classes: ['serif', 'sans'], subclasses: ['didone'], italic: true, vi: 'full', license: ['ofl'], weightClass: [400, 700], rawAxisRanges: [{ axis: 'stem', range: [0.1, 0.2] }] });
    expect([...v.keys()].sort()).toEqual(['class', 'license', 'stem', 'style', 'vi', 'weight_class']);
    expect(v.get('class')).toHaveLength(3);
    expect(v.get('weight_class')![0]).toBe('Regular–Bold'); // không lặp tên trục
    expect(v.get('stem')![0]).not.toMatch(/stem/i);
  });

  it('removing a type drops only its keys; removing class also drops the class switches', () => {
    const f = { classes: ['display'], includeSecondary: true, confidentOnly: true, license: ['ofl'], italic: true };
    expect(removeType(f, 'class', [], 'all')).toEqual({ license: ['ofl'], italic: true });
    expect(removeType({ weightClass: [400, 700], varAxisMatch: { wght: false, wdth: true } }, 'weight_class', [], 'all')).toEqual({});
  });

  it('ignores favorites when the view already forces it', () => {
    expect(values({ favoritesOnly: true }, 'star').size).toBe(0);
    expect([...values({ favoritesOnly: true }).keys()]).toEqual(['library']);
  });

  it('tags show their names; unknown ids still get a value; the duplicates page ignores tags', () => {
    expect(values({ tagIds: [4, 7] }, 'all', [{ id: 4, name: 'serif' }, { id: 7, name: 'retro' }]).get('tags')).toEqual(['serif', 'retro']);
    expect(values({ tagIds: [99] }).get('tags')).toEqual(['…']);
    expect(values({ tagIds: [4] }, 'dups').size).toBe(0);
    expect(typeOfChip('tag:4')).toBe('tags');
  });

  it('the chip text shows two values then +N, and how several languages combine', () => {
    expect(valueText('class', ['Serif', 'Sans', 'Slab'], {})).toBe('Serif, Sans +1');
    expect(valueText('class', undefined, {})).toBe('bất kỳ');
    const langs = [{ code: 'vie', level: 'full' as const }, { code: 'fra', level: 'full' as const }];
    expect(valueText('lang', ['A', 'B'], { langs, langMode: 'any' })).toMatch(/· một trong$/);
    expect(valueText('lang', ['A', 'B'], { langs })).toMatch(/· đủ tất cả$/);
    expect(valueText('lang', ['A'], { langs: [langs[0]] })).toBe('A');
  });
});
