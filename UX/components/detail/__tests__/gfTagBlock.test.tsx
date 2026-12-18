import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { GfTagBlock } from '../GfTagBlock';

const face = { hashHex: 'ab', faceIndex: 0 };
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const show = async (reply: { exact: boolean; tags: Array<{ path: string; score: number }> } | null, mine: Array<{ id: number; name: string; source: string }> = []) => {
  const api = createMockApi();
  vi.spyOn(api, 'tagsOf').mockResolvedValue(mine.map(x => ({ ...x, faceCount: 1 })));
  const spy = vi.spyOn(api, 'gfFaceTags').mockResolvedValue(reply);
  render(<GfTagBlock api={api} face={face} />);
  await flush();
  return spy;
};

describe('khối Tags ở panel chi tiết (một khối: tag của bạn rồi tag có sẵn)', () => {
  const labels = () => [...document.querySelectorAll('[data-testid="detail-tag"]')].map(e => e.textContent);
  it('tag của bạn đứng trước, cùng kiểu chip, bỏ tag dưới 50 điểm; không nhãn nhóm, không ghi nguồn', async () => {
    const spy = await show({ exact: true, tags: [{ path: '/Expressive/Calm', score: 90 }, { path: '/Sans/Humanist', score: 70 }, { path: '/Theme/Stencil', score: 20 }] }, [{ id: 1, name: 'Brief Tết', source: 'user' }, { id: 2, name: 'Calm', source: 'google' }]);
    expect(spy).toHaveBeenCalledWith(face);
    expect(labels()).toEqual(['Brief Tết', 'Calm', 'Humanist']); // tag tự sinh từ danh mục (source google) không lặp
    expect(screen.getAllByRole('heading').map(h => h.textContent)).toEqual(['Tags']);
    expect(document.querySelector('[data-gft-group]')).toBeNull();
    expect(screen.queryByTestId('gft-likely')).toBeNull();
    expect(document.body.textContent).not.toContain('Google');
  });

  it('chỉ có tag của bạn (font thường) vẫn hiện khối', async () => {
    await show(null, [{ id: 1, name: 'Khách A', source: 'user' }]);
    expect(labels()).toEqual(['Khách A']);
  });

  it('khớp theo tên họ ("khả năng cao") thì có note-mark xám', async () => {
    await show({ exact: false, tags: [{ path: '/Expressive/Calm', score: 90 }] });
    expect(screen.getByTestId('gft-likely').dataset.kind).toBe('info');
  });

  it('không có tag nào thì không vẽ gì', async () => {
    await show(null);
    expect(screen.queryByTestId('gf-tags')).toBeNull();
    await show({ exact: true, tags: [] });
    expect(screen.queryByTestId('gf-tags')).toBeNull();
  });
});
