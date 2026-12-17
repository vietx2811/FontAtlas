//! Lệnh Tauri: lớp mỏng, chỉ chuyển tham số rồi gọi `services::*`.
//!
//! `command_list!` là nguồn duy nhất cho `invoke_handler`, bảng `COMMANDS` và bản đồ TypeScript.
//! Mọi lệnh đụng Store/Index/embed là `async` (chạy trong `spawn_blocking`); lệnh `sync` chỉ cho
//! danh sách `SYNC_OK`.
use std::sync::Arc;

use tauri::State;

use tauri::ipc::Channel;

use crate::dto::fex::{FexDetectDto, FexReportDto, FexUndoDto};
use crate::dto::activation::*;
use crate::dto::ai_presence::AiPresenceDto;
use crate::services::ai_control::{AiLogEntryDto, AiLogPageDto, AiShareEntryDto};
use crate::dto::auto::*;
use crate::dto::backup::{BackupItemDto, BackupRestoreDto, BackupStatusDto};
use crate::services::library_adopt::{AdoptPreviewDto, AdoptResultDto};
use crate::dto::analysis::*;
use crate::dto::anatomy::*;
use crate::dto::cases::*;
use crate::dto::dup_resolve::*;
use crate::dto::export::*;
use crate::dto::family_cards::*;
use crate::dto::events::{ActivationEvent, BootEvent, EmbedEvent, ModelEvent, ScanEvent};
use crate::dto::tasks::{TaskEvent, TaskListDto};
use crate::dto::update::UpdateStatusDto;
use crate::dto::langs::*;
use crate::dto::library::*;
use crate::dto::personality::{PersonalityFacetDto, PersonalityInfoDto};
use crate::dto::smart::{RuleGroupDto, SmartPreviewDto};
use crate::dto::library_home::{LibraryEnqueueDto, LibraryImportDto, LibraryLocationCheckDto, LibraryQueueDto, LibraryStatusDto, LibrarySyncPreviewDto};
use crate::dto::model::*;
use crate::dto::organized::*;
use crate::dto::preview::*;
use crate::dto::settings::{FontManagerDto, GlassProbeDto};
use crate::dto::suggest::*;
use crate::dto::settings::{BootStatusDto, LegacyStateDto, OnboardingDto};
use crate::error::CmdError;
use crate::dto::gf::{GfAutoFetchedDto, GfUndoDto, AdobeStateDto, GfCatalogStatusDto, GfDetailDto, GfFaceTagsDto, GfTagCountDto, GfTagDto, GfFolderDto, GfMeasureStatusDto, GfPreviewDto, GfRemoveDto, GfSearchDto, GfSearchPageDto, GfUpdateDto};
use crate::dto::ai::{AiActionDto, AiAppIdDto, AiAppStatusDto, AiApplyDto, AiPreviewDto};
use crate::services::{
    ai_connect, gf, online,
    ai_control, app_sets, family_cards,
    activation, analysis, anatomy, auto, backup, boot, brief, cases, cloud_download, compare, describe, dup_resolve, duplicates, embed, langs, library, library_adopt, library_copy, library_move, library_ops, model, onboarding, pairs,
    preview,
    settings, sources, suggest, suggest_pair, system, update,
};
use crate::state::AppState;

pub struct CommandSig {
    pub name: &'static str,
    pub args: &'static [(&'static str, &'static str)],
    pub result: &'static str,
    pub is_async: bool,
}

/// Lệnh được phép đồng bộ: không đụng Store/Index/embed.
pub const SYNC_OK: &[&str] = &[
    "startup_status",
    "scan_status",
    "preview_info",
    "activation_caps",
    "set_window_glass",
    "set_vibrancy_theme",
    "reduce_transparency",
    "glass_probe",
];

