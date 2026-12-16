import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { matchPersonalityWords } from '../words';

const raw = readFileSync(resolve(__dirname, '../../../src-tauri/resources/personality-words.json'), 'utf8');
const words = JSON.parse(raw).words as Record<string, string>;
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
const vietnamese = Object.keys(words).filter(w => /[^\x00-\x7f]/.test(w));

describe('personality-words.json', () => {
  it('mỗi từ chỉ map tới một chiều (kể cả sau khi bỏ dấu, và không có khoá lặp trong file)', () => {
    const keys = [...raw.matchAll(/^\s*"([^"]+)":\s*"(?:sincerity|excitement|competence|sophistication|ruggedness)"/gm)].map(m => m[1]);
    expect(keys.length).toBe(Object.keys(words).length);
    const byFold = new Map<string, Set<string>>();
    for (const [w, d] of Object.entries(words)) byFold.set(fold(w), (byFold.get(fold(w)) ?? new Set()).add(d));
    expect([...byFold].filter(([, dims]) => dims.size > 1).map(([k]) => k)).toEqual([]);
  });
  it('mỗi chiều có 5–10 từ tiếng Việt', () => {
    for (const d of ['sincerity', 'excitement', 'competence', 'sophistication', 'ruggedness']) {
      const n = vietnamese.filter(w => words[w] === d).length;
      expect(n, d).toBeGreaterThanOrEqual(5);
      expect(n, d).toBeLessThanOrEqual(10);
    }
  });
  it('từ thông dụng gõ được, có dấu lẫn không dấu', () => {
    for (const [w, d] of [['chân thành', 'sincerity'], ['mộc mạc', 'sincerity'], ['sang trọng', 'sophistication'], ['tinh tế', 'sophistication'], ['năng động', 'excitement'], ['uy tín', 'competence'], ['hoang dã', 'ruggedness']]) {
      expect(matchPersonalityWords(w)[0]?.dim, w).toBe(d);
      expect(matchPersonalityWords(fold(w))[0]?.dim, fold(w)).toBe(d);
    }
  });
  it('"mạnh mẽ" không được gán (Ruggedness tiếng Việt là "thô ráp")', () => {
    expect(Object.keys(words)).not.toContain('mạnh mẽ');
    expect(matchPersonalityWords('mạnh mẽ')).toEqual([]);
  });
});
