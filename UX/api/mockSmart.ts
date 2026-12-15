// Smart Set giả cho bản mock: đánh giá luật trên các "sự kiện" của một font (đủ trường mock biết; trường lạ coi như khớp).
import type { RuleCondDto, RuleGroupDto } from '../bindings';

export type SmartFacts = Record<string, Array<string | number | boolean>>;

const TEXT = ['contains', 'not_contains', 'begins_with', 'not_begins_with', 'ends_with', 'not_ends_with'];
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

function condMatches(c: RuleCondDto, facts: SmartFacts): boolean {
  const have = facts[c.field];
  if (!have) return true;
  const v = c.value;
  if (TEXT.includes(c.op)) {
    const hay = fold(String(have[0] ?? '')), n = fold(String(v));
    const hit = c.op.includes('contains') ? hay.includes(n) : c.op.includes('begins') ? hay.startsWith(n) : hay.endsWith(n);
    return c.op.startsWith('not_') ? !hit : hit;
  }
  if (c.op === 'gte') return have.some(h => Number(h) >= Number(v));
  if (c.op === 'lte') return have.some(h => Number(h) <= Number(v));
  const has = c.field === 'vi' && v === 'supported' ? have.some(h => h === 'supported' || h === 'full') : have.includes(v);
  return c.op === 'is_not' ? !has : has;
}

export function smartMatches(g: RuleGroupDto, facts: SmartFacts): boolean {
  const results = g.rules.map(r => ('field' in r ? condMatches(r, facts) : smartMatches(r, facts)));
  if (!results.length) return false;
  return g.match === 'all' ? results.every(Boolean) : results.some(Boolean);
}