/// Danh sách lệnh (nguồn duy nhất). Cú pháp mỗi dòng: `async|sync tên(đối số: kiểu, …) -> kiểu_kết_quả;`
/// Gọi `command_list!(__command_table)` để sinh `COMMANDS`, `command_list!(__command_handler)` cho handler.
#[macro_export]
macro_rules! command_list {
    ($cb:ident) => {
        $crate::$cb! {
            sync startup_status() -> Result<BootStatusDto, CmdError>;
            async boot_subscribe(on_event: Channel<BootEvent>, subscriber: Option<String>) -> Result<(), CmdError>;
            async onboarding_state() -> Result<OnboardingDto, CmdError>;
            async set_onboarding_step(step: Option<String>) -> Result<(), CmdError>;
            async legacy_import() -> Result<LegacyStateDto, CmdError>;
            async legacy_retry() -> Result<LegacyStateDto, CmdError>;
            async list_sources() -> Result<Vec<SourceDto>, CmdError>;
            async add_source(path: String) -> Result<SourceDto, CmdError>;
            async remove_source(source_id: i64) -> Result<RemoveSourceReportDto, CmdError>;
            async remove_source_preview(source_id: i64) -> Result<RemoveSourceReportDto, CmdError>;
            async rescan_sources(source_ids: Option<Vec<i64>>) -> Result<(), CmdError>;
            async rebuild_library() -> Result<RebuildLibraryReportDto, CmdError>;
            async reanalyze_faces(faces: Vec<FaceKeyDto>) -> Result<ReanalyzeReportDto, CmdError>;
            async source_download_cloud(source_id: i64, on_progress: Channel<CloudDownloadProgressDto>) -> Result<CloudDownloadReportDto, CmdError>;
            async source_download_cancel(source_id: i64) -> Result<bool, CmdError>;
            async source_decline_cloud(source_id: i64) -> Result<(), CmdError>;
            async import_paths_into(paths: Vec<String>, target: ImportTargetDto, on_progress: Channel<ImportProgressDto>) -> Result<ImportResultDto, CmdError>;
            async import_paths_cancel() -> Result<bool, CmdError>;
            async derive_renamed_copy(face: FaceKeyDto) -> Result<DerivedCopyDto, CmdError>;
            async remove_derived_copy(face: FaceKeyDto) -> Result<RemoveDerivedResultDto, CmdError>;
            async restore_derived_copy(removal_id: i64) -> Result<RestoreDerivedResultDto, CmdError>;
            async derived_copies_of(face: FaceKeyDto) -> Result<Vec<DerivedCopyInfoDto>, CmdError>;
            async organized_check_location(path: String) -> Result<OrganizedLocationCheckDto, CmdError>;
            async organized_status() -> Result<OrganizedStatusDto, CmdError>;
            async organized_create(path: String) -> Result<OrganizedStatusDto, CmdError>;
            async organized_plan(scope: OrganizeScopeDto) -> Result<OrganizePlanDto, CmdError>;
            async organized_import(scope: OrganizeScopeDto, on_progress: Channel<OrganizeProgressDto>) -> Result<OrganizeResultDto, CmdError>;
            async organized_cancel() -> Result<bool, CmdError>;
            async organized_resort_preview() -> Result<ResortPlanDto, CmdError>;
            async organized_resort_apply() -> Result<ResortResultDto, CmdError>;
            async organized_resort_undo(batch_id: i64) -> Result<ResortResultDto, CmdError>;
            async organized_snapshot_now() -> Result<String, CmdError>;
            async pack_inspect(path: String) -> Result<PackInfoDto, CmdError>;
            async pack_restore_stage(path: String, remap: Vec<PathRemapDto>) -> Result<PackInfoDto, CmdError>;
            async pack_restore_pending() -> Result<Option<PackInfoDto>, CmdError>;
            async pack_restore_cancel() -> Result<bool, CmdError>;
            async scan_pause() -> Result<(), CmdError>;
            async scan_resume() -> Result<(), CmdError>;
            async scan_cancel() -> Result<(), CmdError>;
            sync scan_status() -> Result<ScanStatusDto, CmdError>;
            async scan_subscribe(on_event: Channel<ScanEvent>, subscriber: Option<String>) -> Result<(), CmdError>;
            async task_subscribe(on_event: Channel<TaskEvent>, subscriber: Option<String>) -> Result<(), CmdError>;
            async list_tasks() -> Result<TaskListDto, CmdError>;
            async cancel_task(id: String) -> Result<bool, CmdError>;
            async query_faces(q: FaceQueryDto) -> Result<FacePageDto, CmdError>;
            async family_groups(q: FaceQueryDto) -> Result<Vec<FamilyGroupDto>, CmdError>;
            async get_family_styles(family: String) -> Result<Vec<FamilyStyleDto>, CmdError>;
            async set_favorite(face: FaceKeyDto, on: bool) -> Result<(), CmdError>;
            async list_collections() -> Result<Vec<CollectionDto>, CmdError>;
            async list_font_lists() -> Result<Vec<CollectionDto>, CmdError>;
            async create_collection(name: String, color: Option<String>) -> Result<CollectionDto, CmdError>;
            async create_font_list(name: String, color: Option<String>) -> Result<CollectionDto, CmdError>;
            async create_smart_set(name: String, color: Option<String>, rules: RuleGroupDto) -> Result<CollectionDto, CmdError>;
            async update_smart_set(id: i64, rules: RuleGroupDto) -> Result<CollectionDto, CmdError>;
            async smart_set_rules(id: i64) -> Result<Option<RuleGroupDto>, CmdError>;
            async preview_smart_rules(rules: RuleGroupDto) -> Result<SmartPreviewDto, CmdError>;
            async rename_collection(id: i64, name: String) -> Result<(), CmdError>;
            async rename_font_list(id: i64, name: String) -> Result<(), CmdError>;
            async delete_collection(id: i64) -> Result<(), CmdError>;
            async delete_font_list(id: i64) -> Result<DeletedFontListDto, CmdError>;
            async restore_font_list(token: String) -> Result<CollectionDto, CmdError>;
            async add_to_collection(id: i64, faces: Vec<FaceKeyDto>) -> Result<(), CmdError>;
            async add_to_font_list(id: i64, faces: Vec<FaceKeyDto>) -> Result<(), CmdError>;
            async remove_from_collection(id: i64, faces: Vec<FaceKeyDto>) -> Result<(), CmdError>;
            async remove_from_font_list(id: i64, faces: Vec<FaceKeyDto>) -> Result<(), CmdError>;
            async list_tags() -> Result<Vec<TagDto>, CmdError>;
            async system_tag_catalog() -> Result<Vec<SystemTagGroupDto>, CmdError>;
            async tags_of(face: FaceKeyDto) -> Result<Vec<TagDto>, CmdError>;
            async create_tag(name: String) -> Result<TagDto, CmdError>;
            async rename_tag(id: i64, name: String) -> Result<TagDto, CmdError>;
            async delete_tag(id: i64) -> Result<u32, CmdError>;
            async tag_faces(tag_id: i64, faces: Vec<FaceKeyDto>) -> Result<(), CmdError>;
            async untag_faces(tag_id: i64, faces: Vec<FaceKeyDto>) -> Result<(), CmdError>;
            async list_problems() -> Result<Vec<ProblemDto>, CmdError>;
            async name_clashes() -> Result<Vec<NameClashDto>, CmdError>;
            async retry_problems() -> Result<u32, CmdError>;
            async reveal_in_finder(face: FaceKeyDto) -> Result<(), CmdError>;
            async backup_user_db() -> Result<String, CmdError>;
            async disk_free(target: String) -> Result<u64, CmdError>;
            async get_ui_state() -> Result<UiStateDto, CmdError>;
            async set_ui_state(state: UiStateDto) -> Result<(), CmdError>;
            async get_setting(key: String) -> Result<Option<String>, CmdError>;
            async set_setting(key: String, value: String) -> Result<(), CmdError>;
            async detect_font_managers() -> Result<Vec<FontManagerDto>, CmdError>;
            async get_face(face: FaceKeyDto, lang: LangDto) -> Result<FaceDetailDto, CmdError>;
            async similar(face: FaceKeyDto, opts: SimilarOptsDto) -> Result<Vec<SimilarHitDto>, CmdError>;
            async similar_faces(face: FaceKeyDto, opts: SimilarOptsDto, q: FaceQueryDto) -> Result<FacePageDto, CmdError>;
            async similar_families(face: FaceKeyDto, opts: SimilarOptsDto, q: FaceQueryDto) -> Result<SimilarFamilyPageDto, CmdError>;
            async axis_stats(q: FaceQueryDto) -> Result<Vec<AxisStatsDto>, CmdError>;
            async axis_histogram(q: FaceQueryDto, bins: u32) -> Result<Vec<AxisHistogramDto>, CmdError>;
            async class_facets(q: FaceQueryDto) -> Result<Vec<ClassFacetDto>, CmdError>;
            async anatomy_facets(q: FaceQueryDto) -> Result<Vec<AnatomyFacetDto>, CmdError>;
            async filter_facets(q: FaceQueryDto) -> Result<FilterFacetsDto, CmdError>;
            async pair_candidates(face: FaceKeyDto, opts: PairOptsDto) -> Result<Vec<PairCandidateDto>, CmdError>;
            async assess_pair(a: FaceKeyDto, b: FaceKeyDto, opts: PairOptsDto) -> Result<PairCandidateDto, CmdError>;
            async role_fit(face: FaceKeyDto, role: RoleRefDto, project_vi: Option<bool>) -> Result<RoleFitDto, CmdError>;
            async role_fit_faces(role: RoleRefDto, opts: RoleFitListOptsDto) -> Result<RoleFitPageDto, CmdError>;
            async suggest_partners(anchor: FaceKeyDto, req: SuggestPartnersReqDto) -> Result<PartnerPageDto, CmdError>;
            async desk_suggest(req: DeskSuggestReqDto) -> Result<DeskPageDto, CmdError>;
            async suggest_combos(req: SuggestCombosReqDto) -> Result<Vec<ComboSuggestionDto>, CmdError>;
            async record_view(face: FaceKeyDto) -> Result<(), CmdError>;
            async recent_views(limit: u32) -> Result<Vec<RecentViewDto>, CmdError>;
            async clear_recent_views() -> Result<u32, CmdError>;
            async open_third_party_notices() -> Result<(), CmdError>;
            async save_png(suggested_name: String, png_base64: String) -> Result<Option<String>, CmdError>;
            async system_notify(title: String, body: String) -> Result<bool, CmdError>;
            async duplicate_groups(q: FaceQueryDto) -> Result<Vec<DuplicateGroupDto>, CmdError>;
            async duplicate_summary(q: FaceQueryDto) -> Result<DuplicateSummaryDto, CmdError>;
            async resolve_preview(scope: ResolveScopeDto, q: FaceQueryDto) -> Result<ResolvePlanDto, CmdError>;
            async resolve_apply(req: ResolveRequestDto) -> Result<ResolveResultDto, CmdError>;
            async resolve_undo(ids: Vec<i64>) -> Result<ResolveResultDto, CmdError>;
            async resolve_list(include_undone: bool) -> Result<Vec<ResolutionDto>, CmdError>;
            async duplicate_ignore(kind: DuplicateKindDto, key: String) -> Result<(), CmdError>;
            async duplicate_unignore(kind: DuplicateKindDto, key: String) -> Result<(), CmdError>;
            async duplicate_ignored() -> Result<Vec<IgnoredGroupDto>, CmdError>;
            async source_priority() -> Result<Vec<i64>, CmdError>;
            async set_source_priority(ids: Vec<i64>) -> Result<Vec<i64>, CmdError>;
            async reveal_location(path: String) -> Result<(), CmdError>;
            async reveal_source(source_id: i64) -> Result<(), CmdError>;
            async reveal_backups() -> Result<(), CmdError>;
            async duplicate_case(case_id: i64, name: String) -> Result<CaseDto, CmdError>;
            async export_faces_to_folder(faces: Vec<FaceKeyDto>, dest: String, opts: ExportOptsDto) -> Result<ExportResultDto, CmdError>;
            async language_list(q: FaceQueryDto) -> Result<LangListDto, CmdError>;
            async lang_recent() -> Result<Vec<String>, CmdError>;
            async lang_recent_push(code: String) -> Result<Vec<String>, CmdError>;
            async lang_coverage(face_id: i64, code: String) -> Result<LangCoverageDto, CmdError>;
            async compare_faces(faces: Vec<FaceKeyDto>, opts: CompareOptsDto) -> Result<CompareDto, CmdError>;
            async pair_these(faces: Vec<FaceKeyDto>, opts: PairTheseOptsDto) -> Result<Vec<PairComboDto>, CmdError>;
            async save_pair(pair: NewPairDto) -> Result<i64, CmdError>;
            async list_pairs(collection_id: Option<i64>) -> Result<Vec<SavedPairDto>, CmdError>;
            async delete_pair(id: i64) -> Result<(), CmdError>;
            async describe(text: String) -> Result<DescribeDto, CmdError>;
            async create_case(name: Option<String>, brief: Option<BriefDto>, settings: Option<CaseSettingsDto>) -> Result<CaseDto, CmdError>;
            async create_pairing(name: Option<String>, brief: Option<BriefDto>, settings: Option<CaseSettingsDto>) -> Result<CaseDto, CmdError>;
            async list_cases(include_deleted: bool) -> Result<Vec<CaseSummaryDto>, CmdError>;
            async list_pairings(include_deleted: bool) -> Result<Vec<CaseSummaryDto>, CmdError>;
            async open_case(id: i64) -> Result<CaseDto, CmdError>;
            async open_pairing(id: i64) -> Result<CaseDto, CmdError>;
            async get_case(id: i64) -> Result<CaseDto, CmdError>;
            async get_pairing(id: i64) -> Result<CaseDto, CmdError>;
            async update_case(id: i64, patch: CasePatchDto) -> Result<CaseDto, CmdError>;
            async update_pairing(id: i64, patch: CasePatchDto) -> Result<CaseDto, CmdError>;
            async delete_case(id: i64) -> Result<(), CmdError>;
            async delete_pairing(id: i64) -> Result<(), CmdError>;
            async restore_case(id: i64) -> Result<CaseDto, CmdError>;
            async restore_pairing(id: i64) -> Result<CaseDto, CmdError>;
            async add_to_case(case_id: Option<i64>, faces: Vec<FaceKeyDto>, origin: Option<CaseOriginDto>) -> Result<AddToCaseDto, CmdError>;
            async add_to_pairing(pairing_id: Option<i64>, faces: Vec<FaceKeyDto>, origin: Option<CaseOriginDto>) -> Result<AddToCaseDto, CmdError>;
            async remove_from_case(case_id: i64, faces: Vec<FaceKeyDto>) -> Result<u32, CmdError>;
            async remove_from_pairing(pairing_id: i64, faces: Vec<FaceKeyDto>) -> Result<u32, CmdError>;
            async create_combo(case_id: i64, name: Option<String>, from_combo: Option<i64>) -> Result<ComboDto, CmdError>;
            async update_combo(id: i64, patch: ComboPatchDto) -> Result<ComboDto, CmdError>;
            async delete_combo(id: i64) -> Result<(), CmdError>;
            async reorder_combos(case_id: i64, ids: Vec<i64>) -> Result<(), CmdError>;
            async set_combo_slot(combo_id: i64, role: ComboRoleDto, face: Option<FaceKeyDto>, note: Option<String>, style: Option<serde_json::Value>) -> Result<ComboDto, CmdError>;
            async add_combo_role(combo_id: i64, name: String) -> Result<ComboDto, CmdError>;
            async remove_combo_role(combo_id: i64, role: ComboRoleDto) -> Result<ComboDto, CmdError>;
            async rename_combo_role(combo_id: i64, role: ComboRoleDto, new_name: String) -> Result<ComboDto, CmdError>;
            async reorder_combo_roles(combo_id: i64, roles: Vec<ComboRoleDto>) -> Result<ComboDto, CmdError>;
            async create_combos(case_id: i64, combos: Vec<NewComboDto>) -> Result<Vec<ComboDto>, CmdError>;
            async case_compare(case_id: i64, combo_ids: Vec<i64>, lang: LangDto) -> Result<CaseCompareDto, CmdError>;
            async pairing_compare(pairing_id: i64, combo_ids: Vec<i64>, lang: LangDto) -> Result<CaseCompareDto, CmdError>;
            async brief_starter(brief: BriefDto, case_id: Option<i64>) -> Result<BriefStarterDto, CmdError>;
            async open_case_from_peek(peek: PeekOpenDto) -> Result<PeekOpenResultDto, CmdError>;
            async set_classification_override(over: ClassificationOverrideDto) -> Result<(), CmdError>;
            async clear_classification_override(face: FaceKeyDto) -> Result<(), CmdError>;
            async get_settings() -> Result<SettingsDto, CmdError>;
            async set_settings(patch: SettingsPatchDto) -> Result<SettingsDto, CmdError>;
            async model_status() -> Result<ModelStatusDto, CmdError>;
            async model_download(on_event: Channel<ModelEvent>) -> Result<(), CmdError>;
            async model_cancel() -> Result<(), CmdError>;
            async model_redownload(on_event: Channel<ModelEvent>) -> Result<(), CmdError>;
            async model_remove() -> Result<(), CmdError>;
            async embed_status() -> Result<EmbedStatusDto, CmdError>;
            async embed_pause() -> Result<(), CmdError>;
            async embed_resume() -> Result<(), CmdError>;
            async embed_subscribe(on_event: Channel<EmbedEvent>, subscriber: Option<String>) -> Result<(), CmdError>;
            async embed_failures() -> Result<Vec<EmbedFailureDto>, CmdError>;
            async anatomy_status() -> Result<AnatomyStatusDto, CmdError>;
            async face_anatomy(face: FaceKeyDto) -> Result<FaceAnatomyDto, CmdError>;
            async queue_pause_all() -> Result<(), CmdError>;
            async queue_resume_all() -> Result<(), CmdError>;
            async activation_state() -> Result<Vec<ActivationStateDto>, CmdError>;
            async activation_preflight(faces: Vec<FaceKeyDto>) -> Result<ActivationReportDto, CmdError>;
            async activation_activate(faces: Vec<FaceKeyDto>, scope: Option<ScopeDto>, proceed: bool, on_progress: Channel<ProgressDto>) -> Result<ActivationReportDto, CmdError>;
            async activation_replace(faces: Vec<FaceKeyDto>, scope: Option<ScopeDto>, confirmed: Vec<ConfirmedConflictDto>, on_progress: Channel<ProgressDto>) -> Result<ActivationReportDto, CmdError>;
            async activation_list_replaced() -> Result<Vec<ReplacedEntryDto>, CmdError>;
            async activation_restore_replaced(id: i64) -> Result<RestoreOutcomeDto, CmdError>;
            async activation_activate_case(case_id: i64, scope: Option<ScopeDto>, proceed: bool, on_progress: Channel<ProgressDto>) -> Result<CaseActivationDto, CmdError>;
            async activation_activate_pairing(pairing_id: i64, scope: Option<ScopeDto>, proceed: bool, on_progress: Channel<ProgressDto>) -> Result<CaseActivationDto, CmdError>;
            async activation_activate_collection(collection_id: i64, scope: Option<ScopeDto>, proceed: bool, on_progress: Channel<ProgressDto>) -> Result<ActivationReportDto, CmdError>;
            async activation_activate_font_list(font_list_id: i64, scope: Option<ScopeDto>, proceed: bool, on_progress: Channel<ProgressDto>) -> Result<ActivationReportDto, CmdError>;
            async activation_deactivate(faces: Vec<FaceKeyDto>, force: bool, on_progress: Channel<ProgressDto>) -> Result<ActivationReportDto, CmdError>;
            async activation_deactivate_case(case_id: i64, on_progress: Channel<ProgressDto>) -> Result<ActivationReportDto, CmdError>;
            async activation_deactivate_pairing(pairing_id: i64, on_progress: Channel<ProgressDto>) -> Result<ActivationReportDto, CmdError>;
            async activation_deactivate_collection(collection_id: i64, on_progress: Channel<ProgressDto>) -> Result<ActivationReportDto, CmdError>;
            async activation_deactivate_font_list(font_list_id: i64, on_progress: Channel<ProgressDto>) -> Result<ActivationReportDto, CmdError>;
            async activation_deactivate_all(on_progress: Channel<ProgressDto>) -> Result<ActivationReportDto, CmdError>;
            async activation_keep_both(faces: Vec<FaceKeyDto>, scope: Option<ScopeDto>, on_progress: Channel<ProgressDto>) -> Result<ActivationReportDto, CmdError>;
            async activation_set_keep(on: bool) -> Result<(), CmdError>;
            async activation_vf_policy() -> Result<VfPolicyDto, CmdError>;
            async activation_set_vf_policy(policy: VfPolicyDto) -> Result<(), CmdError>;
            async case_apps(case_id: i64) -> Result<Vec<CaseAppDto>, CmdError>;
            async pairing_apps(pairing_id: i64) -> Result<Vec<CaseAppDto>, CmdError>;
            async case_set_apps(case_id: i64, apps: Vec<CaseAppDto>) -> Result<(), CmdError>;
            async pairing_set_apps(pairing_id: i64, apps: Vec<CaseAppDto>) -> Result<(), CmdError>;
            async installed_apps() -> Result<Vec<InstalledAppDto>, CmdError>;
            async case_app_suppress(case_id: i64) -> Result<(), CmdError>;
            async pairing_app_suppress(pairing_id: i64) -> Result<(), CmdError>;
            async activation_availability(faces: Vec<FaceKeyDto>) -> Result<Vec<AvailabilityDto>, CmdError>;
            async activation_set_scope(faces: Vec<FaceKeyDto>, scope: ScopeDto) -> Result<ActivationReportDto, CmdError>;
            async activation_subscribe(on_event: Channel<ActivationEvent>, subscriber: Option<String>) -> Result<(), CmdError>;
            sync preview_info() -> Result<PreviewInfoDto, CmdError>;
            async preview_bump_generation() -> Result<u64, CmdError>;
            async preview_prewarm(items: Vec<PreviewItemDto>) -> Result<(), CmdError>;
            async missing_chars(face: FaceKeyDto, chars: Vec<String>) -> Result<Vec<String>, CmdError>;
            async preview_cache_info() -> Result<PreviewCacheInfoDto, CmdError>;
            async clear_preview_cache() -> Result<(), CmdError>;
            sync activation_caps() -> Result<ActivationCapsDto, CmdError>;
            sync set_window_glass(on: bool) -> Result<bool, CmdError>;
            sync set_vibrancy_theme(dark: Option<bool>) -> Result<(), CmdError>;
            sync reduce_transparency() -> Result<bool, CmdError>;
            sync glass_probe(resize: Option<Vec<f64>>) -> Result<GlassProbeDto, CmdError>;
            async auto_status() -> Result<AutoStatusDto, CmdError>;
            async auto_set_enabled(on: bool) -> Result<AutoStatusDto, CmdError>;
            async auto_install(target: AutoTargetDto) -> Result<AutoStatusDto, CmdError>;
            async auto_remove(target: AutoTargetDto) -> Result<AutoStatusDto, CmdError>;
            async auto_log(limit: Option<u32>) -> Result<Vec<AutoLogDto>, CmdError>;
            async auto_forget_key() -> Result<AutoStatusDto, CmdError>;
            async auto_probe() -> Result<AutoStatusDto, CmdError>;
            async ai_apps_status() -> Result<Vec<AiAppStatusDto>, CmdError>;
            async ai_connect_preview(app_id: AiAppIdDto, action: AiActionDto) -> Result<AiPreviewDto, CmdError>;
            async ai_connect_apply(token: String) -> Result<AiApplyDto, CmdError>;
            async ai_config_snippet() -> Result<String, CmdError>;
            async ai_presence() -> Result<AiPresenceDto, CmdError>;
            async gf_catalog_status() -> Result<GfCatalogStatusDto, CmdError>;
            async gf_catalog_refresh(force: bool) -> Result<GfCatalogStatusDto, CmdError>;
            async query_families(query: FamilyQueryDto) -> Result<FamilyPageDto, CmdError>;
            async facets_families(query: FamilyQueryDto) -> Result<FamilyFacetsDto, CmdError>;
            async get_family_card(key: FamilyKeyDto) -> Result<FamilyCardDto, CmdError>;
            async set_family_favorite(key: FamilyKeyDto, on: bool) -> Result<(), CmdError>;
            async tag_families(req: FamilyTagReqDto) -> Result<(), CmdError>;
            async untag_families(req: FamilyTagReqDto) -> Result<(), CmdError>;
            async activate_family(key: FamilyKeyDto, proceed: Option<bool>) -> Result<FamilyActivationDto, CmdError>;
            async deactivate_family(key: FamilyKeyDto) -> Result<FamilyActivationDto, CmdError>;
            async get_ai_activate() -> Result<bool, CmdError>;
            async set_ai_activate(on: bool) -> Result<(), CmdError>;
            async list_ai_log(offset: u32, limit: u32) -> Result<AiLogPageDto, CmdError>;
            async clear_ai_log() -> Result<(), CmdError>;
            async list_ai_share_log(limit: u32) -> Result<Vec<AiShareEntryDto>, CmdError>;
            async undo_ai_activation(log_id: i64) -> Result<AiLogEntryDto, CmdError>;
            async preview_family_style(key: FamilyKeyDto, style_index: u32, ticket: Option<String>, priority: Option<PreviewPriorityDto>) -> Result<FamilyStylePreviewDto, CmdError>;
            async gf_preview_cancel(tickets: Vec<String>) -> Result<u32, CmdError>;
            async gf_catalog_search(query: GfSearchDto) -> Result<GfSearchPageDto, CmdError>;
            async gf_family_detail(family: String) -> Result<GfDetailDto, CmdError>;
            async gf_face_tags(face: FaceKeyDto) -> Result<Option<GfFaceTagsDto>, CmdError>;
            async gf_family_tags(family: String) -> Result<Vec<GfTagDto>, CmdError>;
            async fex_detect() -> Result<Option<FexDetectDto>, CmdError>;
            async fex_preview(path: String) -> Result<FexReportDto, CmdError>;
            async fex_import(path: String) -> Result<FexReportDto, CmdError>;
            async fex_undo(token: String) -> Result<FexUndoDto, CmdError>;
            async gf_tag_facets(q: FaceQueryDto) -> Result<Vec<GfTagCountDto>, CmdError>;
            async gf_untagged_count(q: FaceQueryDto) -> Result<u32, CmdError>;
            async maker_facets(q: FaceQueryDto, kind: MakerKindDto, search: Option<String>) -> Result<Vec<MakerCountDto>, CmdError>;
            async personality_info() -> Result<PersonalityInfoDto, CmdError>;
            async personality_facets(q: FaceQueryDto) -> Result<Vec<PersonalityFacetDto>, CmdError>;
            async gf_preview_fetch(families: Vec<String>) -> Result<Vec<GfPreviewDto>, CmdError>;
            async gf_measure_status() -> Result<GfMeasureStatusDto, CmdError>;
            async gf_measure_set(on: bool) -> Result<GfMeasureStatusDto, CmdError>;
            async gf_measure_clear_cache() -> Result<(), CmdError>;
            async gf_download(family: String, activate: bool, auto: Option<bool>) -> Result<String, CmdError>;
            async gf_cancel_download(family: String) -> Result<bool, CmdError>;
            async gf_deactivate(family: String) -> Result<(), CmdError>;
            async gf_remove_download(family: String) -> Result<GfRemoveDto, CmdError>;
            async gf_undo_remove(undo_token: String) -> Result<(), CmdError>;
            async gf_updates_list() -> Result<Vec<GfUpdateDto>, CmdError>;
            async gf_update(family: String) -> Result<String, CmdError>;
            async backup_status() -> Result<BackupStatusDto, CmdError>;
            async backup_now() -> Result<BackupItemDto, CmdError>;
            async update_status() -> Result<UpdateStatusDto, CmdError>;
            async update_check() -> Result<UpdateStatusDto, CmdError>;
            async update_download() -> Result<UpdateStatusDto, CmdError>;
            async update_install() -> Result<(), CmdError>;
            async backup_restore(id: String, remap: Option<Vec<PathRemapDto>>) -> Result<BackupRestoreDto, CmdError>;
            async library_adopt_preview() -> Result<AdoptPreviewDto, CmdError>;
            async library_adopt_organized() -> Result<AdoptResultDto, CmdError>;
            async library_status() -> Result<LibraryStatusDto, CmdError>;
            async library_move(new_path: String) -> Result<String, CmdError>;
            async library_check_location(path: String) -> Result<LibraryLocationCheckDto, CmdError>;
            async library_sync_preview(source_id: i64) -> Result<LibrarySyncPreviewDto, CmdError>;
            async library_sync(source_id: i64) -> Result<String, CmdError>;
            async source_set_auto_sync(source_id: i64, on: bool) -> Result<(), CmdError>;
            async library_copy_folder(path: String) -> Result<String, CmdError>;
            async library_import_files(paths: Vec<String>) -> Result<LibraryImportDto, CmdError>;
            async task_pause(id: String) -> Result<bool, CmdError>;
            async task_resume(id: String) -> Result<bool, CmdError>;
            async library_queue_add(faces: Vec<FaceKeyDto>, confirmed: bool) -> Result<LibraryEnqueueDto, CmdError>;
            async library_queue_resume() -> Result<LibraryQueueDto, CmdError>;
            async gf_managed_folder() -> Result<GfFolderDto, CmdError>;
            async adobe_fonts_list() -> Result<AdobeStateDto, CmdError>;
            async adobe_fonts_refresh() -> Result<AdobeStateDto, CmdError>;
            async adobe_open_creative_cloud() -> Result<(), CmdError>;
            async gf_auto_recent() -> Result<Vec<GfAutoFetchedDto>, CmdError>;
            async gf_auto_undo(family: String) -> Result<GfUndoDto, CmdError>;
        }
    };
}

