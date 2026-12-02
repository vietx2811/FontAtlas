import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LicenseMark } from '../LicenseMark';
import { licenseKind } from '../licenseKind';

describe('licenseKind', () => {
  it('nhận giấy phép mở, giấy phép cần xem lại và không rõ', () => {
    expect(licenseKind('This Font Software is licensed under the SIL Open Font License, Version 1.1.')).toBe('open');
    expect(licenseKind('Licensed under the Apache License, Version 2.0')).toBe('open');
    expect(licenseKind('Copyright (c) Foundry. Desktop use only; web embedding requires a separate license.')).toBe('review');
    expect(licenseKind('')).toBe('unknown');
    expect(licenseKind(null)).toBe('unknown');
    expect(licenseKind('   ')).toBe('unknown');
  });
});

describe('LicenseMark', () => {
  it('giấy phép mở: khiên không có dấu "!"; tooltip/aria nêu nội dung', () => {
    render(<LicenseMark license="SIL Open Font License 1.1" />);
    const m = screen.getByTestId('license-mark');
    expect(m.dataset.kind).toBe('open');
    expect(m.getAttribute('aria-label')).toMatch(/SIL Open Font License 1\.1/);
    expect(m.querySelector('.fa-lic-bang')).toBeNull();
    expect(m.tabIndex).toBe(0);
  });
  it('cần xem lại hoặc không rõ: có dấu "!" và lý do trong aria-label', () => {
    const { rerender } = render(<LicenseMark license="Desktop use only" />);
    expect(screen.getByTestId('license-mark').dataset.kind).toBe('review');
    expect(screen.getByTestId('license-mark').querySelector('.fa-lic-bang')).not.toBeNull();
    rerender(<LicenseMark license={null} />);
    expect(screen.getByTestId('license-mark').dataset.kind).toBe('unknown');
    expect(screen.getByTestId('license-mark').getAttribute('aria-label')).toMatch(/không ghi giấy phép/);
  });
});
