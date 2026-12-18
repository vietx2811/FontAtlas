import { describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { gfFilterApi } from '../gfFilterApi';

describe('tag Google Fonts ở trang Google Fonts', () => {
  it('số đếm lấy từ facet "gfTag" của danh mục (đếm theo họ), đúng tập đang tìm', async () => {
    const api = createMockApi();
    const facets = vi.spyOn(api, 'familyFacets').mockResolvedValue({ total: 3, facets: [{ id: 'gfTag', needsMeasure: false, unmeasured: 0, values: [{ value: '/Expressive/Calm', count: 2 }] }] });
    const byFace = vi.spyOn(api, 'gfTagFacets');
    const counts = await gfFilterApi(api, 'sans').gfTagFacets({ gfTags: ['/Expressive/Calm'] });
    expect(counts).toEqual([{ path: '/Expressive/Calm', count: 2 }]);
    expect(facets.mock.calls[0]![0]).toMatchObject({ sources: ['google'], text: 'sans', measured: { gfTags: ['/Expressive/Calm'] } });
    expect(byFace).not.toHaveBeenCalled();
  });

  it('không báo "font không phải Google bị ẩn": cả trang là Google Fonts', async () => {
    expect(await gfFilterApi(createMockApi(), '').gfUntaggedCount({})).toBe(0);
  });

  it('mock như backend: số trên chip = số họ trong lưới khi bấm tag đó', async () => {
    const api = createMockApi();
    const counts = await gfFilterApi(api, '').gfTagFacets({});
    expect(counts.length).toBeGreaterThan(0);
    for (const { path, count } of counts.slice(0, 5)) {
      const page = await api.queryFamilies({ sources: ['google'], measured: { gfTags: [path] } as never });
      expect([path, page.total]).toEqual([path, count]);
    }
  });
});
