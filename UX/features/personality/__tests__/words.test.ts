import { describe, expect, it } from 'vitest';
import { matchPersonalityWords } from '../words';

describe('matchPersonalityWords', () => {
  it('khớp từ EN, không phân biệt hoa thường', () => {
    expect(matchPersonalityWords('Honest')).toEqual([{ word: 'honest', dim: 'sincerity', exact: true }]);
    expect(matchPersonalityWords(' tough ')[0]?.dim).toBe('ruggedness');
  });
  it('gõ dở từ 3 ký tự đã gợi ý; ít hơn thì không', () => {
    expect(matchPersonalityWords('char')[0]).toEqual({ word: 'charming', dim: 'sophistication', exact: false });
    expect(matchPersonalityWords('ch')).toEqual([]);
  });
  it('tiếng Việt, có dấu hoặc không dấu', () => {
    expect(matchPersonalityWords('thô ráp')[0]?.dim).toBe('ruggedness');
    expect(matchPersonalityWords('tho rap')[0]?.dim).toBe('ruggedness');
    expect(matchPersonalityWords('đáng tin')[0]?.dim).toBe('competence');
  });
  it('mỗi chiều một gợi ý; từ khớp đúng đứng đầu; chữ lạ / tên font thì không có gì', () => {
    const got = matchPersonalityWords('con');
    expect(new Set(got.map(g => g.dim)).size).toBe(got.length);
    expect(matchPersonalityWords('helvetica')).toEqual([]);
    expect(matchPersonalityWords('')).toEqual([]);
  });
  it('chỉ trả chiều mô hình đang hiển thị', () => {
    expect(matchPersonalityWords('honest', ['ruggedness'])).toEqual([]);
  });
});
