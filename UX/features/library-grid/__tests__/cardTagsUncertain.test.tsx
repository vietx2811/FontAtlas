import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CardTagChips, cardTags } from '../cardParts';

const card = (cls: string | null, category: string | null = null) => ({ tagIds: [1], class: cls, category });
const labels = (cls: string | null, category?: string | null) => cardTags(card(cls, category), new Map([[1, 'brand']]), new Set()).map(x => x.label);

describe('chip class trên thẻ', () => {
  it('class không chắc hoặc chưa phân loại thì không có chip class', () => {
    expect(labels('uncertain')).toEqual(['brand']);
    expect(labels('unclassified', 'serif')).toEqual(['brand']);
  });
  it('class đã biết vẫn có chip', () => {
    expect(labels('serif')).toEqual(['brand', 'Serif']);
    expect(labels(null, 'display')).toEqual(['brand', 'Display']);
  });
});

describe('chip class "có lẽ" (likely)', () => {
  const tags = (likely?: string | null) => cardTags({ ...card('uncertain'), likely }, new Map([[1, 'brand']]), new Set());
  it('uncertain + likely → chip lớp kèm cờ likely; không có likely → không chip class', () => {
    expect(tags('serif').map(x => [x.label, !!x.likely])).toEqual([['brand', false], ['Serif', true]]);
    expect(tags(null).map(x => x.label)).toEqual(['brand']);
  });
  it('class đã chắc thì bỏ qua likely', () => {
    expect(cardTags({ ...card('sans'), likely: 'serif' }, new Map(), new Set()).map(x => [x.label, !!x.likely])).toEqual([['Sans', false]]);
  });
});

describe('CardTagChips: likely', () => {
  it('chip lớp "có lẽ" có dấu ? xám và tooltip "Có lẽ là …" (không phần trăm)', () => {
    render(<CardTagChips tags={[{ label: 'Serif', hot: false, isClass: true, likely: true }]} />);
    const chip = screen.getByTestId('card-tag');
    expect(chip.textContent).toBe('Serif ?');
    expect(chip.getAttribute('data-likely')).toBe('true');
    expect(chip.textContent).not.toContain('%');
  });
});
