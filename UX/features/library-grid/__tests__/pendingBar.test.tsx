import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PENDING_AFTER_MS, PendingBar, useLate } from '../PendingBar';

function Probe({ on }: { on: boolean }): React.JSX.Element { return <PendingBar on={useLate(on)} />; }

describe('thanh đang tìm', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('chỉ hiện khi chờ quá ngưỡng, tắt ngay khi có kết quả', () => {
    const r = render(<Probe on />);
    act(() => { vi.advanceTimersByTime(PENDING_AFTER_MS - 1); });
    expect(screen.queryByRole('progressbar')).toBeNull();
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.getByRole('progressbar')).toBeTruthy();
    r.rerender(<Probe on={false} />);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});