#[doc(hidden)]
#[macro_export]
macro_rules! __command_table {
    (@async async) => { true };
    (@async sync) => { false };
    ($( $kind:ident $name:ident ( $( $arg:ident : $ty:ty ),* ) -> $ret:ty ; )*) => {
        pub const COMMANDS: &[$crate::commands::CommandSig] = &[
            $( $crate::commands::CommandSig {
                name: stringify!($name),
                args: &[ $( (stringify!($arg), stringify!($ty)) ),* ],
                result: stringify!($ret),
                is_async: $crate::__command_table!(@async $kind),
            } ),*
        ];
    };
}

#[doc(hidden)]
#[macro_export]
macro_rules! __command_handler {
    ($( $kind:ident $name:ident ( $( $arg:ident : $ty:ty ),* ) -> $ret:ty ; )*) => {
        tauri::generate_handler![ $( $crate::commands::$name ),* ]
    };
}

/// `invoke_handler` của app (cũng dùng trong test với `mock_builder`).
#[macro_export]
macro_rules! app_handler {
    () => {
        $crate::command_list!(__command_handler)
    };
}

command_list!(__command_table);

/// Chạy `f` ngoài luồng async của Tauri (SQLite, đĩa, CPU) rồi trả kết quả.
pub async fn blocking<T, F>(state: &State<'_, Arc<AppState>>, f: F) -> Result<T, CmdError>
where
    T: Send + 'static,
    F: FnOnce(&Arc<AppState>) -> Result<T, CmdError> + Send + 'static,
{
    let st = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || f(&st))
        .await
        .map_err(|e| CmdError::internal(format!("tác vụ nền lỗi: {e}")))?
}

