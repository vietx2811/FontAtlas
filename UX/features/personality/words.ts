// Từ tả tính cách (facet Aaker + từ tiếng Việt) → chiều. Dùng chung file dữ liệu với backend.
import data from '../../src-tauri/resources/personality-words.json';
import type { PersonalityDimDto } from '../../bindings';
import { PERSONALITY_DIMS } from './personality';

export type WordMatch = { word: string; dim: PersonalityDimDto; exact: boolean };

const MIN_PREFIX = 3;
const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
const WORDS = Object.entries(data.words as Record<string, PersonalityDimDto>).map(([word, dim]) => ({ word, dim, key: fold(word), marked: word.normalize('NFC').toLowerCase() }));

/** Mỗi chiều nhiều nhất một gợi ý, từ khớp đúng đứng trước. Gõ có dấu thì so có dấu trước, không dấu vẫn khớp. */
export function matchPersonalityWords(text: string, shown: readonly PersonalityDimDto[] = PERSONALITY_DIMS): WordMatch[] {
  const q = fold(text);
  if (q.length < MIN_PREFIX) return [];
  const typed = text.normalize('NFC').toLowerCase().trim();
  const marked = typed !== q;
  const hits = WORDS.filter(w => shown.includes(w.dim) && (marked ? w.marked.startsWith(typed) : w.key.startsWith(q)))
    .map(w => ({ word: w.word, dim: w.dim, exact: marked ? w.marked === typed : w.key === q }))
    .sort((a, b) => Number(b.exact) - Number(a.exact));
  return hits.filter((h, i) => hits.findIndex(x => x.dim === h.dim) === i);
}
