import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { SAMPLE_PRESETS } from '../../../i18n/sample';
import { useUiStore } from '../../../store/ui';
import { SAMPLE_SETS } from '../../../i18n/sampleSets';
import { SAMPLE_KEY, SAMPLE_SET_KEY, SampleComposer } from '../SampleComposer';

const initial = useUiStore.getState();
const openPop = () => fireEvent.click(screen.getByTestId('sample-open'));
const textbox = () => screen.getByRole('textbox', { name: 'Chữ mẫu' }) as HTMLInputElement;

describe('SampleComposer', () => {
  beforeEach(() => { localStorage.clear(); useUiStore.setState(initial, true); });

  it('is one "Aa" button until opened; opening focuses the text field with the default sample and size 42', () => {
    render(<SampleComposer />);
    expect(screen.getByTestId('sample-open').textContent).toBe('Aa');
    expect(screen.queryByTestId('sample-pop')).toBeNull();
    openPop();
    expect(textbox().value).toBe('Chữ Việt đẹp — Ấn tượng');
    expect(document.activeElement).toBe(textbox());
    expect((screen.getByRole('slider', { name: 'Cỡ chữ mẫu' }) as HTMLInputElement).value).toBe('42');
  });

  it('typing updates the store at once and is remembered; the default is not stored', () => {
    render(<SampleComposer />); openPop();
    fireEvent.change(textbox(), { target: { value: 'Bún chả' } });
    expect(useUiStore.getState().sample).toBe('Bún chả');
    expect(localStorage.getItem(SAMPLE_KEY)).toBe('Bún chả');
    fireEvent.click(screen.getByTestId('sample-default'));
    expect(localStorage.getItem(SAMPLE_KEY)).toBeNull();
  });

  it('a remembered sample comes back on the next start', () => {
    localStorage.setItem(SAMPLE_KEY, 'Phiên trước');
    render(<SampleComposer />);
    expect(useUiStore.getState().sample).toBe('Phiên trước');
  });

  it('presets replace the sample and show which one is chosen', () => {
    render(<SampleComposer />); openPop();
    for (const p of SAMPLE_PRESETS) {
      fireEvent.click(screen.getByTestId(`sample-${p.id}`));
      expect(useUiStore.getState().sample).toBe(p.text);
      expect(screen.getByTestId(`sample-${p.id}`).getAttribute('aria-pressed')).toBe('true');
    }
  });

  it('slider spans 18–72 and writes the size', () => {
    render(<SampleComposer />); openPop();
    const r = screen.getByRole('slider', { name: 'Cỡ chữ mẫu' }) as HTMLInputElement;
    expect([r.min, r.max]).toEqual(['18', '72']);
    fireEvent.change(r, { target: { value: '50' } });
    expect(useUiStore.getState().sampleSize).toBe(50);
    expect(screen.getByTestId('sample-open').dataset.size).toBe('50');
  });

  it('Esc closes and returns focus to the button; a click outside closes', () => {
    render(<><SampleComposer /><p>outside</p></>); openPop();
    fireEvent.keyDown(textbox(), { key: 'Escape' });
    expect(screen.queryByTestId('sample-pop')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('sample-open'));
    openPop();
    act(() => { fireEvent.pointerDown(screen.getByText('outside')); });
    expect(screen.queryByTestId('sample-pop')).toBeNull();
  });

  it('the language dropdown lists all 12 sample sets and switches the sample to that set', () => {
    render(<SampleComposer />);
    const sel = screen.getByTestId('sample-lang') as HTMLSelectElement;
    expect(sel.getAttribute('aria-label')).toBe('Ngôn ngữ chữ mẫu');
    expect(sel.options.length).toBe(12);
    for (const set of SAMPLE_SETS) {
      fireEvent.change(sel, { target: { value: set.id } });
      expect(useUiStore.getState().sample).toBe(set.line);
      expect(sel.value).toBe(set.id);
    }
  });

  it('Arabic shows right-to-left; the specimen line and paragraph buttons fill the field', () => {
    render(<SampleComposer />);
    fireEvent.change(screen.getByTestId('sample-lang'), { target: { value: 'ar' } });
    openPop();
    const ar = SAMPLE_SETS.find(s => s.id === 'ar')!;
    expect(textbox().getAttribute('dir')).toBe('auto');
    expect(screen.getByTestId('sample-set-line').querySelector('small')!.getAttribute('dir')).toBe('rtl');
    fireEvent.click(screen.getByTestId('sample-set-para'));
    expect(useUiStore.getState().sample).toBe(ar.para);
    expect(screen.getByTestId('sample-set-para').getAttribute('aria-pressed')).toBe('true');
  });

  it('remembers the last language choice and shows it next time', () => {
    const { unmount } = render(<SampleComposer />);
    fireEvent.change(screen.getByTestId('sample-lang'), { target: { value: 'ko' } });
    expect(localStorage.getItem(SAMPLE_SET_KEY)).toBe('ko');
    unmount();
    useUiStore.setState({ sample: 'chữ tự gõ' });
    render(<SampleComposer />);
    expect((screen.getByTestId('sample-lang') as HTMLSelectElement).value).toBe('ko');
  });

  it('the bar stays expanded while the popover is open', () => {
    const { container } = render(<SampleComposer />);
    const bar = container.querySelector('.fa-composer-bar')!;
    expect(bar.hasAttribute('data-open')).toBe(false);
    openPop();
    expect(bar.hasAttribute('data-open')).toBe(true);
  });
});
