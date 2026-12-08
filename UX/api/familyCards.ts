/** Thẻ family (một thẻ cho cả họ, dùng chung Library và Google Fonts). Lệnh thật: query_families & co. */
import type { FamilyActivationDto, FamilyCardDto, FamilyFacetsDto, FamilyKeyDto, FamilyPageDto, FamilyQueryDto, FamilyStylePreviewDto, PreviewPriorityDto } from '../bindings';
import { CmdError } from './types';

/** `url` rỗng = style này không xem trước được. */
export type FamilyStylePreview = FamilyStylePreviewDto & { url: string };

export interface FamilyCardsApi {
  queryFamilies(q: Partial<FamilyQueryDto>): Promise<FamilyPageDto>;
  getFamilyCard(key: FamilyKeyDto): Promise<FamilyCardDto>;
  /** Số đếm theo cùng bộ lọc (mỗi facet bỏ chính bộ lọc của nó). */
  familyFacets(q: Partial<FamilyQueryDto>): Promise<FamilyFacetsDto>;
  setFamilyFavorite(key: FamilyKeyDto, on: boolean): Promise<void>;
  tagFamilies(tagId: number, keys: FamilyKeyDto[], on: boolean): Promise<void>;
  /** `proceed` chỉ truyền true sau khi người dùng xác nhận `needsConfirmation`. */
  activateFamily(key: FamilyKeyDto, proceed?: boolean): Promise<FamilyActivationDto>;
  deactivateFamily(key: FamilyKeyDto): Promise<FamilyActivationDto>;
  /** `ticket` duy nhất cho mỗi lời gọi; gọi bị huỷ trả CmdError 'cancelled'. */
  previewFamilyStyle(key: FamilyKeyDto, styleIndex: number, opts?: { ticket?: string; priority?: PreviewPriorityDto }): Promise<FamilyStylePreview>;
  gfPreviewCancel(tickets: string[]): Promise<number>;
}

export const familyQuery = (q: Partial<FamilyQueryDto>): FamilyQueryDto => ({
  text: null, sources: [], availability: [], categories: [], subsets: [], axes: [], license: [], vietnamese: false, favoritesOnly: false,
  tagIds: [], updatesOnly: false, styleCount: null, sort: 'name', descending: false, offset: 0, limit: null, measured: null, ...q,
});

export const unsupportedFamilyCards = (): FamilyCardsApi => {
  const no = async (): Promise<never> => { throw new CmdError('unsupported', 'family cards unsupported'); };
  return { queryFamilies: no, familyFacets: no, getFamilyCard: no, setFamilyFavorite: no, tagFamilies: no, activateFamily: no, deactivateFamily: no, previewFamilyStyle: no, gfPreviewCancel: no };
};
