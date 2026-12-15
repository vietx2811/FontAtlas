import { describe, expect, it } from 'vitest';
import type { RuleGroupDto } from '../../../bindings';
import { fromDto, toDto, filtersToRules, isRulesValid, type UiGroup } from '../rules';

const cond = (field: string, op: string, value: string | number | boolean) => ({ field, op, value }) as never;

describe('toDto / fromDto', () => {
  it('multi-value positive row at top level (match all) becomes an any sub-group', () => {
    const g: UiGroup = { match: 'all', items: [{ field: 'class', op: 'is', values: ['serif', 'slab'] }] };
    expect(toDto(g)).toEqual({ match: 'all', rules: [{ match: 'any', rules: [cond('class', 'is', 'serif'), cond('class', 'is', 'slab')] }] });
  });
  it('multi-value negative row at top level (match all) flattens into AND of is_not', () => {
    const g: UiGroup = { match: 'all', items: [{ field: 'foundry', op: 'is_not', values: ['', 'Google'] }] };
    expect(toDto(g)).toEqual({ match: 'all', rules: [cond('foundry', 'is_not', ''), cond('foundry', 'is_not', 'Google')] });
  });
  it('inside an any group a positive multi-value row flattens', () => {
    const g: UiGroup = { match: 'all', items: [{ match: 'any', items: [{ field: 'gf_tag', op: 'is', values: ['a', 'b'] }, { field: 'competence', op: 'is', values: ['high'] }] }] };
    expect(toDto(g)).toEqual({ match: 'all', rules: [{ match: 'any', rules: [cond('gf_tag', 'is', 'a'), cond('gf_tag', 'is', 'b'), cond('competence', 'is', 'high')] }] });
  });
  it('round-trips through fromDto', () => {
    const g: UiGroup = { match: 'all', items: [
      { field: 'class', op: 'is', values: ['serif', 'slab'] },
      { field: 'weight', op: 'gte', values: [400] },
      { field: 'foundry', op: 'is_not', values: ['', 'Google'] },
      { match: 'any', items: [{ field: 'gf_tag', op: 'is', values: ['a', 'b'] }, { field: 'sincerity', op: 'is', values: ['high'] }] },
    ] };
    expect(fromDto(toDto(g))).toEqual(g);
  });
  it('drops rows with no values', () => {
    expect(toDto({ match: 'all', items: [{ field: 'class', op: 'is', values: [] }] }).rules).toEqual([]);
  });
});

describe('isRulesValid', () => {
  it('needs at least one condition', () => { expect(isRulesValid({ match: 'all', rules: [] })).toBe(false); });
  it('mirrors backend value kinds', () => {
    const ok = (c: unknown) => isRulesValid({ match: 'all', rules: [c as never] } as RuleGroupDto);
    expect(ok(cond('class', 'is', 'serif'))).toBe(true);
    expect(ok(cond('class', 'contains', 'serif'))).toBe(false);
    expect(ok(cond('favorite', 'is', true))).toBe(true);
    expect(ok(cond('favorite', 'is_not', true))).toBe(false);
    expect(ok(cond('weight', 'gte', 400))).toBe(true);
    expect(ok(cond('weight', 'gte', 4000))).toBe(false);
    expect(ok(cond('weight', 'gte', 100))).toBe(true);
    expect(ok(cond('weight', 'gte', 900))).toBe(true);
    expect(ok(cond('weight', 'gte', 0))).toBe(false);
    expect(ok(cond('weight', 'lte', 950))).toBe(false);
    expect(ok(cond('width', 'is', 9))).toBe(true);
    expect(ok(cond('width', 'is', 1))).toBe(true);
    expect(ok(cond('width', 'is', 10))).toBe(false);
    expect(ok(cond('width', 'is', 0))).toBe(false);
    expect(ok(cond('style_count', 'gte', 0))).toBe(true);
    expect(ok(cond('foundry', 'is', ''))).toBe(true);
    expect(ok(cond('name', 'contains', ' '))).toBe(false);
    expect(ok(cond('ruggedness', 'is', 'high'))).toBe(true);
    expect(ok(cond('ruggedness', 'is', 'low'))).toBe(false);
    expect(ok(cond('vi', 'is', 'full'))).toBe(true);
    expect(ok(cond('tag', 'is', 3))).toBe(true);
    expect(ok(cond('tag', 'is', 'x'))).toBe(false);
  });
});

describe('filtersToRules', () => {
  it('maps supported filters', () => {
    const r = filtersToRules({ classes: ['serif', 'slab'], vi: 'supported', variable: true, foundries: ['Google'], weightClass: [400, 700], personality: ['sincerity'] });
    expect(r.blockers).toEqual([]);
    expect(isRulesValid(r.rules!)).toBe(true);
    const flat = JSON.stringify(r.rules);
    for (const f of ['"class"', '"vi"', '"variable"', '"foundry"', '"weight"', '"sincerity"']) expect(flat).toContain(f);
  });
  it('lists blockers for filters with no rule field', () => {
    const r = filtersToRules({ text: 'abc', traits: ['x'], confidentOnly: true, rawAxisRanges: [{ axis: 'a', range: [0, 1] } as never] });
    expect(r.rules).toBeNull();
    expect(r.blockers.sort()).toEqual(['confidentOnly', 'rawAxisRanges', 'text', 'traits']);
  });
  it('empty filters give no rules and no blockers', () => {
    const r = filtersToRules({});
    expect(r.rules).toBeNull(); expect(r.blockers).toEqual([]);
  });
});
