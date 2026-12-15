import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '../../../i18n';
import { GfHiddenNote } from '../GfTagsPanel';

afterEach(() => setLocale('vi'));

describe('cảnh báo font không phải Google Fonts bị ẩn', () => {
  it('có N: icon "!" xám + số, tooltip nêu rõ (VI)', () => {
    render(<GfHiddenNote n={1234} />);
    const box = screen.getByTestId('gft-hidden');
    expect(box.textContent).toContain('1.234');
    const mark = box.querySelector('.fa-note')!;
    expect(mark.getAttribute('data-kind')).toBe('warn');
    expect(mark.getAttribute('aria-label')).toBe('Tag chỉ áp dụng cho font Google Fonts · 1.234 font khác bị ẩn');
  });
  it('EN', () => {
    setLocale('en');
    render(<GfHiddenNote n={5} />);
    expect(screen.getByTestId('gft-hidden').querySelector('.fa-note')?.getAttribute('aria-label')).toBe('Tags only apply to Google Fonts · 5 other fonts are hidden');
  });
  it('N = 0 hoặc chưa biết: ẩn', () => {
    const { rerender } = render(<GfHiddenNote n={0} />);
    expect(screen.queryByTestId('gft-hidden')).toBeNull();
    rerender(<GfHiddenNote n={null} />);
    expect(screen.queryByTestId('gft-hidden')).toBeNull();
  });
});
