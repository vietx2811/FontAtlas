export type { AnatomyFacetDto, FilterFacetsDto, FilterFacetValueDto, AnatomyValueDto, AnatomyFilterDto, ClassFacetDto, ClassificationDto, ClassificationOverrideDto, AxisStatsDto, AxisHistogramDto, BriefDto, BriefStarterDto, CaseCompareDto, PeekOpenDto, PeekOpenResultDto, CaseSettingsDto, CaseDto, CaseSummaryDto, CasePatchDto, CaseOriginDto, AddToCaseDto, ComboDto, ComboPatchDto, ComboRoleDto, NewComboDto, SimilarFamilyDto, SimilarFamilyPageDto, RawAxisRangeDto, LangListDto, LangItemDto, LangCoverageDto, LangBadgeDto, LangFilterDto } from '../bindings';
// Kiểu IPC: lấy từ UX/bindings (ts-rs, sinh từ Rust). File này chỉ đặt lại tên cho gọn và thêm kiểu phía giao diện.
import type {
  PreviewCacheInfoDto, ProblemDto, NameClashDto,
  ActivationEvent, ActivationReportDto, ActivationStateDto, AutoDeactivatedDto, AvailabilityDto, AxisReadingDto, BootEvent, BootStatusDto, CollectionDto, DeletedFontListDto,
  ConflictDto, DesiredStateDto, EmbedEvent, EmbedStatusDto, ErrorInfoDto, FaceDetailDto, FaceKeyDto, FacePageDto, FamilyGroupDto, FamilyStyleDto, RemoveSourceReportDto, RebuildLibraryReportDto, CloudDownloadProgressDto, CloudDownloadReportDto, ImportProgressDto, ImportResultDto, ImportTargetDto, CaseAppDto, InstalledAppDto, AppSetEventDto, OrganizedLocationCheckDto, OrganizedStatusDto, OrganizePlanDto, OrganizeResultDto, OrganizeProgressDto, OrganizeScopeDto, ResortPlanDto, ResortResultDto, PackInfoDto, PathRemapDto, RelocateTargetDto, DerivedCopyDto, DerivedCopyInfoDto, RemoveDerivedResultDto, RestoreDerivedResultDto, CaseActivationDto, FileOutcomeDto,
  FileResultDto, FontManagerDto, GroupWeightsDto, LegacyStateDto, ModelEvent, ModelStatusDto, OnboardingDto, PairCandidateDto, PairLabelDto,
  PairModeDto, PairOptsDto, PairRoleDto, ProgressDto, ReasonDto, ReasonNamesDto, ReconcileReportDto, ScanEvent, ScanStatusDto, ScopeDto, SettingsDto,
  SimilarHitDto, SimilarSourceDto, SourceDto as SourceWire, SystemTagGroupDto, TagDto, UiStateDto, ReplacedFontDto, RestoreOutcomeDto, ConfirmedConflictDto, ReplacedEntryDto,
  AutoAppDto, AutoAppStateDto, AutoEvidenceDto, AutoLogDto, AutoMethodDto, AutoStatusDto, AutoTargetDto, OtherManagerDto, VfPolicyDto, AiActionDto, AiAppIdDto, AiAppStatusDto, AiApplyDto, AiMethodDto, AiPreviewDto, AiStatusDto,
} from '../bindings';
import type { FacePage, FaceQuery, FaceRow } from '../features/library-grid/types';

