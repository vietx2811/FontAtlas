import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TermCard } from '../terms';

const body = (term: string) => render(<TermCard term={term} />).container.querySelector('.fa-term-gloss')!.textContent;

describe('TermCard body', () => {
  it('does not repeat the term name already shown as the title', () => {
    expect(body('sub.humanist')).toBe('Nét theo bút viết tay, tương phản nhẹ (Gill Sans, Optima).');
  });
  it('keeps a gloss that opens with something else', () => {
    expect(body('class.serif')).toMatch(/^Có chân: /);
  });
  it('describes Grotesque with its period', () => {
    expect(body('sub.grotesque')).toBe('Sans cuối thế kỷ 19–đầu 20, nét hơi tương phản (vd Akzidenz).');
  });
});
