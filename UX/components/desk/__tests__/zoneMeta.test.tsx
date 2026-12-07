import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Api } from '../../../api';
import type { FaceRowDto } from '../../../bindings';
import { ZoneMeta } from '../ZoneMeta';

vi.mock('../DetailStrip', () => ({ useStripFaces: () => ({ a: { metrics: { contrast: { value: 3.5, unit: 'ratio' } } } }) }));

describe('ZoneMeta', () => {
  it('contrast in dạng 1:N như bộ lọc', () => {
    render(<ZoneMeta api={{} as Api} row={{} as FaceRowDto} />);
    expect(screen.getByTestId('zone-metrics').querySelector('b')!.textContent).toMatch(/^1:3[.,]5$/);
  });
});
