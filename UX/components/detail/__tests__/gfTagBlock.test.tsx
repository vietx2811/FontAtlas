import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { GfTagBlock } from '../GfTagBlock';

const face = { hashHex: 'ab', faceIndex: 0 };
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const show = async (reply: { exact: boolean; tags: Array<{ path: string; score: number }> } | null) => {
  const api = createMockApi();
  const spy = vi.spyOn(api, 'gfFaceTags').mockResolvedValue(reply);
  render(<GfTagBlock api={api} face={face} />);
  await flush();
  return spy;
};

describe('khối Google Fonts tags ở panel chi tiết', () => {
  it('chỉ hiện nhóm có tag, tên tiếng Anh, bỏ tag dưới 50 điểm; khớp đúng file thì không có "!"', async () => {
    const spy = await show({ exact: true, tags: [{ path: '/Expressive/Calm', score: 90 }, { path: '/Sans/Humanist', score: 70 }, { path: '/Theme/Stencil', score: 20 }] });
    expect(spy).toHaveBeenCalledWith(face);
    const rows = [...document.querySelectorAll('[data-gft-group]')].map(r => r.getAttribute('data-gft-group'));
    expect(rows).toEqual(['feeling', 'style']);
    expect(screen.getByText('Calm')).toBeTruthy();
    expect(screen.queryByText('Stencil')).toBeNull();
    expect(screen.queryByTestId('gft-likely')).toBeNull();
  });

  it('tên nhóm tiếng Anh, tooltip nghĩa tiếng Việt', async () => {
    await show({ exact: true, tags: [{ path: '/Expressive/Calm', score: 90 }] });
    await act(async () => { screen.getByText('Feeling').focus(); });
    expect((await screen.findByRole('tooltip')).textContent).toBe('Cảm xúc');
  });

  it('khớp theo tên họ ("khả năng cao") thì có note-mark xám', async () => {
    await show({ exact: false, tags: [{ path: '/Expressive/Calm', score: 90 }] });
    expect(screen.getByTestId('gft-likely').dataset.kind).toBe('info');
  });

  it('không có tag thì không vẽ gì', async () => {
    await show(null);
    expect(screen.queryByTestId('gf-tags')).toBeNull();
    await show({ exact: true, tags: [] });
    expect(screen.queryByTestId('gf-tags')).toBeNull();
  });
});
