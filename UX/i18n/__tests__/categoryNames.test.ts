import { describe, expect, it } from 'vitest';
import { MAIN_I18N } from '../index';
import { DESK_I18N } from '../desk';
import { GF_TAGS_I18N } from '../gfTags';
import { en } from '../en';

// Quy tắc owner: tên phân loại hiển thị bằng tiếng Anh ở cả hai ngôn ngữ; nghĩa tiếng Việt để trong tooltip (khoá *.gloss).
const all: Record<string, string> = { ...MAIN_I18N, ...DESK_I18N, ...GF_TAGS_I18N };
const NAME = /^(class\.(?!(edited|auto|maybe|likely|machine|error|menu|secondary)$)[a-z_]+|class\.usage\.[a-z]+|basis\.p\.[a-z]+|gft\.group\.[a-z]+|pst\.[a-z_]+|style\.[a-z_]+)$/;
describe('category names are English in both languages', () => {
  const keys = Object.keys(all).filter(k => NAME.test(k));
  it('covers classes, usage, Aaker dimensions and Google Fonts groups', () => { expect(keys.length).toBeGreaterThan(20); });
  it.each(keys)('%s', k => { expect(all[k]).toBe((en as Record<string, string>)[k]); });
  it('the Vietnamese meaning stays available as a gloss', () => {
    for (const k of keys.filter(k => /^(class\.usage|gft\.group)\./.test(k))) expect(all[`${k}.${k.startsWith('gft') ? 'tip' : 'gloss'}`], k).toBeTruthy();
  });
  it('pairing style tooltips open with the Vietnamese name', () => {
    const vi = { contrast: 'Tương phản', harmony: 'Hài hoà', superfamily: 'Cùng một bộ', same_era: 'Cổ điển', display_vs_neutral: 'Biên tập', same_structure: 'Cùng cấu trúc', mono_companion: 'Kèm mono', weight_width: 'Độ đậm hoặc bề ngang', extended_family: 'Cùng họ mở rộng' };
    for (const [id, name] of Object.entries(vi)) expect(all[`tech.${id}.tip`], id).toMatch(new RegExp(`^${name}: `));
  });
});
