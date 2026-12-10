import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as glyphs from '../../../../features/library-grid/missingGlyphs';
import { SAMPLE_SETS } from '../../../../i18n/sampleSets';
import { setLocale } from '../../../../i18n';
import { useUiStore } from '../../../../store/ui';
import { PEEK_KEY, resetPeekSample, usePeekSample } from '../../../../store/peekSample';
import { SpecimenTab, WATERFALL_SIZES } from '../SpecimenTab';

const css = { fontFamily: 'X', fontWeight: 700, fontStyle: 'italic' } as const;
const big = () => screen.getByTestId('specimen-big') as HTMLTextAreaElement;
const para = () => screen.getByTestId('specimen-para') as HTMLTextAreaElement;
const en = SAMPLE_SETS.find(s => s.id === 'en')!;
const pick = (id: string) => fireEvent.change(screen.getByTestId('peek-lang'), { target: { value: id } });

beforeEach(() => { setLocale('vi'); localStorage.clear(); resetPeekSample(); });

describe('SpecimenTab (Preview tab of the side peek)', () => {
  it('defaults to the English sample, whatever the UI language or the grid sample', () => {
    useUiStore.setState({ sample: 'Bún chả' });
    render(<SpecimenTab css={css} />);
    expect(big().value).toBe(en.line);
    expect(para().value).toBe(en.para);
    expect((screen.getByTestId('peek-lang') as HTMLSelectElement).value).toBe('en');
    expect(useUiStore.getState().sample).toBe('Bún chả'); // không đụng chữ mẫu của lưới
  });

  it('lists every sample set and shows the waterfall with the current line', () => {
    render(<SpecimenTab css={css} />);
    expect([...(screen.getByTestId('peek-lang') as HTMLSelectElement).options].map(o => o.value)).toEqual(SAMPLE_SETS.map(s => s.id));
    const rows = screen.getAllByTestId('waterfall-row');
    expect(rows.map(r => r.getAttribute('data-size'))).toEqual(WATERFALL_SIZES.map(String));
    expect(rows[0].textContent).toContain(en.line);
  });

  it('picking a language swaps in that set (line, paragraph, lang) and remembers the choice', () => {
    const { unmount } = render(<SpecimenTab css={css} />);
    pick('vi');
    const vi = SAMPLE_SETS.find(s => s.id === 'vi')!;
    expect(big().value).toBe(vi.line);
    expect(para().value).toBe(vi.para);
    expect(big().lang).toBe('vi');
    unmount();
    usePeekSample.setState({ setId: 'en', line: null, para: null }); // mô phỏng mở lại app: đọc từ localStorage
    usePeekSample.setState(JSON.parse(localStorage.getItem(PEEK_KEY)!));
    render(<SpecimenTab css={css} />);
    expect(big().value).toBe(vi.line);
  });

  it('lets the user type their own text, and Reset sample brings the set back', () => {
    render(<SpecimenTab css={css} />);
    const reset = screen.getByTestId('peek-reset') as HTMLButtonElement;
    expect(reset.disabled).toBe(true);
    fireEvent.change(big(), { target: { value: 'Bún chả Hà Nội' } });
    expect(big().value).toBe('Bún chả Hà Nội');
    expect(screen.getAllByTestId('waterfall-row')[0].textContent).toContain('Bún chả Hà Nội');
    expect(reset.disabled).toBe(false);
    expect(localStorage.getItem(PEEK_KEY)).toContain('Bún chả Hà Nội');
    fireEvent.change(para(), { target: { value: 'my paragraph' } });
    expect(para().value).toBe('my paragraph');
    fireEvent.click(reset);
    expect(big().value).toBe(en.line);
    expect(para().value).toBe(en.para);
    expect(reset.disabled).toBe(true);
    expect(localStorage.getItem(PEEK_KEY)).toBeNull();
  });

  it('switching language drops text typed for the old set', () => {
    render(<SpecimenTab css={css} />);
    fireEvent.change(big(), { target: { value: 'abc' } });
    pick('ru');
    expect(big().value).toBe(SAMPLE_SETS.find(s => s.id === 'ru')!.line);
  });

  it('Arabic and Hebrew read right to left (dir=auto on every block)', () => {
    render(<SpecimenTab css={css} />);
    pick('ar');
    expect(big().dir).toBe('auto');
    expect(para().dir).toBe('auto');
    expect(big().lang).toBe('ar');
    expect(/[؀-ۿ]/.test(big().value)).toBe(true);
    expect(screen.getAllByTestId('waterfall-row')[0].closest('.fa-waterfall')!.getAttribute('dir')).toBe('auto');
  });

  it('applies the chosen style to every block', () => {
    render(<SpecimenTab css={css} />);
    for (const id of ['specimen-big', 'specimen-para']) {
      const el = screen.getByTestId(id);
      expect([el.style.fontWeight, el.style.fontStyle]).toEqual(['700', 'italic']);
    }
  });

  it('keeps the frame the same whichever set is shown (fixed-height fields, no layout jump)', () => {
    render(<SpecimenTab css={css} />);
    const before = [big().rows, para().rows];
    pick('th');
    expect([big().rows, para().rows]).toEqual(before);
    act(() => usePeekSample.getState().setSet('zh'));
    expect([big().rows, para().rows]).toEqual(before);
  });

  it('shows the grey "!" with a tooltip when the face does not cover the sample, and not when it does', () => {
    const spy = vi.spyOn(glyphs, 'countMissing').mockReturnValue(0);
    const { rerender } = render(<SpecimenTab css={css} family="X" />);
    expect(screen.queryByTestId('peek-missing-note')).toBeNull();
    spy.mockReturnValue(3);
    pick('th');
    rerender(<SpecimenTab css={css} family="X" />);
    const note = screen.getByTestId('peek-missing-note');
    expect(note.getAttribute('aria-label')).toBe('Font này thiếu ký tự của chữ mẫu Thái');
    spy.mockRestore();
  });

  it('has Vietnamese and English strings for the new controls', () => {
    render(<SpecimenTab css={css} />);
    expect(screen.getByTestId('peek-reset').textContent).toBe('Khôi phục mẫu');
    setLocale('en');
    render(<SpecimenTab css={css} />);
    expect(screen.getAllByTestId('peek-reset').at(-1)!.textContent).toBe('Reset sample');
  });
});
