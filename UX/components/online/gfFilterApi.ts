// Số đếm của thanh lọc Library khi đang ở Google Fonts: lấy từ facet của danh mục thay cho các lệnh đếm theo face.
// Danh mục không biết trục đo, giải phẫu, OpenType, color: trả rỗng để thanh lọc không hiện số.
import type { Api, FaceQuery } from '../../api';
import { familyQueryOf } from '../main/FamilyGrid';

export function gfFilterApi(api: Api, text: string): Api {
  const values = async (q: FaceQuery | undefined, id: string) => (await api.familyFacets(familyQueryOf('google', q ?? {}, text))).facets.find(f => f.id === id)?.values ?? [];
  return {
    ...api,
    classFacets: async q => (await values(q, 'class')).map(v => ({ class: v.value, count: v.count, subclasses: [] })),
    filterFacets: async q => ({ otFeatures: [], colorNo: 0, colorYes: 0, formats: await values(q, 'format') }),
    languageList: async q => {
      const n = (await values(q, 'lang')).find(v => v.value === 'vie')?.count ?? 0;
      return { dbVersion: '', complete: true, ready: { done: 0, total: 0 }, items: n ? [{ code: 'vie', bcp47: 'vi', nameEn: 'Vietnamese', autonym: 'Tiếng Việt', script: 'Latn', scriptGroup: 'latin' as const, full: n, near: n }] : [] };
    },
    // Tag Google Fonts đếm theo HỌ trong danh mục, không theo face; cả trang là Google Fonts nên không có "font bị ẩn vì không phải Google".
    gfTagFacets: async q => (await values(q, 'gfTag')).map(v => ({ path: v.value, count: v.count })),
    gfUntaggedCount: async () => 0,
    anatomyFacets: async () => [],
    axisStats: async () => [],
    axisHistogram: async () => [],
  };
}
