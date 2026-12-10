import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PENDING_AFTER_MS, useLate } from '../useLate';

function Probe({ on }: { on: boolean }): React.JSX.Element { return <span data-testid="late">{String(useLate(on))}</span>; }

describe('useLate', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('chỉ bật khi chờ quá ngưỡng, tắt ngay khi có kết quả', () => {
    const r = render(<Probe on />);
    act(() => { vi.advanceTimersByTime(PENDING_AFTER_MS - 1); });
    expect(screen.getByTestId('late').textContent).toBe('false');
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.getByTestId('late').textContent).toBe('true');
    r.rerender(<Probe on={false} />);
    expect(screen.getByTestId('late').textContent).toBe('false');
  });
});
