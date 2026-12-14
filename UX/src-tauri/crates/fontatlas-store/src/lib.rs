//! fontatlas-store: library.db (dẫn xuất) + user.db (người dùng).
mod activation;
mod auto;
mod case_apps;
mod cases;
mod cloud;
mod analysis;
mod derived;
mod dup_resolve;
mod embed;
mod error;
mod fold;
mod gf_measure;
mod gftags;
mod ingest;
mod langs;
mod library;
mod makers;
mod name_clash;
mod legacy;
mod open;
mod organized;
mod pack;
mod overrides;
mod pairs;
mod recent;
mod query;
mod reanalyze;
mod release;
mod rescan;
mod schema;
mod traits;
mod user;

pub use activation::{
    ActivationReason, ActivationRow, ActivationScope, ActivationStatus, DesiredState, FaceName, FileLocation, FileTarget, NewReplaced, ReplacedRow,
    PrunedReasons,
    add_activation_reason_tx, put_activation_tx, remove_activation_reason_tx,
};
pub use auto::{AutoApp, AutoLogEntry, AutoLogRow, AUTO_LOG_DEDUPE_MS, AUTO_LOG_KEEP};
pub use analysis::{DupRow, StoredAnalysis};
pub use case_apps::{CaseApp, CaseBinding};
pub use cases::{CaseFaceRow, CasePatch, CaseRow, CaseSummary, ComboPatch, ComboRow, MAX_CASE_FACES, MAX_COMBOS, MAX_ROLES_PER_COMBO, MAX_ROLE_CHARS, NewCombo, PeekOutcome, ROLES, SlotRow, TRASH_DAYS};
pub use cloud::{CloudProvider, cloud_provider_of};
pub use dup_resolve::{MemberInfo, NewResolution, ResolutionRow};
pub use embed::{EmbedJob, EmbedReader, EnqueueStats, JobResult, SETTING_EMBED_ENABLED, SETTING_LICENSE_NOTICE_ACK};
pub use error::StoreError;
pub use fold::vi_fold;
pub use gftags::{GfCandidate, GfFaceTags};
pub use gf_measure::{GfMeasureDb, GfMeasuredFace};
pub use legacy::{LEGACY_DB_FILE, LegacyImport, LegacyPreview, LegacyResolve, legacy_preview};
pub use ingest::{Analysis, FaceKey, IngestItem, IngestSummary, ProblemFile, ScannedFile};
pub use rescan::{FONT_EXTENSIONS, INGEST_BATCH, PlaceholderProbe, RescanStats, RescanStatus, ScanPhase, ScanProgress, cloud_placeholders, is_adobe_cc_path, is_dataless, os_placeholder, walk_fonts};
pub use derived::{DerivedFont, DerivedRemoval};
pub use organized::{OrganizeCandidate, OrganizedFile, OrganizedMove};
pub use pack::{ImportReport, MANIFEST_FILE, PACK_FORMAT, PackCounts, PackFile, PackManifest, import_pack, restore_pack, verify_pack};
pub use rescan::{FileImportOutcome, MISSING_RETENTION_MS, RebuildReport, SourceRemovalReport};
pub use query::{AnatomyGroup, ClassAxis, ClassHistogram, DEFAULT_LIMIT, FacePage, FaceQuery, FaceRow, FamilyGroup, FilterFacets, LangFilter, LangHit, MAX_LIMIT, MakerCount, MakerKind, SortKey, TraitFilter, ViFilter, WIDTH_PCT, width_pct_span};
pub use name_clash::NameClash;
pub use library::{EnqueueReport, SETTING_LIBRARY_ROOT, LibState, OriginStat, QUEUE_MAX_TRIES, QueueItem, QueueStats, SyncPlan};
pub use traits::{SHIPPED_LEN, SLOT_UNKNOWN, StoredTrait, TraitPending, TraitSnapshot};
pub use langs::{LangCount, LangPending, LangProgress, LangRow};
pub use open::{BACKUP_DIR, LIBRARY_FILE, OpenReport, Store, USER_FILE};
pub use overrides::ClassificationOverride;
pub use pairs::{NewPair, SavedPair};
pub use reanalyze::ReanalyzeTarget;
pub use recent::RECENT_MAX;
pub use schema::{LIBRARY_VERSION, USER_VERSION, create_library_v1_for_test, create_library_v2_for_test, create_library_v3_for_test, create_library_v4_for_test, create_user_v1_for_test, create_user_v2_for_test, create_user_v3_for_test, create_user_v4_for_test, create_user_v5_for_test, create_user_pre_pairing_v2_for_test, create_user_pre_taxonomy_for_test, create_user_pre_replaced_for_test, create_user_pre_auto_for_test, create_user_pre_case_apps_for_test, create_user_pre_case_apps_by_case_for_test, create_user_pre_case_reason_for_test, create_user_pre_combo_roles_for_test};
pub use user::{DeletedCollection, Collection, Source, SourceKind, Tag};
