import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_SETS } from '../../../i18n/sampleSets';
import { ScriptNote, SomeStylesNote } from '../ScriptNote';

// Font "Cover" chỉ có a-z; mọi ký tự khác rơi về dự phòng.
function stubCanvas(): void {
  let font = '';
  const ctx = { set font(v: string) { font = v; }, measureText: (ch: string) => ({ width: font.includes('"Cover"') && /[a-z]/.test(ch) ? 7 : font.includes('monospace') ? 10 : 12 }) };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
}
const ru = SAMPLE_SETS.find(s => s.id === 'ru')!;
const ar = SAMPLE_SETS.find(s => s.id === 'ar')!;

describe('ScriptNote', () => {
  it('image cards (no DOM font) use BE scripts: missing script → "!"; covered or unknown → nothing', () => {
    const { rerender } = render(<ScriptNote text={ru.line} family={null} scripts={['Latn']} />);
    expect(screen.getByTestId('sample-missing-note').textContent).toBe('!');
    rerender(<ScriptNote text={ru.line} family={null} scripts={['Latn', 'Cyrl']} />);
    expect(screen.queryByTestId('sample-missing-note')).toBeNull();
    rerender(<ScriptNote text={ru.line} family={null} />);
    expect(screen.queryByTestId('sample-missing-note')).toBeNull();
  });
  afterEach(() => vi.restoreAllMocks());
  it('shows a grey "!" with the language name when the font lacks the sample script', () => {
    stubCanvas();
    render(<ScriptNote text={ru.line} family="Cover" />);
    const n = screen.getByTestId('sample-missing-note');
    expect(n.textContent).toBe('!');
    expect(n.getAttribute('aria-label')).toBe('Font này thiếu ký tự của chữ mẫu Kirin (Nga)');
  });
  it('names Arabic with its direction', () => {
    stubCanvas();
    render(<ScriptNote text={ar.para} family="Cover" />);
    expect(screen.getByTestId('sample-missing-note').getAttribute('aria-label')).toContain('Ả Rập');
  });
  it('shows nothing for a font that covers it, for English/Vietnamese samples, user-typed text or no font', () => {
    stubCanvas();
    render(<>
      <ScriptNote text="abc xyz" family="Cover" />
      <ScriptNote text={SAMPLE_SETS[0].line} family="Cover" />
      <ScriptNote text={SAMPLE_SETS[1].line} family="Cover" />
      <ScriptNote text="Привет" family="Cover" />
      <ScriptNote text={ru.line} family={null} />
    </>);
    expect(screen.queryByTestId('sample-missing-note')).toBeNull();
  });
});

describe('SomeStylesNote (thẻ họ)', () => {
  it('chữ mẫu Cyrillic: chỉ một số kiểu có → "!" xám; mọi kiểu có hoặc không kiểu nào có hoặc chưa đo → không báo', () => {
    const { rerender } = render(<SomeStylesNote text={ru.line} scripts={['Latn']} scriptsSome={['Cyrl']} />);
    expect(screen.getByTestId('sample-some-note').textContent).toBe('!');
    rerender(<SomeStylesNote text={ru.line} scripts={['Latn', 'Cyrl']} scriptsSome={['Cyrl']} />);
    expect(screen.queryByTestId('sample-some-note')).toBeNull();
    rerender(<SomeStylesNote text={ru.line} scripts={['Latn']} scriptsSome={[]} />);
    expect(screen.queryByTestId('sample-some-note')).toBeNull();
    rerender(<SomeStylesNote text={ru.line} />);
    expect(screen.queryByTestId('sample-some-note')).toBeNull();
  });
});
