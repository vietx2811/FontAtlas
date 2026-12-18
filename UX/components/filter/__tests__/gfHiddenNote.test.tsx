import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useUiStore } from '../../../store/ui';
import { setLocale } from '../../../i18n';
import { GfHiddenNote, GfTagsPanel } from '../GfTagsPanel';

afterEach(() => setLocale('vi'));

describe('cảnh báo font không phải Google Fonts bị ẩn', () => {
  it('có N: icon "!" xám + số, tooltip nêu rõ (VI)', () => {
    render(<GfHiddenNote n={1234} />);
    const box = screen.getByTestId('gft-hidden');
    expect(box.textContent).toContain('1.234 font khác bị ẩn');
    const mark = box.querySelector('.fa-note')!;
    expect(mark.getAttribute('data-kind')).toBe('warn');
    expect(mark.getAttribute('aria-label')).toBe('Tag này chỉ có ở họ trong danh mục Google Fonts · 1.234 font khác bị ẩn');
  });
  it('EN số ít', () => {
    setLocale('en');
    render(<GfHiddenNote n={1} />);
    expect(screen.getByTestId('gft-hidden').textContent).toContain('1 other font hidden');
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

describe('GfTagsPanel nối số font không có tag', () => {
  const wait = () => act(async () => { await new Promise(r => setTimeout(r, 400)); });
  it('đang lọc tag: hiện số từ backend; bỏ lọc thì ẩn', async () => {
    const api = createMockApi();
    const spy = vi.spyOn(api, 'gfUntaggedCount').mockResolvedValue(37);
    useUiStore.getState().setFilters({ gfTags: ['/Expressive/Calm'] });
    render(<GfTagsPanel api={api} />);
    await wait();
    expect(screen.getByTestId('gft-hidden').textContent).toContain('37');
    act(() => useUiStore.getState().setFilters({}));
    await wait();
    expect(screen.queryByTestId('gft-hidden')).toBeNull();
    expect(spy).toHaveBeenCalled();
  });
});
