import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Api } from '../../../api';
import { DetailStrip } from '../DetailStrip';

afterEach(cleanup);

describe('dải chi tiết khi vai chưa đặt font', () => {
  it('cột "Đang dùng" là "—" có nhãn "Chưa đặt font", không ghi là không đo được', () => {
    render(<DetailStrip api={{} as Api} inUse={null} trial={null} faces={{ a: null, b: null, loading: false, aLoading: false, bLoading: false }} collapsed={false} onToggle={() => {}} />);
    const table = screen.getByTestId('strip-metrics');
    expect(table.querySelectorAll('tbody td [aria-label="Chưa đặt font"]').length).toBe(table.querySelectorAll('tbody tr').length);
    expect(table.textContent).not.toContain('Không đo được');
  });
});
