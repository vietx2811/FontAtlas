import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setLocale } from '../../../i18n';
import { useUiStore } from '../../../store/ui';
import { usePersonalityDims } from '../../../store/personality';
import { SearchField } from '../SearchField';

const dims = (['sincerity', 'ruggedness'] as const).map(dim => ({ dim, validated: dim === 'sincerity' }));
beforeEach(() => { useUiStore.setState({ query: '', filters: {} }); usePersonalityDims.setState({ dims }); setLocale('en'); });
afterEach(() => { cleanup(); setLocale('vi'); });
const type = (v: string) => { const i = screen.getByRole('textbox'); fireEvent.focus(i); fireEvent.change(i, { target: { value: v } }); return i; };

describe('gợi ý từ tính cách trong ô tìm', () => {
  it('gõ "honest" → chip "→ Sincerity · Beta"; bấm thì xoá chữ, lọc và sắp theo chiều', async () => {
    render(<SearchField />);
    type('honest');
    const chip = screen.getByTestId('persona-suggest-sincerity');
    expect(chip.textContent).toBe('→ Sincerity · Beta');
    fireEvent.click(chip);
    await waitFor(() => expect(useUiStore.getState().query).toBe(''));
    expect(useUiStore.getState().filters.personality).toEqual(['sincerity']);
    expect(useUiStore.getState().sort).toMatchObject({ by: 'sincerity', desc: true });
    expect(screen.queryByTestId('persona-suggest-sincerity')).toBeNull();
  });
  it('Enter áp dụng khi gõ đúng cả từ; gõ dở thì không', () => {
    render(<SearchField />);
    const i = type('toug');
    fireEvent.keyDown(i, { key: 'Enter' });
    expect(useUiStore.getState().filters.personality).toBeUndefined();
    type('tough');
    fireEvent.keyDown(i, { key: 'Enter' });
    expect(useUiStore.getState().filters.personality).toEqual(['ruggedness']);
  });
  it('ô tìm của nguồn khác (Google Fonts) không gợi ý', () => {
    render(<SearchField source={{ value: '', set: () => {}, placeholder: 'x' }} />);
    type('honest');
    expect(screen.queryByTestId('persona-suggest-sincerity')).toBeNull();
  });
});
