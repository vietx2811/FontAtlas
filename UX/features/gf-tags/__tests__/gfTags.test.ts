import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GF_TAG_GROUPS, GF_TAG_IDS, gfTagHint, gfTagId, pickGfTags } from '../gfTags';
import { GF_TAGS_I18N } from '../../../i18n/gfTags';
import { GF_TAGS_EN } from '../../../i18n/en/gfTags';
import { setLocale } from '../../../i18n';
import { TERM_NAMES } from '../../../components/ui/termNames';
import { TERM_GLOSS } from '../../../i18n/terms';
import { DUP_TERMS_EN } from '../../../i18n/en/dup';
import { EN_TERMS } from '../../../i18n/en/terms';

const CSV = join(__dirname, '../../../../docs/team/eval/gf-tags-families.csv');
// Nhóm Lead không đưa vào: chất lượng nội bộ, mục đích, ký hiệu/mã vạch, Monospace (đã có class Mono).
const LEFT_OUT = /^\/(Quality|Purpose|Special use|Monospace)\//;
const paths = [...new Set(readFileSync(CSV, 'utf8').split('\n').flatMap(l => l.split(',').filter(c => c.startsWith('/'))))];
const all = GF_TAG_GROUPS.flatMap(g => g.tags);

describe('Google Fonts tag dictionary', () => {
  it('covers every tag of the snapshot except the left-out groups', () => {
    const wanted = paths.filter(p => !LEFT_OUT.test(p)).sort();
    expect(wanted.length).toBe(64);
    expect([...GF_TAG_IDS].sort()).toEqual(wanted);
  });
  it('names tags in English whatever the interface language', () => {
    for (const g of GF_TAG_GROUPS.filter(x => x.id !== 'style')) for (const tag of g.tags) expect(tag.label.replace('’', "'"), tag.path).toBe(tag.path.split('/')[2]);
    expect(gfTagId('/Serif/Humanist Venetian').label).toBe('Venetian oldstyle');
  });
  it('points every term at an existing name and gloss', () => {
    const en = { ...EN_TERMS, ...DUP_TERMS_EN } as Record<string, string>;
    for (const tag of all.filter(x => x.term)) {
      expect(TERM_NAMES, tag.path).toHaveProperty([tag.term!]);
      expect(TERM_GLOSS, tag.path).toHaveProperty([`term.${tag.term}.gloss`]);
      expect(en, tag.path).toHaveProperty([`term.${tag.term}.gloss`]);
    }
    expect(GF_TAG_GROUPS.find(g => g.id === 'style')!.tags.every(x => x.term)).toBe(true);
  });
  it('gives every other tag a meaning for its tooltip in both languages', () => {
    expect(Object.keys(GF_TAGS_EN).sort()).toEqual(Object.keys(GF_TAGS_I18N).sort());
    for (const tag of all.filter(x => !x.term)) expect(GF_TAGS_I18N, tag.path).toHaveProperty([tag.hint!]);
  });
  it('names the groups in English in both languages, with the meaning in a tooltip', () => {
    for (const [id, name, vi] of [['feeling', 'Feeling', 'Cảm xúc'], ['style', 'Style', 'Kiểu dáng'], ['theme', 'Theme', 'Chủ đề'], ['seasonal', 'Seasonal', 'Theo mùa']] as const) {
      expect([GF_TAGS_I18N[`gft.group.${id}`], GF_TAGS_EN[`gft.group.${id}`]], id).toEqual([name, name]);
      expect(GF_TAGS_I18N[`gft.group.${id}.tip`], id).toBe(vi);
      expect(GF_TAGS_EN[`gft.group.${id}.tip`], id).not.toBe(name);
    }
  });
});

describe('gfTagHint', () => {
  afterEach(() => setLocale('vi'));
  it('adds the Vietnamese meaning in the Vietnamese interface only', () => {
    setLocale('vi');
    expect(gfTagHint(gfTagId('/Expressive/Calm'))).toBe('Điềm tĩnh · Nhãn của Google Fonts');
    expect(gfTagHint(gfTagId('/Seasonal/Diwali'))).toBe('Nhãn của Google Fonts');
    setLocale('en');
    expect(gfTagHint(gfTagId('/Expressive/Calm'))).toBe('A Google Fonts tag');
  });
});

describe('pickGfTags', () => {
  const rows = [{ path: '/Expressive/Calm', score: 81 }, { path: '/Expressive/Loud', score: 3 }, { path: '/Sans/Humanist', score: 50 }, { path: '/Quality/Spacing', score: 90 }, { path: '/Theme/Nope', score: 90 }];
  it('keeps known tags scoring 50 or more, strongest first', () => {
    expect(pickGfTags(rows).map(t => t.path)).toEqual(['/Expressive/Calm', '/Sans/Humanist']);
  });
});
