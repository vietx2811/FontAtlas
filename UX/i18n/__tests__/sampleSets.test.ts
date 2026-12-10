import { describe, expect, it } from 'vitest';
import { SAMPLE_SETS, sampleSetOf } from '../sampleSets';
import { t, type I18nKey } from '../index';

const set = (id: string) => SAMPLE_SETS.find(s => s.id === id)!;

describe('sample sets', () => {
  it('cover the 12 requested languages, each with a line and a paragraph, no duplicates', () => {
    expect(SAMPLE_SETS.map(s => s.id)).toEqual(['en', 'vi', 'latinExt', 'ru', 'el', 'ar', 'he', 'hi', 'th', 'ja', 'zh', 'ko']);
    for (const s of SAMPLE_SETS) { expect(s.line.length).toBeGreaterThan(5); expect(s.para.length).toBeGreaterThan(s.line.length); expect(s.src).toMatch(/^(own|pangram|classic)$/); }
    expect(new Set(SAMPLE_SETS.flatMap(s => [s.line, s.para])).size).toBe(24);
  });
  it('Arabic and Hebrew are right-to-left and in their own script; the rest are left-to-right', () => {
    for (const s of SAMPLE_SETS) expect(s.dir).toBe(s.id === 'ar' || s.id === 'he' ? 'rtl' : 'ltr');
    expect(set('ar').line).toMatch(/\p{Script=Arabic}/u);
    expect(set('he').line).toMatch(/\p{Script=Hebrew}/u);
    expect(set('hi').line).toMatch(/\p{Script=Devanagari}/u);
    expect(set('th').line).toMatch(/\p{Script=Thai}/u);
    expect(set('ko').line).toMatch(/\p{Script=Hangul}/u);
    expect(set('ru').line).toMatch(/\p{Script=Cyrillic}/u);
    expect(set('el').line).toMatch(/\p{Script=Greek}/u);
  });
  it('finds the set for a sample text, not for user-typed text', () => {
    expect(sampleSetOf(set('ru').para)?.id).toBe('ru');
    expect(sampleSetOf('Bún chả')).toBeUndefined();
  });
  it('every set has a Vietnamese name', () => { for (const s of SAMPLE_SETS) expect(t(`sample.set.${s.id}` as I18nKey)).not.toBe(`sample.set.${s.id}`); });
});
