import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GF_TAG_GROUPS, GF_TAG_IDS, gfTagId, pickGfTags } from '../gfTags';
import { GF_TAGS_I18N } from '../../../i18n/gfTags';
import { GF_TAGS_EN } from '../../../i18n/en/gfTags';
import { TERM_NAMES } from '../../../components/ui/termNames';
import { TERM_GLOSS } from '../../../i18n/terms';
import { DUP_TERMS_EN } from '../../../i18n/en/dup';
import { EN_TERMS } from '../../../i18n/en/terms';

const CSV = join(__dirname, '../../../../docs/team/eval/gf-tags-families.csv');
// Nhóm Lead không đưa vào: chất lượng nội bộ, mục đích, ký hiệu/mã vạch, Monospace (đã có class Mono).
const LEFT_OUT = /^\/(Quality|Purpose|Special use|Monospace)\//;
const paths = [...new Set(readFileSync(CSV, 'utf8').split('\n').flatMap(l => l.split(',').filter(c => c.startsWith('/'))))];

describe('Google Fonts tag dictionary', () => {
  it('covers every tag of the snapshot except the left-out groups', () => {
    const wanted = paths.filter(p => !LEFT_OUT.test(p)).sort();
    expect(wanted.length).toBe(64);
    expect([...GF_TAG_IDS].sort()).toEqual(wanted);
  });
  it('has a Vietnamese and an English label for every tag', () => {
    expect(Object.keys(GF_TAGS_EN).sort()).toEqual(Object.keys(GF_TAGS_I18N).sort());
    for (const p of GF_TAG_IDS) expect(GF_TAGS_I18N, p).toHaveProperty([gfTagId(p).key]);
  });
  it('keeps font terms of the style group in English in both languages', () => {
    for (const tag of GF_TAG_GROUPS.find(g => g.id === 'style')!.tags) expect(GF_TAGS_I18N[tag.key], tag.path).toBe(GF_TAGS_EN[tag.key]);
  });
  it('points every term tooltip at an existing term', () => {
    for (const g of GF_TAG_GROUPS) for (const tag of g.tags) if (tag.term) expect(TERM_NAMES, tag.path).toHaveProperty([tag.term]);
    expect(GF_TAG_GROUPS.find(g => g.id === 'style')!.tags.every(x => x.term)).toBe(true);
  });
});

describe('tooltips and group names', () => {
  it('gives every label left in English (a type term) a gloss in both languages', () => {
    const en = { ...EN_TERMS, ...DUP_TERMS_EN } as Record<string, string>;
    for (const g of GF_TAG_GROUPS.filter(x => x.id === 'style' || x.id === 'theme')) for (const tag of g.tags) {
      if (GF_TAGS_I18N[tag.key] !== GF_TAGS_EN[tag.key]) continue;
      expect(TERM_GLOSS, tag.path).toHaveProperty([`term.${tag.term}.gloss`]);
      expect(en, tag.path).toHaveProperty([`term.${tag.term}.gloss`]);
    }
  });
  it('translates the Seasonal group and names the source', () => {
    expect([GF_TAGS_I18N['gft.group.seasonal'], GF_TAGS_EN['gft.group.seasonal']]).toEqual(['Theo mùa', 'Seasonal']);
    expect([GF_TAGS_I18N['gft.source'], GF_TAGS_EN['gft.source']]).toEqual(['Nhãn của Google Fonts', 'A Google Fonts tag']);
  });
});

describe('pickGfTags', () => {
  const rows = [{ path: '/Expressive/Calm', score: 81 }, { path: '/Expressive/Loud', score: 3 }, { path: '/Sans/Humanist', score: 50 }, { path: '/Quality/Spacing', score: 90 }, { path: '/Theme/Nope', score: 90 }];
  it('keeps known tags scoring 50 or more, strongest first', () => {
    expect(pickGfTags(rows).map(t => t.path)).toEqual(['/Expressive/Calm', '/Sans/Humanist']);
  });
});
