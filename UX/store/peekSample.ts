// Chữ mẫu của tab Preview (Aa) trong sidepeek: mặc định tiếng Anh, chọn bộ ngôn ngữ hoặc tự gõ; nhớ lần chọn gần nhất.
// Tách khỏi chữ mẫu của lưới (`ui.sample`): đổi ở đây không đụng lưới.
import { create } from 'zustand';
import { SAMPLE_SETS, sampleSetById, type SampleSet, type SampleSetId } from '../i18n/sampleSets';

export const PEEK_KEY = 'fa.peekSample';
type Saved = { setId: SampleSetId; line: string | null; para: string | null };
const DEFAULT: Saved = { setId: 'en', line: null, para: null };

function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(PEEK_KEY) ?? 'null') as Partial<Saved> | null;
    if (!raw) return DEFAULT;
    return { setId: sampleSetById(raw.setId)?.id ?? 'en', line: typeof raw.line === 'string' ? raw.line : null, para: typeof raw.para === 'string' ? raw.para : null };
  } catch { return DEFAULT; }
}
const save = (s: Saved): void => { try { if (s.setId === 'en' && s.line === null && s.para === null) localStorage.removeItem(PEEK_KEY); else localStorage.setItem(PEEK_KEY, JSON.stringify(s)); } catch { /* chỉ giữ trong phiên */ } };

type State = Saved & { setSet(id: SampleSetId): void; setLine(v: string): void; setPara(v: string): void; reset(): void };
export const usePeekSample = create<State>()((set, get) => {
  const commit = (next: Saved) => { save(next); set(next); };
  return {
    ...load(),
    // Đổi bộ thì bỏ phần tự gõ: chữ gõ thuộc bộ cũ.
    setSet: id => commit({ setId: id, line: null, para: null }),
    setLine: v => commit({ setId: get().setId, line: v, para: get().para }),
    setPara: v => commit({ setId: get().setId, line: get().line, para: v }),
    // "Khôi phục mẫu": bỏ chữ tự gõ, giữ bộ đang chọn.
    reset: () => commit({ setId: get().setId, line: null, para: null }),
  };
});
export const resetPeekSample = (): void => { try { localStorage.removeItem(PEEK_KEY); } catch { /* */ } usePeekSample.setState({ ...DEFAULT }); };

export const peekSet = (id: SampleSetId): SampleSet => sampleSetById(id) ?? SAMPLE_SETS[0];
