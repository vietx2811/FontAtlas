import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '../../../api';
import type { FaceRowDto } from '../../../bindings';
import { studioMetric } from '../../detail/tabs/measurements';
import { TOOLTIP_DELAY_MS } from '../../ui/Tooltip';
import { ZoneMeta } from '../ZoneMeta';

vi.mock('../DetailStrip', () => ({ useStripFaces: () => ({ a: { metrics: { x_height_em: { value: 0.535, unit: 'em' }, contrast: { value: 3.5, unit: 'ratio' } } } }) }));
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('số đo ở Studio', () => {
  it('x-height theo % em (giữ số em gốc), contrast và contrast H dạng 1:N, trục khác giữ đơn vị', () => {
    expect(studioMetric('x_height_em', 0.535, 'em')).toMatchObject({ value: '54%', unit: '' });
    expect(studioMetric('x_height_em', 0.535, 'em').raw).toMatch(/^0[.,]535 em$/);
    expect(studioMetric('contrast', 3.5, 'ratio').value).toMatch(/^1:3[.,]5$/);
    expect(studioMetric('contrast_h', 2, 'ratio').value).toMatch(/^1:2([.,]0)?$/);
    expect(studioMetric('cap_height_em', 0.7, 'em')).toMatchObject({ value: '70%', unit: '' });
    expect(studioMetric('cap_height_em', 0.7, 'em').raw).toMatch(/^0[.,]7(00)? em$/);
    expect(studioMetric('aperture', 6.8, 'deg')).toMatchObject({ unit: '°', raw: null });
  });

  it('ô số đo trên trang: 54% và 1:3,5; tooltip x-height có số em gốc', () => {
    vi.useFakeTimers();
    render(<ZoneMeta api={{} as Api} row={{} as FaceRowDto} />);
    const [x, c] = [...screen.getByTestId('zone-metrics').querySelectorAll('b')];
    expect(x.textContent).toBe('54%');
    expect(c.textContent).toMatch(/^1:3[.,]5$/);
    fireEvent.pointerEnter(x.parentElement!);
    act(() => { vi.advanceTimersByTime(TOOLTIP_DELAY_MS + 50); });
    expect(screen.getByRole('tooltip').textContent).toMatch(/0[.,]535 em/);
  });
});
