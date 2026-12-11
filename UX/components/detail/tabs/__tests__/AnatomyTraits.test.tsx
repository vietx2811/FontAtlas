import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../../api/mock';
import type { Api, AxisReadingDto, FaceDetailDto } from '../../../../api';
import type { FaceAnatomyDto } from '../../../../api/anatomyTypes';
import { AnatomyTab } from '../AnatomyTab';

const T = (traitId: string, code: string | null, state: FaceAnatomyDto['traits'][number]['state'] = 'measured', beta = false) => ({ traitId, code, state, beta });
const ax = (key: string, value: number | string | null, extra: Partial<AxisReadingDto> = {}): AxisReadingDto => ({ key, value, rawValue: typeof value === 'number' ? value : null, unit: key.endsWith('_em') ? 'em' : 'ratio', quality: 'measured', reason: null, method: null, percentile: null, ...extra });

async function mount(r: FaceAnatomyDto | Error | null, axes?: AxisReadingDto[]) {
  const mock = createMockApi();
  const row = (await mock.queryFaces({})).items[0];
  const d: FaceDetailDto = await mock.getFace({ hashHex: row.hashHex, faceIndex: row.faceIndex }, 'vi');
  if (axes) d.axes = axes;
  const faceAnatomy = vi.fn(async () => { if (r instanceof Error || r === null) throw r ?? new Error('x'); return r; });
  const api = { faceAnatomy } as unknown as Api;
  const view = render(<AnatomyTab detail={d} family="X" api={api} />);
  fireEvent.click(screen.getByTestId('anat-showall')); // sáu số chính hiện sẵn; mở "Xem tất cả" để thấy mọi nhóm
  return { ...view, faceAnatomy };
}
const groupIds = () => screen.getAllByTestId(/^group-(?!note)/).map(g => g.getAttribute('data-group'));

describe('Anatomy tab groups', () => {
  it('has named groups, each a grid, in the agreed order (empty groups are not shown)', async () => {
    await mount({ measuring: false, traits: [T('a_storey', 'double'), T('apex_a', 'flat'), T('zero_style', 'slashed')] }, [ax('x_height_em', .5), ax('stem', .1), ax('counter', .3)]);
    await screen.findByTestId('trait-a_storey');
    expect(groupIds()).toEqual(['proportions', 'stroke', 'counters', 'structure', 'apexes', 'figures']);
    for (const g of screen.getAllByTestId(/^group-(?!note)/)) expect(g.querySelector('ul.fa-group-grid, ul.fa-group-table')).not.toBeNull();
    expect(screen.getByTestId('group-proportions').querySelectorAll('[data-testid="axis-row"]')).toHaveLength(1);
  });
  it('puts numeric cells and shape cells of one group in the same grid', async () => {
    await mount({ measuring: false, traits: [T('q_tail', 'outside'), T('m_legs', 'vertical')] }, [ax('x_height_em', .5)]);
    const g = await screen.findByTestId('group-structure');
    expect(within(g).getByTestId('trait-q_tail').closest('ul')).toBe(within(g).getByTestId('trait-m_legs').closest('ul'));
  });
  it('shows a/g storeys from ONE source: anatomy2 when the face has it, the old measurement otherwise', async () => {
    const old = [{ ...ax('a_storeys', 1), value: '1' }, { ...ax('g_storeys', 2), value: '2' }];
    await mount({ measuring: false, traits: [T('a_storey', 'double'), T('g_storey', null, 'pending')] }, old);
    await screen.findByTestId('trait-a_storey');
    expect(screen.queryAllByTestId('axis-row').filter(r => r.getAttribute('data-axis') === 'a_storeys')).toHaveLength(0); // anatomy2 có → ẩn số đo cũ
    expect(screen.queryAllByTestId('axis-row').some(r => r.getAttribute('data-axis') === 'g_storeys')).toBe(false); // g chưa có anatomy2 → số đo cũ, nhưng vẽ cùng glyph + thuật ngữ như ô hình dạng
    const g = screen.getAllByTestId('trait-g_storey'); // đúng MỘT ô (không thêm ô chờ trùng)
    expect(g).toHaveLength(1);
    expect(g[0]).toHaveAttribute('data-code', 'double'); expect(g[0].querySelector('svg')).not.toBeNull();
  });
  it('shows the old a/g value as a glyph cell when the face has no anatomy2 at all (call failed)', async () => {
    await mount(null, [{ ...ax('a_storeys', 1), value: '1' }]);
    const c = await screen.findByTestId('trait-a_storey');
    expect(c).toHaveAttribute('data-code', 'single');
    expect(screen.queryAllByTestId('axis-row')).toHaveLength(0);
    expect(screen.queryByTestId('traits-measuring')).toBeNull();
  });
  it('shape cells: glyph + EN term, beta "!" only on measured, unreadable / N/A grey with a note', async () => {
    await mount({ measuring: false, traits: [T('q_tail', 'outside', 'measured', true), T('m_legs', 'vertical'), T('dot_shape', null, 'unreadable'), T('cap_i_bars', null, 'not_applicable')] }, []);
    const beta = await screen.findByTestId('trait-q_tail');
    expect(within(beta).getByTestId('trait-code').textContent).toMatch(/outside/i);
    expect(beta.querySelector('.fa-note')).not.toBeNull();
    expect(screen.getByTestId('trait-m_legs').querySelector('.fa-note')).toBeNull();
    for (const id of ['dot_shape', 'cap_i_bars']) { const c = screen.getByTestId(`trait-${id}`); expect(c.querySelector('.fa-note')).not.toBeNull(); expect(c.querySelector('svg')).toBeNull(); }
  });
  it('measuring: one spinner line + pulsing skeleton cells, no repeated "waiting" text', async () => {
    const { container } = await mount({ measuring: true, traits: [T('apex_a', null, 'pending'), T('apex_m', null, 'pending'), T('zero_style', null, 'pending')] }, [ax('x_height_em', .5)]);
    const w = await screen.findByTestId('traits-measuring');
    expect(w).toHaveAttribute('role', 'status');
    expect(w.querySelector('.fa-groups-spin')).not.toBeNull();
    const cells = container.querySelectorAll('.fa-trait-skel');
    expect(cells.length).toBeGreaterThanOrEqual(3); // 02: face chưa đo → mọi ô của các nhóm là skeleton
    for (const c of cells) expect(c.querySelectorAll('.fa-skel').length).toBe(2);
    expect(container.textContent).not.toMatch(/Chờ đo|Waiting/);
    expect([...cells].map(c => (c as HTMLElement).style.getPropertyValue('--k'))).toContain('1'); // lệch nhịp theo ô
  });
});
