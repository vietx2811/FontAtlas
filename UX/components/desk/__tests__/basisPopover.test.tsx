import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BasisPopover } from '../BasisPopover';
import { EMPTY_BASIS, basisCount, type Basis } from '../basis';

const DIMS = [{ dim: 'sincerity', validated: true }, { dim: 'excitement', validated: false }] as const;
function Host({ anchor = { name: 'Playfair Display Bold', role: 'Display' }, onApply = () => {}, onClose = () => {}, dims }: { anchor?: { name: string; role: string } | null; onApply?(): void; onClose?(): void; dims?: typeof DIMS }) {
  const [b, setB] = useState<Basis>(EMPTY_BASIS);
  return <><BasisPopover basis={b} onBasis={setB} roles={{ from: 'Display', to: 'Body' }} anchor={anchor} onApply={onApply} onClose={onClose} personalityDims={dims ? [...dims] : undefined} /><output data-testid="count">{basisCount(b)}</output></>;
}
const pressed = (el: Element) => el.getAttribute('aria-pressed') === 'true';

describe('Cơ sở ghép popover', () => {
  it('shows roles and the anchor font, or says there is none', () => {
    const { unmount } = render(<Host />);
    expect(screen.getByTestId('basis-anchor').textContent).toContain('Playfair Display Bold');
    expect(screen.getByText('Display')).toBeTruthy();
    unmount();
    render(<Host anchor={null} />);
    expect(screen.getByTestId('basis-anchor').textContent).toMatch(/Chưa có font neo/);
  });
  it('keeps the action buttons outside the scrolling body, and labels the class axis Phân loại', () => {
    render(<Host />);
    const pop = screen.getByTestId('basis-pop');
    expect(pop.querySelector('.fa-basis-body')!.contains(screen.getByTestId('basis-apply'))).toBe(false);
    expect(pop.querySelector('.fa-basis-body')!.contains(screen.getByTestId('basis-languages'))).toBe(true);
    expect(screen.getByTestId('basis-axis-class').textContent).toContain('Phân loại');
  });
  it('each axis has the three levels Giống / Vừa / Khác and only one is checked', () => {
    render(<Host />);
    const axis = screen.getByTestId('basis-axis-xheight');
    const radios = axis.querySelectorAll('[role=radio]');
    expect([...radios].map(r => r.textContent)).toEqual(['Giống', 'Vừa', 'Khác']);
    fireEvent.click(radios[2]); fireEvent.click(radios[0]);
    expect([...radios].map(r => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    expect(screen.getByTestId('count').textContent).toBe('1');
  });
  it('personality hidden without model dims; languages multi-select; Đặt lại clears all; Gợi ý lại applies; Esc closes', () => {
    const onApply = vi.fn(), onClose = vi.fn();
    render(<Host onApply={onApply} onClose={onClose} />);
    expect(screen.queryByTestId('basis-personality')).toBeNull();
    const langs = screen.getByTestId('basis-languages').querySelectorAll('button');
    fireEvent.click(langs[1]); fireEvent.click(langs[2]);
    expect([...langs].filter(pressed)).toHaveLength(2);
    expect(screen.getByTestId('count').textContent).toBe('1');
    fireEvent.click(screen.getByTestId('basis-reset'));
    expect(screen.getByTestId('count').textContent).toBe('0');
    fireEvent.click(screen.getByTestId('basis-apply')); expect(onApply).toHaveBeenCalled();
    fireEvent.keyDown(screen.getByTestId('basis-pop'), { key: 'Escape' }); expect(onClose).toHaveBeenCalled();
  });
  it('shows only the dims the model lists; picking one is exclusive and counts as one item', () => {
    render(<Host dims={DIMS} />);
    const chips = [...screen.getByTestId('basis-personality').querySelectorAll('button')];
    expect(chips.map(c => c.textContent)).toEqual(['Sincerity', 'Excitement']);
    fireEvent.click(chips[0]!); fireEvent.click(chips[1]!);
    expect(chips.map(pressed)).toEqual([false, true]);
    expect(screen.getByTestId('count').textContent).toBe('1');
    fireEvent.click(chips[1]!);
    expect(screen.getByTestId('count').textContent).toBe('0');
  });
});
