import { render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Api } from '../../../../api';
import type { FaceAnatomyDto } from '../../../../api/anatomyTypes';
import { AnatomyTraits } from '../AnatomyTraits';

const face = { hashHex: 'ab', faceIndex: 0 };
const api = (r: FaceAnatomyDto | Error): Api => ({ faceAnatomy: vi.fn(async () => { if (r instanceof Error) throw r; return r; }) }) as unknown as Api;
const T = (traitId: string, code: string | null, state: FaceAnatomyDto['traits'][number]['state'] = 'measured', beta = false) => ({ traitId, code, state, beta });

describe('AnatomyTraits', () => {
  it('shows one cell per measured trait with the English term as the short label', async () => {
    render(<AnatomyTraits api={api({ measuring: false, traits: [T('a_storey', 'double'), T('zero_style', 'slashed')] })} face={face} />);
    const cell = await screen.findByTestId('trait-a_storey');
    expect(cell).toHaveAttribute('data-state', 'measured');
    expect(within(cell).getByTestId('trait-code').textContent).toMatch(/double/i);
    expect(screen.getByTestId('trait-zero_style')).toHaveAttribute('data-code', 'slashed');
  });
  it('marks beta traits with the grey note-mark', async () => {
    render(<AnatomyTraits api={api({ measuring: false, traits: [T('q_tail', 'outside', 'measured', true), T('m_legs', 'vertical')] })} face={face} />);
    const beta = await screen.findByTestId('trait-q_tail');
    expect(beta.querySelector('.fa-note')).not.toBeNull();
    expect(screen.getByTestId('trait-m_legs').querySelector('.fa-note')).toBeNull();
  });
  it('renders unreadable and not-applicable as grey cells with a note, not as an empty glyph', async () => {
    render(<AnatomyTraits api={api({ measuring: false, traits: [T('g_storey', null, 'unreadable'), T('one_flag', null, 'not_applicable')] })} face={face} />);
    const u = await screen.findByTestId('trait-g_storey');
    expect(u).toHaveAttribute('data-state', 'unreadable');
    expect(u.querySelector('.fa-note')).not.toBeNull();
    expect(screen.getByTestId('trait-one_flag')).toHaveAttribute('data-state', 'not_applicable');
  });
  it('shows a re-measuring state with a spinner while the face is not measured yet, not an empty section', async () => {
    render(<AnatomyTraits api={api({ measuring: true, traits: [T('a_storey', null, 'pending')] })} face={face} />);
    const w = await screen.findByTestId('traits-measuring');
    expect(w).toHaveAttribute('role', 'status');
    expect(w.querySelector('.fa-traits-spin')).not.toBeNull();
    expect(screen.getByTestId('trait-a_storey')).toHaveAttribute('data-state', 'pending');
  });
  it('asks again for another face', async () => {
    const a = api({ measuring: false, traits: [T('a_storey', 'single')] });
    const { rerender } = render(<AnatomyTraits api={a} face={face} />);
    await screen.findByTestId('trait-a_storey');
    rerender(<AnatomyTraits api={a} face={{ hashHex: 'cd', faceIndex: 1 }} />);
    await waitFor(() => expect(a.faceAnatomy).toHaveBeenCalledTimes(2));
  });
  it('renders nothing when the backend call fails (no fake data)', async () => {
    const { container } = render(<AnatomyTraits api={api(new Error('x'))} face={face} />);
    await waitFor(() => expect(container.querySelector('[data-testid="anat-traits"]')).toBeNull());
  });
});