export type {
  ActivationEvent, ActivationReportDto, ActivationStateDto, AutoDeactivatedDto, AvailabilityDto, AxisReadingDto, BootEvent, BootStatusDto, CollectionDto, DeletedFontListDto,
  ConflictDto, DesiredStateDto, EmbedEvent, EmbedStatusDto, ErrorInfoDto, FaceDetailDto, FaceKeyDto, FacePageDto, FamilyGroupDto, FamilyStyleDto, RemoveSourceReportDto, RebuildLibraryReportDto, CloudDownloadProgressDto, CloudDownloadReportDto, ImportProgressDto, ImportResultDto, ImportTargetDto, CaseAppDto, InstalledAppDto, AppSetEventDto, OrganizedLocationCheckDto, OrganizedStatusDto, OrganizePlanDto, OrganizeResultDto, OrganizeProgressDto, OrganizeScopeDto, ResortPlanDto, ResortResultDto, PackInfoDto, PathRemapDto, RelocateTargetDto, DerivedCopyDto, DerivedCopyInfoDto, RemoveDerivedResultDto, RestoreDerivedResultDto, CaseActivationDto, FileOutcomeDto,
  FileResultDto, FontManagerDto, GroupWeightsDto, LegacyStateDto, ModelEvent, ModelStatusDto, OnboardingDto, PairCandidateDto, PairLabelDto,
  PairModeDto, PairOptsDto, PairRoleDto, ProgressDto, ReasonDto, ReasonNamesDto, ReconcileReportDto, ScanEvent, ScanStatusDto, ScopeDto, SettingsDto,
  SimilarHitDto, SimilarSourceDto, SystemTagGroupDto, TagDto, UiStateDto, FacePage, FaceQuery, FaceRow, ReplacedFontDto, RestoreOutcomeDto, ConfirmedConflictDto, ReplacedEntryDto,
  AutoAppDto, AutoAppStateDto, AutoEvidenceDto, AutoLogDto, AutoMethodDto, AutoStatusDto, AutoTargetDto, OtherManagerDto, VfPolicyDto, AiActionDto, AiAppIdDto, AiAppStatusDto, AiApplyDto, AiMethodDto, AiPreviewDto, AiStatusDto,
};
export type { PreviewCacheInfoDto, ProblemDto, NameClashDto };
export type ModelState = ModelStatusDto['state'];
export type PairRole = PairRoleDto;
export type PairMode = PairModeDto;
/** Nguồn + phần mở rộng Library (CHỜ bindings 02): `kind: 'library'` là Library; `notInLibrary` = số font của thư mục theo dõi chưa có bản Library; `autoSync` = tự đồng bộ. */
export type SourceDto = SourceWire & { notInLibrary?: number; autoSync?: boolean };
export type SimilarSource = SimilarSourceDto;

/** Lỗi lệnh (6a: `CmdError {code, message, detail?}`); lệnh thật reject bằng object thường, lớp này gói lại để `instanceof` được. */
export type CmdErrorCode =
  | 'store_unavailable' | 'not_found' | 'not_comparable' | 'invalid_arg' | 'conflict' | 'nested_source' | 'source_unavailable' | 'busy'
  | 'model_missing' | 'cancelled' | 'io' | 'insufficient_disk' | 'activation_unsupported' | 'internal';

export class CmdError extends Error {
  constructor(public code: CmdErrorCode | (string & {}), message: string, public detail?: unknown) {
    super(message);
  }
}

/** Tuỳ chọn Similar phía giao diện: phần thiếu được điền mặc định của 6a (trọng số 1, useImage, k 12). */
export type SimilarQuery = { k?: number; useImage?: boolean; viOnly?: boolean; weights?: GroupWeightsDto; sourceIds?: number[]; weightRange?: [number, number] | null };

export const DEFAULT_UI_STATE: UiStateDto = {
  sidebarCollapsed: false, openSections: ['col', 'src', 'tag'], closedSections: [], layout: 'grid', sampleSize: 42, infoExpanded: false,
};

/** Lệnh model/embed có Channel dùng chung kiểu callback phía giao diện. */
export type Unsubscribe = () => void;
export type { CompareDto, CompareFace, CompareMetric, CompareMetricKey } from './compare';
export type { PairComboDto } from '../bindings/PairComboDto';
export type PairTheseOpts = { projectVi?: boolean; maxCombos?: number };
export type { DuplicateGroupDto, DuplicateKindDto, DuplicateMemberDto, DuplicateSummaryDto, IgnoredGroupDto, PlanItemDto, PlanMemberDto, ResolveActionDto, ResolveFailureDto, ResolveItemDto, ResolveModeDto, ResolvePlanDto, ResolveReasonDto, ResolveRequestDto, ResolveResultDto, ResolveScopeDto, ResolutionDto, TrashEligibilityDto } from '../bindings';

/**
 * "Xem tất cả" font giống (0.9.2): một hàng + điểm giống 0..1 (hiện thành huy hiệu %). Hình dạng CHỜ lệnh `similar_faces` của 02
 * (phân trang như `queryFaces`, `q` mang cả bộ lọc thanh công cụ); đến khi có thì mock dựng theo hình này.
 */
export type SimilarFaceDto = { row: FaceRow; score: number };
export type SimilarFacePage = { total: number; offset: number; items: SimilarFaceDto[] };
