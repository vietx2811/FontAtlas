import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { VerticalTabs } from '../VerticalTabs';

describe('VerticalTabs (khay)', () => {
  it('tablist dọc, tab chọn theo aria-selected, hiện số', () => {
    render(<VerticalTabs tab="smart" onTab={() => {}} counts={{ added: 3, smart: 12 }} />);
    const list = screen.getByRole('tablist');
    expect(list.getAttribute('aria-orientation')).toBe('horizontal');
    expect(screen.getByTestId('tray-tab-smart').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('tray-tab-added').getAttribute('aria-selected')).toBe('false');
    expect(screen.getByTestId('tray-tab-added').textContent).toContain('3');
  });
  it('bấm hoặc ↑↓ chuyển tab', () => {
    const onTab = vi.fn();
    render(<VerticalTabs tab="added" onTab={onTab} counts={{}} />);
    fireEvent.click(screen.getByTestId('tray-tab-smart'));
    expect(onTab).toHaveBeenLastCalledWith('smart');
    fireEvent.keyDown(screen.getByTestId('tray-tab-added'), { key: 'ArrowRight' });
    expect(onTab).toHaveBeenLastCalledWith('smart');
    fireEvent.keyDown(screen.getByTestId('tray-tab-added'), { key: 'ArrowLeft' });
    expect(onTab).toHaveBeenLastCalledWith('smart');
  });
});
