import { describe, expect, it } from 'vitest';
import { DESK_I18N } from '../desk';
import { EN_DESK } from '../en/desk';
import { MAIN_I18N } from '..';

describe('tên phân loại luôn tiếng Anh', () => {
  it('năm chiều Aaker giống nhau ở cả hai ngôn ngữ', () => {
    for (const [k, name] of Object.entries({ sincerity: 'Sincerity', excitement: 'Excitement', competence: 'Competence', sophistication: 'Sophistication', ruggedness: 'Ruggedness' })) {
      const key = `basis.p.${k}` as keyof typeof DESK_I18N;
      expect([DESK_I18N[key], EN_DESK[key]], k).toEqual([name, name]);
    }
  });
  it('"Unclassified" không dịch; nghĩa tiếng Việt nằm ở gloss', () => {
    expect(MAIN_I18N['class.unclassified']).toBe('Unclassified');
    expect(MAIN_I18N['class.unclassified.gloss']).toBe('chưa phân tích');
  });
});