/// Lưu PNG do UI vẽ: Rust mở hộp thoại lưu (lọc .png, ép đuôi), JS không cần quyền dialog/fs.
#[tauri::command]
pub async fn save_png<R: tauri::Runtime>(app: tauri::AppHandle<R>, suggested_name: String, png_base64: String) -> Result<Option<String>, CmdError> {
    use tauri_plugin_dialog::DialogExt;
    tauri::async_runtime::spawn_blocking(move || {
        crate::services::export::save_png_with(&suggested_name, &png_base64, &|name| {
            app.dialog()
                .file()
                .add_filter("PNG", &["png"])
                .set_file_name(name)
                .blocking_save_file()
                .and_then(|p| p.into_path().ok())
        })
    })
    .await
    .map_err(|e| CmdError::internal(format!("tác vụ nền lỗi: {e}")))?
}

/// Thông báo macOS cho mục mới của trung tâm thông báo. Chỉ hiện khi cửa sổ chính không ở trước; JS không cần quyền của plugin này.
#[tauri::command]
pub async fn system_notify<R: tauri::Runtime>(app: tauri::AppHandle<R>, title: String, body: String) -> Result<bool, CmdError> {
    use tauri::Manager;
    use tauri_plugin_notification::NotificationExt;
    let focused = app.get_webview_window("main").and_then(|w| w.is_focused().ok());
    // QA chỉ có ở bản debug: chuỗi biến môi trường không được nằm trong bản release.
    #[cfg(debug_assertions)]
    let qa = std::env::var_os("FONTATLAS_QA_SCRIPT").is_some();
    #[cfg(not(debug_assertions))]
    let qa = false;
    crate::services::notify::notify_with(&title, &body, focused, qa, &|t, b| app.notification().builder().title(t).body(b).show().map_err(|e| e.to_string()))
}

/// Mở `THIRD-PARTY-NOTICES.txt` (đóng gói trong Resources của app) bằng ứng dụng mặc định; bản dev thì dùng file trong cây nguồn.
#[tauri::command]
pub async fn open_third_party_notices<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> Result<(), CmdError> {
    use tauri::Manager;
    let mut cands: Vec<std::path::PathBuf> = Vec::new();
    if let Ok(d) = app.path().resource_dir() { cands.push(d.join("THIRD-PARTY-NOTICES.txt")); cands.push(d.join("resources").join("THIRD-PARTY-NOTICES.txt")); }
    #[cfg(debug_assertions)]
    cands.push(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("resources").join("THIRD-PARTY-NOTICES.txt"));
    let path = cands.into_iter().find(|p| p.is_file()).ok_or_else(|| CmdError::not_found("THIRD-PARTY-NOTICES.txt"))?;
    tauri_plugin_opener::open_path(path, None::<&str>).map_err(|e| CmdError::internal(format!("không mở được file giấy phép: {e}")))
}

#[tauri::command]
pub fn startup_status(state: State<'_, Arc<AppState>>) -> Result<BootStatusDto, CmdError> {
    Ok(boot::snapshot(&state))
}

#[tauri::command]
pub async fn boot_subscribe<R: tauri::Runtime>(
    state: State<'_, Arc<AppState>>,
    on_event: Channel<BootEvent>,
    subscriber: Option<String>,
    webview: tauri::Webview<R>,
) -> Result<(), CmdError> {
    // đăng ký TRƯỚC rồi mới gửi pha hiện tại (có thể trùng, không mất `Ready` rơi giữa hai bước)
    let ch = on_event.clone();
    state
        .hubs
        .boot
        .subscribe_keyed(&sub_key(webview.label(), subscriber.as_deref(), "boot"), Box::new(move |e| on_event.send(e).is_ok()));
    let _ = ch.send(BootEvent::Phase {
        phase: boot::snapshot(&state).phase,
    });
    Ok(())
}

#[tauri::command]
pub async fn onboarding_state(state: State<'_, Arc<AppState>>) -> Result<OnboardingDto, CmdError> {
    blocking(&state, |s| onboarding::onboarding_state(s)).await
}

#[tauri::command]
pub async fn set_onboarding_step(
    state: State<'_, Arc<AppState>>,
    step: Option<String>,
) -> Result<(), CmdError> {
    blocking(&state, move |s| onboarding::set_onboarding_step(s, step)).await
}

#[tauri::command]
pub async fn legacy_import(state: State<'_, Arc<AppState>>) -> Result<LegacyStateDto, CmdError> {
    blocking(&state, boot::legacy_import).await
}

#[tauri::command]
pub async fn legacy_retry(state: State<'_, Arc<AppState>>) -> Result<LegacyStateDto, CmdError> {
    blocking(&state, boot::legacy_import).await
}

