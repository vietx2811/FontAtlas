import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '../../../i18n';
import { useUiStore } from '../../../store/ui';
import { PersonaBarChips } from '../PersonaBarChips';

afterEach(() => { cleanup(); setLocale('vi'); });
describe('chip tính cách đang lọc, ngay trên thanh', () => {
  it('"Sincerity · Cao ×"; × thì bỏ đúng chiều đó', () => {
    useUiStore.setState({ filters: { personality: ['sincerity', 'ruggedness'] } });
    render(<PersonaBarChips />);
    expect(screen.getByTestId('persona-chip-sincerity').textContent).toBe('Sincerity · Cao×');
    fireEvent.click(screen.getByRole('button', { name: /Sincerity/ }));
    expect(useUiStore.getState().filters.personality).toEqual(['ruggedness']);
  });
  it('EN; không lọc thì không có gì', () => {
    setLocale('en');
    useUiStore.setState({ filters: {} });
    const { container } = render(<PersonaBarChips />);
    expect(container.innerHTML).toBe('');
  });
});
