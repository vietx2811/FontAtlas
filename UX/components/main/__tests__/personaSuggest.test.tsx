import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setLocale } from '../../../i18n';
import { activeSort, useUiStore } from '../../../store/ui';
import { PersonaEmpty } from '../PersonaEmpty';
import { usePersonalityDims } from '../../../store/personality';
import { SearchField } from '../SearchField';

const dims = (['sincerity', 'ruggedness'] as const).map(dim => ({ dim, validated: dim === 'sincerity' }));
beforeEach(() => { useUiStore.setState({ query: '', filters: {}, sort: { by: 'family', desc: false }, wordSort: null }); usePersonalityDims.setState({ dims }); setLocale('en'); });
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
    expect(activeSort(useUiStore.getState())).toMatchObject({ by: 'sincerity', desc: true, explicit: true });
    expect(useUiStore.getState().sort).toEqual({ by: 'family', desc: false }); // sort đã lưu không đổi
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

describe('sắp xếp tạm theo từ tính cách', () => {
  const apply = () => { render(<SearchField />); fireEvent.keyDown(type('honest'), { key: 'Enter' }); };
  it('bỏ lọc thì về sort cũ; lọc lại bằng tay không tự sắp lại', () => {
    useUiStore.setState({ sort: { by: 'added', desc: true, explicit: true } });
    apply();
    useUiStore.getState().setFilters({});
    expect(activeSort(useUiStore.getState())).toEqual({ by: 'added', desc: true, explicit: true });
    useUiStore.getState().setFilters({ personality: ['sincerity'] });
    expect(activeSort(useUiStore.getState()).by).toBe('added');
  });
  it('người dùng chọn sort khác thì sort tạm mất', () => {
    apply();
    useUiStore.getState().setSortBy('weight');
    expect(activeSort(useUiStore.getState()).by).toBe('weight');
    expect(useUiStore.getState().wordSort).toBeNull();
  });
});

describe('trạng thái trống khi chữ tìm là từ tính cách', () => {
  it('một dòng chip + gợi ý; bấm là lọc', () => {
    useUiStore.setState({ query: 'honest' });
    render(<PersonaEmpty query="honest" fallback={<p>fallback</p>} />);
    const line = screen.getByTestId('persona-empty-sincerity');
    expect(line.textContent).toBe('→ Sincerity · BetaClick or press Enter');
    expect(screen.queryByText('fallback')).toBeNull();
    fireEvent.click(line);
    expect(useUiStore.getState().filters.personality).toEqual(['sincerity']);
    expect(useUiStore.getState().query).toBe('');
  });
  it('chữ thường thì giữ trạng thái trống cũ', () => {
    render(<PersonaEmpty query="helvetica" fallback={<p>fallback</p>} />);
    expect(screen.getByText('fallback')).toBeTruthy();
  });
});