macro_rules! cmd {
    ($(#[$m:meta])* $name:ident ( $($arg:ident : $ty:ty),* ) -> $ret:ty => |$s:ident| $body:expr) => {
        $(#[$m])*
        #[tauri::command]
        pub async fn $name(state: State<'_, Arc<AppState>> $(, $arg: $ty)*) -> Result<$ret, CmdError> {
            blocking(&state, move |$s| $body).await
        }
    };
}

cmd!(query_faces(q: FaceQueryDto) -> FacePageDto => |s| library::query_faces(s, &q));
cmd!(family_groups(q: FaceQueryDto) -> Vec<FamilyGroupDto> => |s| library::family_groups(s, &q));
cmd!(get_family_styles(family: String) -> Vec<FamilyStyleDto> => |s| library::get_family_styles(s, &family));
cmd!(set_favorite(face: FaceKeyDto, on: bool) -> () => |s| library::set_favorite(s, &face, on));
cmd!(list_collections() -> Vec<CollectionDto> => |s| library::list_collections(s));
cmd!(list_font_lists() -> Vec<CollectionDto> => |s| library::list_collections(s));
cmd!(create_collection(name: String, color: Option<String>) -> CollectionDto => |s| library::create_collection(s, &name, color.as_deref()));
cmd!(create_font_list(name: String, color: Option<String>) -> CollectionDto => |s| library::create_collection(s, &name, color.as_deref()));
cmd!(create_smart_set(name: String, color: Option<String>, rules: RuleGroupDto) -> CollectionDto => |s| crate::services::smart_sets::create(s, &name, color.as_deref(), &rules));
cmd!(update_smart_set(id: i64, rules: RuleGroupDto) -> CollectionDto => |s| crate::services::smart_sets::update(s, id, &rules));
cmd!(smart_set_rules(id: i64) -> Option<RuleGroupDto> => |s| crate::services::smart_sets::rules(s, id));
cmd!(preview_smart_rules(rules: RuleGroupDto) -> SmartPreviewDto => |s| crate::services::smart_sets::preview_dto(s, &rules));
cmd!(rename_collection(id: i64, name: String) -> () => |s| library::rename_collection(s, id, &name));
cmd!(rename_font_list(id: i64, name: String) -> () => |s| library::rename_collection(s, id, &name));
cmd!(delete_collection(id: i64) -> () => |s| library::delete_collection(s, id));
cmd!(delete_font_list(id: i64) -> DeletedFontListDto => |s| library::delete_font_list(s, id));
cmd!(restore_font_list(token: String) -> CollectionDto => |s| library::restore_font_list(s, &token));
cmd!(add_to_collection(id: i64, faces: Vec<FaceKeyDto>) -> () => |s| library::add_to_collection(s, id, &faces));
cmd!(add_to_font_list(id: i64, faces: Vec<FaceKeyDto>) -> () => |s| library::add_to_collection(s, id, &faces));
cmd!(remove_from_collection(id: i64, faces: Vec<FaceKeyDto>) -> () => |s| library::remove_from_collection(s, id, &faces));
cmd!(remove_from_font_list(id: i64, faces: Vec<FaceKeyDto>) -> () => |s| library::remove_from_collection(s, id, &faces));
cmd!(list_tags() -> Vec<TagDto> => |s| library::list_tags(s));
cmd!(system_tag_catalog() -> Vec<SystemTagGroupDto> => |_s| Ok(library::system_tag_catalog()));
cmd!(tags_of(face: FaceKeyDto) -> Vec<TagDto> => |s| library::tags_of(s, &face));
cmd!(create_tag(name: String) -> TagDto => |s| library::create_tag(s, &name));
cmd!(rename_tag(id: i64, name: String) -> TagDto => |s| library::rename_tag(s, id, &name));
cmd!(delete_tag(id: i64) -> u32 => |s| library::delete_tag(s, id));
cmd!(tag_faces(tag_id: i64, faces: Vec<FaceKeyDto>) -> () => |s| library::tag_faces(s, tag_id, &faces));
cmd!(untag_faces(tag_id: i64, faces: Vec<FaceKeyDto>) -> () => |s| library::untag_faces(s, tag_id, &faces));
cmd!(list_problems() -> Vec<ProblemDto> => |s| library::list_problems(s));
cmd!(name_clashes() -> Vec<NameClashDto> => |s| library::name_clashes(s));
cmd!(retry_problems() -> u32 => |s| library::retry_problems(s));
cmd!(reveal_in_finder(face: FaceKeyDto) -> () => |s| system::reveal_in_finder(s, &face, &|p| {
    tauri_plugin_opener::reveal_item_in_dir(p).map_err(|e| e.to_string())
}));
cmd!(backup_user_db() -> String => |s| system::backup_user_db(s));
cmd!(auto_status() -> AutoStatusDto => |s| auto::status(s));
cmd!(auto_set_enabled(on: bool) -> AutoStatusDto => |s| auto::set_enabled(s, on));
cmd!(auto_install(target: AutoTargetDto) -> AutoStatusDto => |s| auto::install(s, target));
cmd!(auto_remove(target: AutoTargetDto) -> AutoStatusDto => |s| auto::remove(s, target));
cmd!(auto_log(limit: Option<u32>) -> Vec<AutoLogDto> => |s| auto::log(s, limit));
cmd!(auto_forget_key() -> AutoStatusDto => |s| auto::forget_key(s));
cmd!(auto_probe() -> AutoStatusDto => |s| auto::probe(s));
cmd!(gf_catalog_status() -> GfCatalogStatusDto => |s| Ok(gf::catalog_status(s)));
cmd!(gf_catalog_refresh(force: bool) -> GfCatalogStatusDto => |s| gf::catalog_refresh_manual(s, force).map_err(CmdError::from));
cmd!(query_families(query: FamilyQueryDto) -> FamilyPageDto => |s| family_cards::query_families(s, &query));
cmd!(facets_families(query: FamilyQueryDto) -> FamilyFacetsDto => |s| family_cards::facets_families(s, &query));
cmd!(get_family_card(key: FamilyKeyDto) -> FamilyCardDto => |s| family_cards::get_family_card(s, &key));
cmd!(set_family_favorite(key: FamilyKeyDto, on: bool) -> () => |s| family_cards::set_family_favorite(s, &key, on));
cmd!(tag_families(req: FamilyTagReqDto) -> () => |s| family_cards::tag_families(s, req.tag_id, &req.keys, true));
cmd!(untag_families(req: FamilyTagReqDto) -> () => |s| family_cards::tag_families(s, req.tag_id, &req.keys, false));
cmd!(activate_family(key: FamilyKeyDto, proceed: Option<bool>) -> FamilyActivationDto => |s| family_cards::activate_family(s, &key, true, proceed.unwrap_or(false)));
cmd!(deactivate_family(key: FamilyKeyDto) -> FamilyActivationDto => |s| family_cards::activate_family(s, &key, false, false));
cmd!(get_ai_activate() -> bool => |s| ai_control::enabled(s));
cmd!(set_ai_activate(on: bool) -> () => |s| ai_control::set_enabled(s, on));
cmd!(list_ai_log(offset: u32, limit: u32) -> AiLogPageDto => |s| ai_control::list_log(s, offset, limit));
cmd!(list_ai_share_log(limit: u32) -> Vec<AiShareEntryDto> => |s| ai_control::list_share_log(s, limit));
cmd!(clear_ai_log() -> () => |s| ai_control::clear_log(s));
cmd!(undo_ai_activation(log_id: i64) -> AiLogEntryDto => |s| ai_control::undo(s, log_id));
cmd!(preview_family_style(key: FamilyKeyDto, style_index: u32, ticket: Option<String>, priority: Option<PreviewPriorityDto>) -> FamilyStylePreviewDto => |s| family_cards::preview_family_style(s, &key, style_index, ticket.as_deref(), priority));
cmd!(gf_preview_cancel(tickets: Vec<String>) -> u32 => |s| Ok(gf::preview_cancel(s, &tickets)));
cmd!(gf_catalog_search(query: GfSearchDto) -> GfSearchPageDto => |s| gf::catalog_search(s, &query).map_err(CmdError::from));
cmd!(gf_family_detail(family: String) -> GfDetailDto => |s| gf::family_detail(s, &family).map_err(CmdError::from));
cmd!(gf_face_tags(face: FaceKeyDto) -> Option<GfFaceTagsDto> => |s| crate::services::gf_tags::face_tags(s, &face));
cmd!(gf_family_tags(family: String) -> Vec<GfTagDto> => |s| Ok(crate::services::gf_tags::family_tags(s, &family)));
cmd!(gf_tag_facets(q: FaceQueryDto) -> Vec<GfTagCountDto> => |s| crate::services::gf_tags::facets(s, &q));
cmd!(gf_untagged_count(q: FaceQueryDto) -> u32 => |s| crate::services::gf_tags::untagged_count(s, &q));
cmd!(fex_detect() -> Option<FexDetectDto> => |s| Ok(crate::services::fex_import::detect_auto(s)));
cmd!(fex_preview(path: String) -> FexReportDto => |s| crate::services::fex_import::preview(s, &path));
cmd!(fex_import(path: String) -> FexReportDto => |s| crate::services::fex_import::import(s, &path));
cmd!(fex_undo(token: String) -> FexUndoDto => |s| crate::services::fex_import::undo(s, &token));
cmd!(maker_facets(q: FaceQueryDto, kind: MakerKindDto, search: Option<String>) -> Vec<MakerCountDto> => |s| library::maker_facets(s, &q, kind, search));
cmd!(personality_info() -> PersonalityInfoDto => |s| crate::services::personality::info(s));
cmd!(personality_facets(q: FaceQueryDto) -> Vec<PersonalityFacetDto> => |s| crate::services::personality::facets(s, &q));
cmd!(gf_measure_status() -> GfMeasureStatusDto => |s| crate::services::gf_measure::status(s));
cmd!(gf_measure_set(on: bool) -> GfMeasureStatusDto => |s| crate::services::gf_measure::set_consent(s, on));
cmd!(gf_measure_clear_cache() -> () => |s| crate::services::gf_measure::clear_cache(s));
cmd!(gf_preview_fetch(families: Vec<String>) -> Vec<GfPreviewDto> => |s| gf::preview_fetch(s, &families).map_err(CmdError::from));
cmd!(gf_download(family: String, activate: bool, auto: Option<bool>) -> String => |s| gf::gf_download(s, &family, activate, auto.unwrap_or(false)).map_err(CmdError::from));
cmd!(gf_cancel_download(family: String) -> bool => |s| Ok(gf::cancel_family(s, &family)));
cmd!(gf_deactivate(family: String) -> () => |s| gf::deactivate_family(s, &family).map_err(CmdError::from));
cmd!(gf_remove_download(family: String) -> GfRemoveDto => |s| gf::remove_download(s, &family).map_err(CmdError::from));
cmd!(gf_undo_remove(undo_token: String) -> () => |s| gf::undo_remove(s, &undo_token).map_err(CmdError::from));
cmd!(gf_updates_list() -> Vec<GfUpdateDto> => |s| gf::updates_list(s).map_err(CmdError::from));
cmd!(gf_update(family: String) -> String => |s| gf::update_family(s, &family).map_err(CmdError::from));
cmd!(backup_status() -> BackupStatusDto => |s| backup::status(s));
cmd!(update_status() -> UpdateStatusDto => |s| Ok(update::status(s)));
cmd!(update_check() -> UpdateStatusDto => |s| update::check(s, false));
cmd!(update_download() -> UpdateStatusDto => |s| update::download(s));
cmd!(update_install() -> () => |s| update::install(s));
cmd!(backup_now() -> BackupItemDto => |s| backup::now(s));
cmd!(backup_restore(id: String, remap: Option<Vec<PathRemapDto>>) -> BackupRestoreDto => |s| backup::restore(s, &id, remap.as_deref().unwrap_or(&[])));
cmd!(library_adopt_preview() -> AdoptPreviewDto => |s| library_adopt::preview(s));
cmd!(library_adopt_organized() -> AdoptResultDto => |s| library_adopt::apply(s));
cmd!(library_status() -> LibraryStatusDto => |s| library_ops::status(s));
cmd!(library_move(new_path: String) -> String => |s| library_move::start(s, &new_path));
cmd!(library_check_location(path: String) -> LibraryLocationCheckDto => |s| library_ops::check_location(s, &path));
cmd!(library_sync_preview(source_id: i64) -> LibrarySyncPreviewDto => |s| library_ops::sync_preview(s, source_id));
cmd!(library_sync(source_id: i64) -> String => |s| library_ops::sync(s, source_id));
cmd!(source_set_auto_sync(source_id: i64, on: bool) -> () => |s| library_ops::set_auto_sync(s, source_id, on));
cmd!(library_copy_folder(path: String) -> String => |s| library_ops::copy_folder(s, &path));
cmd!(library_import_files(paths: Vec<String>) -> LibraryImportDto => |s| library_ops::import_files(s, &paths));
cmd!(task_pause(id: String) -> bool => |s| Ok(s.tasks.pause(&id)));
cmd!(task_resume(id: String) -> bool => |s| Ok(s.tasks.resume(&id)));
cmd!(library_queue_add(faces: Vec<FaceKeyDto>, confirmed: bool) -> LibraryEnqueueDto => |s| library_copy::queue_faces(s, &faces, confirmed));
cmd!(library_queue_resume() -> LibraryQueueDto => |s| library_copy::resume(s));
cmd!(gf_managed_folder() -> GfFolderDto => |s| Ok(gf::managed_folder(s)));
cmd!(adobe_fonts_list() -> AdobeStateDto => |s| Ok(gf::adobe_state(s)));
cmd!(adobe_fonts_refresh() -> AdobeStateDto => |s| {
    gf::adobe_refresh(s);
    Ok(gf::adobe_state(s))
});
cmd!(adobe_open_creative_cloud() -> () => |_s| crate::services::adobe_watch::open_creative_cloud());
cmd!(gf_auto_recent() -> Vec<GfAutoFetchedDto> => |s| Ok(online::recent_dtos(s)));
cmd!(gf_auto_undo(family: String) -> GfUndoDto => |s| online::undo(s, &family).map(|n| GfUndoDto { undone: n as u32 }));
cmd!(ai_apps_status() -> Vec<AiAppStatusDto> => |s| ai_connect::ai_apps_status(s));
cmd!(ai_connect_preview(app_id: AiAppIdDto, action: AiActionDto) -> AiPreviewDto => |s| ai_connect::ai_connect_preview(s, app_id, action));
cmd!(ai_connect_apply(token: String) -> AiApplyDto => |s| ai_connect::ai_connect_apply(s, &token));
cmd!(ai_config_snippet() -> String => |s| ai_connect::ai_config_snippet(s));
cmd!(ai_presence() -> AiPresenceDto => |s| Ok(crate::services::ai_presence::snapshot(s)));
cmd!(disk_free(target: String) -> u64 => |s| system::disk_free(s, &target));
cmd!(get_ui_state() -> UiStateDto => |s| system::get_ui_state(s));
cmd!(set_ui_state(state: UiStateDto) -> () => |s| system::set_ui_state(s, &state));
cmd!(get_setting(key: String) -> Option<String> => |s| system::get_setting(s, &key));
cmd!(set_setting(key: String, value: String) -> () => |s| system::set_setting(s, &key, &value));
cmd!(get_face(face: FaceKeyDto, lang: LangDto) -> FaceDetailDto => |s| analysis::get_face(s, &face, lang));
cmd!(similar(face: FaceKeyDto, opts: SimilarOptsDto) -> Vec<SimilarHitDto> => |s| analysis::similar(s, &face, &opts));
cmd!(similar_faces(face: FaceKeyDto, opts: SimilarOptsDto, q: FaceQueryDto) -> FacePageDto => |s| analysis::similar_faces(s, &face, &opts, &q));
cmd!(similar_families(face: FaceKeyDto, opts: SimilarOptsDto, q: FaceQueryDto) -> SimilarFamilyPageDto => |s| analysis::similar_families(s, &face, &opts, &q));
cmd!(axis_stats(q: FaceQueryDto) -> Vec<AxisStatsDto> => |s| analysis::axis_stats(s, &q));
cmd!(axis_histogram(q: FaceQueryDto, bins: u32) -> Vec<AxisHistogramDto> => |s| analysis::axis_histograms(s, &q, bins));
cmd!(class_facets(q: FaceQueryDto) -> Vec<ClassFacetDto> => |s| analysis::class_facets(s, &q));
cmd!(anatomy_facets(q: FaceQueryDto) -> Vec<AnatomyFacetDto> => |s| analysis::anatomy_facets(s, &q));
cmd!(filter_facets(q: FaceQueryDto) -> FilterFacetsDto => |s| library::filter_facets(s, &q));
cmd!(pair_candidates(face: FaceKeyDto, opts: PairOptsDto) -> Vec<PairCandidateDto> => |s| analysis::pair_candidates(s, &face, &opts));
cmd!(role_fit(face: FaceKeyDto, role: RoleRefDto, project_vi: Option<bool>) -> RoleFitDto => |s| suggest::role_fit(s, &face, &role, project_vi.unwrap_or(false)));
cmd!(role_fit_faces(role: RoleRefDto, opts: RoleFitListOptsDto) -> RoleFitPageDto => |s| suggest::role_fit_faces(s, &role, &opts));
cmd!(suggest_partners(anchor: FaceKeyDto, req: SuggestPartnersReqDto) -> PartnerPageDto => |s| suggest_pair::suggest_partners(s, &anchor, &req));
cmd!(desk_suggest(req: DeskSuggestReqDto) -> DeskPageDto => |s| suggest_pair::desk_suggest(s, &req));
cmd!(suggest_combos(req: SuggestCombosReqDto) -> Vec<ComboSuggestionDto> => |s| suggest_pair::suggest_combos(s, &req));
cmd!(record_view(face: FaceKeyDto) -> () => |s| suggest::record_view(s, &face));
cmd!(recent_views(limit: u32) -> Vec<RecentViewDto> => |s| suggest::recent_views(s, limit));
cmd!(clear_recent_views() -> u32 => |s| suggest::clear_recent_views(s));
cmd!(assess_pair(a: FaceKeyDto, b: FaceKeyDto, opts: PairOptsDto) -> PairCandidateDto => |s| analysis::assess_pair(s, &a, &b, &opts));
cmd!(reveal_location(path: String) -> () => |s| system::reveal_location(s, &path, &|p| {
    tauri_plugin_opener::reveal_item_in_dir(p).map_err(|e| e.to_string())
}));
cmd!(reveal_backups() -> () => |s| system::reveal_backups(s, &|p| {
    tauri_plugin_opener::open_path(p, None::<&str>).map_err(|e| e.to_string())
}));
cmd!(reveal_source(source_id: i64) -> () => |s| system::reveal_source(s, source_id, &|p| {
    tauri_plugin_opener::reveal_item_in_dir(p).map_err(|e| e.to_string())
}));
cmd!(source_decline_cloud(source_id: i64) -> () => |s| cloud_download::decline(s, source_id));
cmd!(source_download_cloud(source_id: i64, on_progress: Channel<CloudDownloadProgressDto>) -> CloudDownloadReportDto => |s| {
    cloud_download::download_source(s, source_id, &mut |p| {
        let _ = on_progress.send(p);
    })
});
cmd!(import_paths_into(paths: Vec<String>, target: ImportTargetDto, on_progress: Channel<ImportProgressDto>) -> ImportResultDto => |s| {
    crate::services::import::import_paths_into(s, paths, &target, &mut |p| {
        let _ = on_progress.send(p);
    })
});
cmd!(remove_derived_copy(face: FaceKeyDto) -> RemoveDerivedResultDto => |s| crate::services::derived::remove_derived_copy(s, &face));
cmd!(restore_derived_copy(removal_id: i64) -> RestoreDerivedResultDto => |s| crate::services::derived::restore_derived_copy(s, removal_id));
cmd!(derived_copies_of(face: FaceKeyDto) -> Vec<DerivedCopyInfoDto> => |s| crate::services::derived::derived_copies_of(s, &face));
cmd!(derive_renamed_copy(face: FaceKeyDto) -> DerivedCopyDto => |s| crate::services::derived::derive_command(s, &face));
cmd!(organized_check_location(path: String) -> OrganizedLocationCheckDto => |s| crate::services::organized::check_location(s, &path));
cmd!(organized_status() -> OrganizedStatusDto => |s| crate::services::organized::status(s));
cmd!(organized_create(path: String) -> OrganizedStatusDto => |s| crate::services::organized::create(s, &path));
cmd!(organized_plan(scope: OrganizeScopeDto) -> OrganizePlanDto => |s| crate::services::organized::import_plan(s, &scope));
cmd!(organized_import(scope: OrganizeScopeDto, on_progress: Channel<OrganizeProgressDto>) -> OrganizeResultDto => |s| {
    crate::services::organized::import(s, &scope, &mut |p| {
        let _ = on_progress.send(p);
    })
});
cmd!(organized_cancel() -> bool => |s| Ok(crate::services::organized::cancel(s)));
cmd!(organized_resort_preview() -> ResortPlanDto => |s| crate::services::organized::resort_preview(s));
cmd!(organized_resort_apply() -> ResortResultDto => |s| crate::services::organized::resort_apply(s));
cmd!(organized_resort_undo(batch_id: i64) -> ResortResultDto => |s| crate::services::organized::resort_undo(s, batch_id));
cmd!(organized_snapshot_now() -> String => |s| crate::services::organized::snapshot_now(s));
cmd!(pack_inspect(path: String) -> PackInfoDto => |_s| crate::services::organized::pack_inspect(&path));
cmd!(pack_restore_stage(path: String, remap: Vec<PathRemapDto>) -> PackInfoDto => |s| crate::services::organized::pack_restore_stage(s, &path, &remap));
cmd!(pack_restore_pending() -> Option<PackInfoDto> => |s| Ok(crate::services::organized::pack_restore_pending(s)));
cmd!(pack_restore_cancel() -> bool => |s| Ok(crate::services::organized::pack_restore_cancel(s)));
cmd!(import_paths_cancel() -> bool => |s| Ok(crate::services::import::cancel_import(s)));
cmd!(source_download_cancel(source_id: i64) -> bool => |s| Ok(cloud_download::cancel_download(s, source_id)));
cmd!(lang_recent() -> Vec<String> => |s| langs::lang_recent(s));
cmd!(lang_recent_push(code: String) -> Vec<String> => |s| langs::lang_recent_push(s, &code));
cmd!(duplicate_case(case_id: i64, name: String) -> CaseDto => |s| cases::duplicate_case(s, case_id, &name));
cmd!(export_faces_to_folder(faces: Vec<FaceKeyDto>, dest: String, opts: ExportOptsDto) -> ExportResultDto => |s| crate::services::export_faces::export_faces_to_folder(s, &faces, &dest, &opts));
cmd!(language_list(q: FaceQueryDto) -> LangListDto => |s| langs::language_list(s, &q));
cmd!(lang_coverage(face_id: i64, code: String) -> LangCoverageDto => |s| langs::lang_coverage(s, face_id, &code));
cmd!(duplicate_groups(q: FaceQueryDto) -> Vec<DuplicateGroupDto> => |s| duplicates::duplicate_groups(s, &q));
cmd!(duplicate_summary(q: FaceQueryDto) -> DuplicateSummaryDto => |s| duplicates::duplicate_summary(s, &q));
cmd!(resolve_preview(scope: ResolveScopeDto, q: FaceQueryDto) -> ResolvePlanDto => |s| dup_resolve::resolve_preview(s, &scope, &q));
cmd!(resolve_apply(req: ResolveRequestDto) -> ResolveResultDto => |s| dup_resolve::resolve_apply(s, &req, &|p| crate::trash::trash_for(s, p), dup_resolve::now_ms()));
cmd!(resolve_undo(ids: Vec<i64>) -> ResolveResultDto => |s| dup_resolve::resolve_undo(s, &ids, dup_resolve::now_ms()));
cmd!(resolve_list(include_undone: bool) -> Vec<ResolutionDto> => |s| dup_resolve::resolve_list(s, include_undone));
cmd!(duplicate_ignore(kind: DuplicateKindDto, key: String) -> () => |s| duplicates::duplicate_ignore(s, kind, &key, dup_resolve::now_ms()));
cmd!(duplicate_unignore(kind: DuplicateKindDto, key: String) -> () => |s| duplicates::duplicate_unignore(s, kind, &key));
cmd!(duplicate_ignored() -> Vec<IgnoredGroupDto> => |s| duplicates::duplicate_ignored(s));
cmd!(source_priority() -> Vec<i64> => |s| dup_resolve::source_priority(s));
cmd!(set_source_priority(ids: Vec<i64>) -> Vec<i64> => |s| dup_resolve::set_source_priority(s, &ids));
cmd!(compare_faces(faces: Vec<FaceKeyDto>, opts: CompareOptsDto) -> CompareDto => |s| compare::compare_faces(s, &faces, &opts));
cmd!(pair_these(faces: Vec<FaceKeyDto>, opts: PairTheseOptsDto) -> Vec<PairComboDto> => |s| compare::pair_these(s, &faces, &opts));
cmd!(save_pair(pair: NewPairDto) -> i64 => |s| pairs::save_pair(s, &pair));
cmd!(list_pairs(collection_id: Option<i64>) -> Vec<SavedPairDto> => |s| pairs::list_pairs(s, collection_id));
cmd!(delete_pair(id: i64) -> () => |s| pairs::delete_pair(s, id));
cmd!(set_classification_override(over: ClassificationOverrideDto) -> () => |s| analysis::set_classification_override(s, &over));
cmd!(clear_classification_override(face: FaceKeyDto) -> () => |s| analysis::clear_classification_override(s, &face));
cmd!(describe(text: String) -> DescribeDto => |s| Ok(describe::describe(s, &text)));
cmd!(create_case(name: Option<String>, brief: Option<BriefDto>, settings: Option<CaseSettingsDto>) -> CaseDto => |s| cases::create_case(s, name.as_deref(), brief.as_ref(), settings.as_ref()));
cmd!(create_pairing(name: Option<String>, brief: Option<BriefDto>, settings: Option<CaseSettingsDto>) -> CaseDto => |s| cases::create_case(s, name.as_deref(), brief.as_ref(), settings.as_ref()));
cmd!(list_cases(include_deleted: bool) -> Vec<CaseSummaryDto> => |s| cases::list_cases(s, include_deleted));
cmd!(list_pairings(include_deleted: bool) -> Vec<CaseSummaryDto> => |s| cases::list_cases(s, include_deleted));
cmd!(open_case(id: i64) -> CaseDto => |s| cases::open_case(s, id));
cmd!(open_pairing(id: i64) -> CaseDto => |s| cases::open_case(s, id));
cmd!(get_case(id: i64) -> CaseDto => |s| cases::get_case(s, id));
cmd!(get_pairing(id: i64) -> CaseDto => |s| cases::get_case(s, id));
cmd!(update_case(id: i64, patch: CasePatchDto) -> CaseDto => |s| cases::update_case(s, id, &patch));
cmd!(update_pairing(id: i64, patch: CasePatchDto) -> CaseDto => |s| cases::update_case(s, id, &patch));
cmd!(delete_case(id: i64) -> () => |s| cases::delete_case(s, id));
cmd!(delete_pairing(id: i64) -> () => |s| cases::delete_case(s, id));
cmd!(restore_case(id: i64) -> CaseDto => |s| cases::restore_case(s, id));
cmd!(restore_pairing(id: i64) -> CaseDto => |s| cases::restore_case(s, id));
cmd!(add_to_case(case_id: Option<i64>, faces: Vec<FaceKeyDto>, origin: Option<CaseOriginDto>) -> AddToCaseDto => |s| cases::add_to_case(s, case_id, &faces, origin));
cmd!(add_to_pairing(pairing_id: Option<i64>, faces: Vec<FaceKeyDto>, origin: Option<CaseOriginDto>) -> AddToCaseDto => |s| cases::add_to_case(s, pairing_id, &faces, origin));
cmd!(remove_from_case(case_id: i64, faces: Vec<FaceKeyDto>) -> u32 => |s| cases::remove_from_case(s, case_id, &faces));
cmd!(remove_from_pairing(pairing_id: i64, faces: Vec<FaceKeyDto>) -> u32 => |s| cases::remove_from_case(s, pairing_id, &faces));
cmd!(create_combo(case_id: i64, name: Option<String>, from_combo: Option<i64>) -> ComboDto => |s| cases::create_combo(s, case_id, name.as_deref(), from_combo));
cmd!(update_combo(id: i64, patch: ComboPatchDto) -> ComboDto => |s| cases::update_combo(s, id, &patch));
cmd!(delete_combo(id: i64) -> () => |s| cases::delete_combo(s, id));
cmd!(reorder_combos(case_id: i64, ids: Vec<i64>) -> () => |s| cases::reorder_combos(s, case_id, &ids));
cmd!(set_combo_slot(combo_id: i64, role: ComboRoleDto, face: Option<FaceKeyDto>, note: Option<String>, style: Option<serde_json::Value>) -> ComboDto => |s| cases::set_combo_slot(s, combo_id, role, face.as_ref(), note.as_deref(), style.as_ref()));
cmd!(add_combo_role(combo_id: i64, name: String) -> ComboDto => |s| cases::add_combo_role(s, combo_id, &name));
cmd!(remove_combo_role(combo_id: i64, role: ComboRoleDto) -> ComboDto => |s| cases::remove_combo_role(s, combo_id, &role));
cmd!(rename_combo_role(combo_id: i64, role: ComboRoleDto, new_name: String) -> ComboDto => |s| cases::rename_combo_role(s, combo_id, &role, &new_name));
cmd!(reorder_combo_roles(combo_id: i64, roles: Vec<ComboRoleDto>) -> ComboDto => |s| cases::reorder_combo_roles(s, combo_id, &roles));
cmd!(case_compare(case_id: i64, combo_ids: Vec<i64>, lang: LangDto) -> CaseCompareDto => |s| cases::case_compare(s, case_id, &combo_ids, lang));
cmd!(pairing_compare(pairing_id: i64, combo_ids: Vec<i64>, lang: LangDto) -> CaseCompareDto => |s| cases::case_compare(s, pairing_id, &combo_ids, lang));
cmd!(brief_starter(brief: BriefDto, case_id: Option<i64>) -> BriefStarterDto => |s| brief::brief_starter(s, &brief, case_id));
cmd!(open_case_from_peek(peek: PeekOpenDto) -> PeekOpenResultDto => |s| cases::open_case_from_peek(s, &peek));
cmd!(create_combos(case_id: i64, combos: Vec<NewComboDto>) -> Vec<ComboDto> => |s| cases::create_combos(s, case_id, &combos));
cmd!(get_settings() -> SettingsDto => |s| settings::get_settings(s));
cmd!(set_settings(patch: SettingsPatchDto) -> SettingsDto => |s| settings::set_settings(s, patch));
cmd!(model_status() -> ModelStatusDto => |s| Ok(model::model_status(s)));
cmd!(model_cancel() -> () => |s| {
    model::cancel_download(s);
    Ok(())
});
cmd!(model_remove() -> () => |s| model::remove(s));
cmd!(embed_status() -> EmbedStatusDto => |s| embed::embed_status(s));
cmd!(embed_pause() -> () => |s| {
    s.embed.pause();
    Ok(())
});
cmd!(embed_resume() -> () => |s| {
    s.embed.resume();
    Ok(())
});
cmd!(embed_failures() -> Vec<EmbedFailureDto> => |s| embed::embed_failures(s));
cmd!(anatomy_status() -> AnatomyStatusDto => |s| anatomy::status(s));
cmd!(face_anatomy(face: FaceKeyDto) -> FaceAnatomyDto => |s| anatomy::face_anatomy(s, &face));
cmd!(queue_pause_all() -> () => |s| {
    embed::pause_all(s);
    Ok(())
});
cmd!(queue_resume_all() -> () => |s| {
    embed::resume_all(s);
    Ok(())
});

#[tauri::command]
pub async fn model_download(
    state: State<'_, Arc<AppState>>,
    on_event: Channel<ModelEvent>,
) -> Result<(), CmdError> {
    state
        .hubs
        .model
        .subscribe_while(Box::new(move |e| on_event.send(e).is_ok()));
    blocking(&state, model::start_download).await
}

#[tauri::command]
pub async fn model_redownload(
    state: State<'_, Arc<AppState>>,
    on_event: Channel<ModelEvent>,
) -> Result<(), CmdError> {
    state
        .hubs
        .model
        .subscribe_while(Box::new(move |e| on_event.send(e).is_ok()));
    blocking(&state, model::redownload).await
}

#[tauri::command]
pub async fn embed_subscribe<R: tauri::Runtime>(
    state: State<'_, Arc<AppState>>,
    on_event: Channel<EmbedEvent>,
    subscriber: Option<String>,
    webview: tauri::Webview<R>,
) -> Result<(), CmdError> {
    let ch = on_event.clone();
    state
        .hubs
        .embed
        .subscribe_keyed(&sub_key(webview.label(), subscriber.as_deref(), "embed"), Box::new(move |e| on_event.send(e).is_ok()));
    if let Ok(status) = blocking(&state, |s| embed::embed_status(s)).await {
        let _ = ch.send(EmbedEvent::Status { status });
    }
    Ok(())
}

cmd!(activation_state() -> Vec<ActivationStateDto> => |s| activation::state_list(s));
cmd!(activation_preflight(faces: Vec<FaceKeyDto>) -> ActivationReportDto => |s| activation::preflight(s, &faces));
cmd!(activation_activate(faces: Vec<FaceKeyDto>, scope: Option<ScopeDto>, proceed: bool, on_progress: Channel<ProgressDto>) -> ActivationReportDto => |s| {
    s.library_copy.note_activity();
    let r = activation::activate(s, &faces, scope, proceed, &mut |p| {
        let _ = on_progress.send(p);
    })?;
    activation::queue_library_copies(s, &r);
    Ok(r)
});
cmd!(activation_list_replaced() -> Vec<ReplacedEntryDto> => |s| activation::list_replaced(s));
cmd!(activation_replace(faces: Vec<FaceKeyDto>, scope: Option<ScopeDto>, confirmed: Vec<ConfirmedConflictDto>, on_progress: Channel<ProgressDto>) -> ActivationReportDto => |s| {
    activation::replace(s, &faces, scope, &confirmed, &mut |p| {
        let _ = on_progress.send(p);
    })
});
cmd!(activation_restore_replaced(id: i64) -> RestoreOutcomeDto => |s| activation::restore_replaced(s, id));
cmd!(activation_activate_case(case_id: i64, scope: Option<ScopeDto>, proceed: bool, on_progress: Channel<ProgressDto>) -> CaseActivationDto => |s| {
    s.library_copy.note_activity();
    let r = activation::activate_case(s, case_id, scope, proceed, &mut |p| {
        let _ = on_progress.send(p);
    })?;
    activation::queue_library_copies(s, &r.report);
    Ok(r)
});
cmd!(activation_activate_pairing(pairing_id: i64, scope: Option<ScopeDto>, proceed: bool, on_progress: Channel<ProgressDto>) -> CaseActivationDto => |s| {
    s.library_copy.note_activity();
    let r = activation::activate_case(s, pairing_id, scope, proceed, &mut |p| {
        let _ = on_progress.send(p);
    })?;
    activation::queue_library_copies(s, &r.report);
    Ok(r)
});
cmd!(activation_activate_collection(collection_id: i64, scope: Option<ScopeDto>, proceed: bool, on_progress: Channel<ProgressDto>) -> ActivationReportDto => |s| {
    s.library_copy.note_activity();
    let r = activation::activate_collection(s, collection_id, scope, proceed, &mut |p| {
        let _ = on_progress.send(p);
    })?;
    activation::queue_library_copies(s, &r);
    Ok(r)
});
cmd!(activation_activate_font_list(font_list_id: i64, scope: Option<ScopeDto>, proceed: bool, on_progress: Channel<ProgressDto>) -> ActivationReportDto => |s| {
    s.library_copy.note_activity();
    let r = activation::activate_collection(s, font_list_id, scope, proceed, &mut |p| {
        let _ = on_progress.send(p);
    })?;
    activation::queue_library_copies(s, &r);
    Ok(r)
});
cmd!(activation_deactivate(faces: Vec<FaceKeyDto>, force: bool, on_progress: Channel<ProgressDto>) -> ActivationReportDto => |s| {
    activation::deactivate(s, &faces, force, &mut |p| {
        let _ = on_progress.send(p);
    })
});
cmd!(activation_deactivate_case(case_id: i64, on_progress: Channel<ProgressDto>) -> ActivationReportDto => |s| {
    activation::deactivate_case(s, case_id, &mut |p| {
        let _ = on_progress.send(p);
    })
});
cmd!(activation_deactivate_pairing(pairing_id: i64, on_progress: Channel<ProgressDto>) -> ActivationReportDto => |s| {
    activation::deactivate_case(s, pairing_id, &mut |p| {
        let _ = on_progress.send(p);
    })
});
cmd!(activation_deactivate_collection(collection_id: i64, on_progress: Channel<ProgressDto>) -> ActivationReportDto => |s| {
    activation::deactivate_collection(s, collection_id, &mut |p| {
        let _ = on_progress.send(p);
    })
});
cmd!(activation_deactivate_font_list(font_list_id: i64, on_progress: Channel<ProgressDto>) -> ActivationReportDto => |s| {
    activation::deactivate_collection(s, font_list_id, &mut |p| {
        let _ = on_progress.send(p);
    })
});
cmd!(activation_deactivate_all(on_progress: Channel<ProgressDto>) -> ActivationReportDto => |s| {
    activation::deactivate_all(s, &mut |p| {
        let _ = on_progress.send(p);
    })
});
cmd!(activation_keep_both(faces: Vec<FaceKeyDto>, scope: Option<ScopeDto>, on_progress: Channel<ProgressDto>) -> ActivationReportDto => |s| {
    s.library_copy.note_activity();
    let r = activation::keep_both(s, &faces, scope, &mut |p| {
        let _ = on_progress.send(p);
    })?;
    // Library chỉ chứa file GỐC của người dùng: kết quả keep_both mang hash của font gốc (không phải bản sao đổi tên)
    activation::queue_library_copies(s, &r);
    Ok(r)
});
cmd!(activation_set_keep(on: bool) -> () => |s| activation::set_keep(s, on));
cmd!(activation_vf_policy() -> VfPolicyDto => |s| activation::vf_policy(s));
cmd!(activation_set_vf_policy(policy: VfPolicyDto) -> () => |s| activation::set_vf_policy(s, policy));
cmd!(case_apps(case_id: i64) -> Vec<CaseAppDto> => |s| app_sets::case_apps(s, case_id));
cmd!(pairing_apps(pairing_id: i64) -> Vec<CaseAppDto> => |s| app_sets::case_apps(s, pairing_id));
cmd!(case_set_apps(case_id: i64, apps: Vec<CaseAppDto>) -> () => |s| app_sets::set_case_apps(s, case_id, &apps));
cmd!(pairing_set_apps(pairing_id: i64, apps: Vec<CaseAppDto>) -> () => |s| app_sets::set_case_apps(s, pairing_id, &apps));
cmd!(case_app_suppress(case_id: i64) -> () => |s| app_sets::case_app_suppress(s, case_id));
cmd!(pairing_app_suppress(pairing_id: i64) -> () => |s| app_sets::case_app_suppress(s, pairing_id));
cmd!(installed_apps() -> Vec<InstalledAppDto> => |_s| Ok(app_sets::installed_apps()));
cmd!(activation_availability(faces: Vec<FaceKeyDto>) -> Vec<AvailabilityDto> => |s| activation::availability(s, &faces));
cmd!(activation_set_scope(faces: Vec<FaceKeyDto>, scope: ScopeDto) -> ActivationReportDto => |s| activation::set_scope(s, &faces, scope));

#[tauri::command]
pub async fn activation_subscribe<R: tauri::Runtime>(
    state: State<'_, Arc<AppState>>,
    on_event: Channel<ActivationEvent>,
    subscriber: Option<String>,
    webview: tauri::Webview<R>,
) -> Result<(), CmdError> {
    state
        .hubs
        .activation
        .subscribe_keyed(&sub_key(webview.label(), subscriber.as_deref(), "activation"), Box::new(move |e| on_event.send(e).is_ok()));
    Ok(())
}

cmd!(preview_bump_generation() -> u64 => |s| preview::bump_generation(s));
cmd!(preview_prewarm(items: Vec<PreviewItemDto>) -> () => |s| preview::prewarm(s, &items));
cmd!(missing_chars(face: FaceKeyDto, chars: Vec<String>) -> Vec<String> => |s| preview::missing_chars(s, &face, &chars));
cmd!(preview_cache_info() -> PreviewCacheInfoDto => |s| preview::cache_info(s));
cmd!(clear_preview_cache() -> () => |s| preview::clear_cache(s));

#[tauri::command]
pub fn preview_info(state: State<'_, Arc<AppState>>) -> Result<PreviewInfoDto, CmdError> {
    preview::preview_info(&state)
}

cmd!(detect_font_managers() -> Vec<FontManagerDto> => |_s| Ok(system::detect_font_managers()));

#[tauri::command]
pub async fn list_sources(state: State<'_, Arc<AppState>>) -> Result<Vec<SourceDto>, CmdError> {
    blocking(&state, |s| sources::list_sources(s)).await
}

#[tauri::command]
pub async fn add_source(
    state: State<'_, Arc<AppState>>,
    path: String,
) -> Result<SourceDto, CmdError> {
    blocking(&state, move |s| sources::add_source(s, &path)).await
}

#[tauri::command]
pub async fn remove_source(
    state: State<'_, Arc<AppState>>,
    source_id: i64,
) -> Result<RemoveSourceReportDto, CmdError> {
    blocking(&state, move |s| sources::remove_source(s, source_id)).await
}

#[tauri::command]
pub async fn remove_source_preview(
    state: State<'_, Arc<AppState>>,
    source_id: i64,
) -> Result<RemoveSourceReportDto, CmdError> {
    blocking(&state, move |s| sources::remove_source_preview(s, source_id)).await
}

#[tauri::command]
pub async fn rebuild_library(state: State<'_, Arc<AppState>>) -> Result<RebuildLibraryReportDto, CmdError> {
    blocking(&state, sources::rebuild_library).await
}

#[tauri::command]
pub async fn reanalyze_faces(state: State<'_, Arc<AppState>>, faces: Vec<FaceKeyDto>) -> Result<ReanalyzeReportDto, CmdError> {
    blocking(&state, move |st| crate::services::reanalyze::reanalyze_faces(st, &faces)).await
}

#[tauri::command]
pub async fn rescan_sources(
    state: State<'_, Arc<AppState>>,
    source_ids: Option<Vec<i64>>,
) -> Result<(), CmdError> {
    blocking(&state, move |s| sources::rescan_sources(s, source_ids)).await
}

#[tauri::command]
pub async fn scan_pause(state: State<'_, Arc<AppState>>) -> Result<(), CmdError> {
    state.scans.pause(&state);
    Ok(())
}

#[tauri::command]
pub async fn scan_resume(state: State<'_, Arc<AppState>>) -> Result<(), CmdError> {
    state.scans.resume(&state);
    Ok(())
}

#[tauri::command]
pub async fn scan_cancel(state: State<'_, Arc<AppState>>) -> Result<(), CmdError> {
    state.scans.cancel_current();
    Ok(())
}

#[tauri::command]
pub fn scan_status(state: State<'_, Arc<AppState>>) -> Result<ScanStatusDto, CmdError> {
    Ok(state.scans.status())
}

#[tauri::command]
pub async fn scan_subscribe<R: tauri::Runtime>(
    state: State<'_, Arc<AppState>>,
    on_event: Channel<ScanEvent>,
    subscriber: Option<String>,
    webview: tauri::Webview<R>,
) -> Result<(), CmdError> {
    state
        .hubs
        .scan
        .subscribe_keyed(&sub_key(webview.label(), subscriber.as_deref(), "scan"), Box::new(move |e| on_event.send(e).is_ok()));
    Ok(())
}

/// Khoá đăng ký: nhãn webview + tên người nhận (mặc định = tên kênh). Hai nơi trong CÙNG webview muốn cùng một kênh thì truyền
/// `subscriber` khác nhau để không thay nhau; cùng khoá (reload/effect chạy lại) thì thay sink cũ.
#[doc(hidden)]
pub fn sub_key(label: &str, subscriber: Option<&str>, channel: &str) -> String {
    format!("{label}:{channel}:{}", subscriber.unwrap_or("default"))
}

/// Khay "Tác vụ": nhận sự kiện (đăng ký TRƯỚC, rồi `list_tasks`; FE bỏ sự kiện có rev ≤ rev của danh sách).
#[tauri::command]
pub async fn task_subscribe<R: tauri::Runtime>(state: State<'_, Arc<AppState>>, on_event: Channel<TaskEvent>, subscriber: Option<String>,
    webview: tauri::Webview<R>) -> Result<(), CmdError> {
    state.tasks.events.subscribe_keyed(&sub_key(webview.label(), subscriber.as_deref(), "task"), Box::new(move |e| on_event.send(e).is_ok()));
    Ok(())
}

/// Không chạm store/Index: chỉ đọc bảng việc trong bộ nhớ.
#[tauri::command]
pub async fn list_tasks(state: State<'_, Arc<AppState>>) -> Result<TaskListDto, CmdError> {
    Ok(state.tasks.list())
}

/// Đặt cờ huỷ và trả ngay (`false` = việc đã hết hoặc không huỷ được). Việc dừng ở ranh giới an toàn.
#[tauri::command]
pub async fn cancel_task(state: State<'_, Arc<AppState>>, id: String) -> Result<bool, CmdError> {
    Ok(state.tasks.cancel(&id))
}

#[tauri::command]
pub fn activation_caps(state: State<'_, Arc<AppState>>) -> Result<ActivationCapsDto, CmdError> {
    Ok(activation::caps(&state))
}

/// Bật/tắt kính thật (Liquid Glass) sau webview, dành cho màn hướng dẫn. Trả `true` khi kính đang hiện;
/// `false` = không có (macOS cũ, không phải macOS, hoặc đã tắt) và vibrancy `sidebar` được giữ/trả lại.
#[tauri::command]
pub fn set_window_glass(on: bool) -> Result<bool, CmdError> {
    Ok(crate::glass::apply(on))
}

/// Dựng lại vibrancy `sidebar` đúng MỘT view theo theme app (`Some(true)` tối, `Some(false)` sáng, `None` theo hệ thống). Gọi khi người dùng đổi theme và lúc khởi động:
/// không phụ thuộc `window.theme()` (có thể còn là theme cũ/hệ thống ngay sau `setTheme`).
#[tauri::command]
pub fn set_vibrancy_theme(dark: Option<bool>) -> Result<(), CmdError> {
    crate::glass::retheme(dark);
    Ok(())
}

/// Cài đặt macOS "Reduce transparency" (WKWebView không báo qua CSS); nền tảng khác luôn `false`.
#[tauri::command]
pub fn reduce_transparency() -> Result<bool, CmdError> {
    Ok(crate::glass::reduce_transparency())
}

/// QA bản debug: đo lớp kính/vibrancy của cửa sổ chính; `resize` = [rộng, cao] logic để đổi cỡ cửa sổ trước khi đo. Bản release không có thân đo (trả `debug_only`).
#[tauri::command]
pub fn glass_probe(resize: Option<Vec<f64>>) -> Result<GlassProbeDto, CmdError> {
    #[cfg(all(debug_assertions, target_os = "macos"))]
    {
        crate::glass::probe(match resize.as_deref() { Some([w, h]) => Some((*w, *h)), _ => None }).ok_or_else(|| CmdError::internal("không đọc được contentView"))
    }
    #[cfg(not(all(debug_assertions, target_os = "macos")))]
    {
        let _ = resize;
        Err(CmdError::new("debug_only", "chỉ có trong bản debug trên macOS"))
    }
}

/// Kiểm kỷ luật async trên `table` và mã nguồn `src` của commands.rs; trả danh sách vi phạm.
pub fn async_violations(table: &[CommandSig], src: &str) -> Vec<String> {
    let mut v = Vec::new();
    for c in table {
        let sync_def = format!("pub fn {}(", c.name);
        let async_def = format!("pub async fn {}(", c.name);
        if !c.is_async && !SYNC_OK.contains(&c.name) {
            v.push(format!(
                "{} khai báo sync nhưng không nằm trong SYNC_OK",
                c.name
            ));
        }
        // `cmd!(tên(` sinh `pub async fn tên(`
        let via_macro = format!("cmd!({}(", c.name);
        // lệnh generic theo Runtime (cần AppHandle<R> cho dialog): `pub async fn tên<R: …>(`
        let async_generic = format!("pub async fn {}<", c.name);
        if c.is_async && !src.contains(&async_def) && !src.contains(&async_generic) && !src.contains(&via_macro) {
            v.push(format!(
                "{} khai báo async trong bảng nhưng hàm không phải `pub async fn`",
                c.name
            ));
        }
        if !c.is_async && !src.contains(&sync_def) {
            v.push(format!(
                "{} khai báo sync trong bảng nhưng không thấy `pub fn`",
                c.name
            ));
        }
    }
    // mọi `#[tauri::command]` trần phải đi cùng hàm trong SYNC_OK
    let lines: Vec<&str> = src.lines().collect();
    for (i, l) in lines.iter().enumerate() {
        if l.trim() == "#[tauri::command]"
            && let Some(next) = lines.get(i + 1)
            && let Some(rest) = next.trim().strip_prefix("pub fn ")
        {
            let name = rest.split('(').next().unwrap_or("");
            if !SYNC_OK.contains(&name) {
                v.push(format!("{name}: lệnh đồng bộ ngoài SYNC_OK"));
            }
        }
    }
    v
}

#[cfg(test)]
mod sub_key_tests {
    use super::sub_key;

    #[test]
    fn the_key_is_label_channel_and_subscriber_so_two_consumers_in_one_webview_do_not_replace_each_other() {
        assert_eq!(sub_key("main", None, "scan"), "main:scan:default");
        assert_ne!(sub_key("main", None, "scan"), sub_key("main", Some("sidebar"), "scan"));
        assert_ne!(sub_key("main", None, "scan"), sub_key("main", None, "task"));
        assert_ne!(sub_key("main", None, "scan"), sub_key("other", None, "scan"));
    }
}

#[cfg(test)]
mod unique_command_tests {
    use super::COMMANDS;

    /// `generate_handler!` nhận tên trùng mà không báo lỗi biên dịch, nên kiểm ở đây.
    #[test]
    fn every_command_is_registered_once_and_delete_font_list_is_the_undoable_one() {
        let mut seen = std::collections::HashSet::new();
        for c in COMMANDS {
            assert!(seen.insert(c.name), "lệnh đăng ký hai lần: {}", c.name);
        }
        let del: Vec<_> = COMMANDS.iter().filter(|c| c.name == "delete_font_list").collect();
        assert_eq!(del.len(), 1);
        assert!(del[0].result.contains("DeletedFontListDto"), "{}", del[0].result);
    }
}
