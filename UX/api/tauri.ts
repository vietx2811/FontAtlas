// Cài đặt thật của Api: invoke + Channel của Tauri, kiểu từ UX/bindings (ts-rs). Tên lệnh và khoá đối số do TauriCommandMap kiểm lúc biên dịch.
import { COMPARE_MAX, COMPARE_MIN } from './compare';
import { fromWire } from './compareWire';
import { Channel, convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { UpdateStatusDto, AiPresenceDto } from '../bindings';
import type { AiActivationEvent } from './aiActivation';
import { familyQuery } from './familyCards';
import type { CommandName, FaceQueryDto, SettingsPatchDto, TauriCommandMap } from '../bindings';
import { makeFontUrl, makePreviewUrl } from '../features/library-grid/api';
import { parseFacePage, type FaceQuery } from '../features/library-grid/types';
import type { Api } from './index';
import type { TaskEvent } from './taskTypes';
import { CmdError, type SimilarQuery, type Unsubscribe } from './types';
import type { GfFamilyDto } from './onlineTypes';
import { t, getLocale, hasKey } from '../i18n';

/** Đọc Blob thành ArrayBuffer (jsdom và WebView cũ chưa có Blob.arrayBuffer: dùng FileReader). */
const blobBuffer = (b: Blob): Promise<ArrayBuffer> => (typeof b.arrayBuffer === 'function' ? b.arrayBuffer() : new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as ArrayBuffer); r.onerror = () => rej(r.error); r.readAsArrayBuffer(b); }));

/**
 * Backend viết thông báo lỗi bằng tiếng Việt (chi tiết kỹ thuật cho nhật ký). Giao diện tiếng Anh thay bằng câu theo `code`; tiếng Việt giữ nguyên câu gốc.
 */
export function localizeCmdMessage(code: string, message: string): string {
  if (getLocale() === 'vi') return message;
  const key = `err.${code}`;
  return hasKey(key) ? t(key) : t('err.generic', { code });
}

/** Lệnh Tauri reject bằng object `{code, message, detail}` (CmdError của 6a); gói lại thành lớp để `instanceof` được. */
export function toCmdError(e: unknown): CmdError {
  if (e instanceof CmdError) return e;
  if (typeof e === 'object' && e !== null && 'code' in e && 'message' in e) {
    const x = e as { code: string; message: string; detail?: unknown };
    return new CmdError(x.code, localizeCmdMessage(x.code, x.message), x.detail ?? undefined);
  }
  return new CmdError('internal', typeof e === 'string' ? e : (e as Error)?.message ?? t('api.unknownError'));
}

type Args<K extends CommandName> = TauriCommandMap[K]['args'];
type Result<K extends CommandName> = TauriCommandMap[K]['result'];

async function call<K extends CommandName>(cmd: K, ...args: Args<K> extends Record<string, never> ? [] : [Args<K>]): Promise<Result<K>> {
  // Tay cầm đo của QA native (filter_repro.js): ghi lệnh, tham số, độ trễ, kết quả. Không đặt thì không tốn gì.
  const trace = !(import.meta.env.DEV || import.meta.env.VITE_FA_QA === '1') ? undefined : (window as unknown as { __faTrace?: (c: string, a: unknown, ms: number, r: unknown, err: unknown) => void }).__faTrace;
  const t0 = trace ? performance.now() : 0;
  trace?.(cmd, args[0], -1, null, null);
  try {
    const r = await invoke<Result<K>>(cmd, (args[0] ?? {}) as Record<string, unknown>);
    trace?.(cmd, args[0], performance.now() - t0, r, null);
    return r;
  } catch (e) {
    trace?.(cmd, args[0], performance.now() - t0, null, e);
    throw toCmdError(e);
  }
}

/** Channel nhận sự kiện; huỷ đăng ký bằng cờ (Channel của Tauri không có hàm huỷ). */
function channel<T>(onEvent: ((e: T) => void) | undefined): { ch: Channel<T>; off: Unsubscribe } {
  const ch = new Channel<T>();
  let on = true;
  ch.onmessage = e => { if (on) onEvent?.(e); };
  return { ch, off: () => { on = false; } };
}
/**
 * `subscriber` là tên CỐ ĐỊNH theo nơi gọi ("scan.store", "onboarding.scan"…), không dùng bộ đếm:
 * backend khoá sink theo (webview, kênh, subscriber) — nơi gọi khác nhau cùng nhận sự kiện, còn tải lại trang
 * (cùng tên) thì thay đúng sink cũ thay vì nhân đôi. Thiếu tên thì mọi nơi trong webview dùng chung "default" và đá nhau.
 */
async function subscribe<T>(cmd: 'boot_subscribe' | 'scan_subscribe' | 'embed_subscribe' | 'activation_subscribe' | 'task_subscribe', onEvent: (e: T) => void, subscriber?: string): Promise<Unsubscribe> {
  const { ch, off } = channel<T>(onEvent);
  // Kiểu lỏng chỉ ở Channel<T> (T chung cho 5 kênh); `subscriber` đã được bindings bắt buộc nên không còn cần ép kiểu cả đối số.
  await call(cmd, { onEvent: ch as never, subscriber: subscriber ?? null });
  return off;
}

export function toFaceQueryDto(q: FaceQuery): FaceQueryDto {
  return {
    text: q.text?.trim() ? q.text : null, vi: q.vi ?? null, license: q.license ?? [], variable: q.variable ?? null, italic: q.italic ?? null,
    sourceIds: q.sourceIds ?? [], favoritesOnly: q.favoritesOnly ?? false, collectionId: q.collectionId ?? null, tagIds: q.tagIds ?? [],
    includeMissing: q.includeMissing ?? false, sort: q.sort ?? 'auto', descending: q.descending ?? false, offset: q.offset ?? 0, limit: q.limit ?? 100,
    axisFilters: [], hard: [], rawAxisRanges: q.rawAxisRanges ?? [], faceKeys: q.faceKeys ?? null,
    classes: q.classes ?? [], subclasses: q.subclasses ?? [], traits: q.traits ?? [],
    includeSecondary: q.includeSecondary ?? false, confidentOnly: q.confidentOnly ?? false, certainOnly: q.certainOnly ?? false, minConfidence: q.minConfidence ?? null,
    langs: q.langs ?? [], langMode: q.langMode ?? 'all', badgeLang: q.badgeLang ?? null,
    weightClass: q.weightClass ?? null, widthClass: q.widthClass ?? null, varAxisMatch: q.varAxisMatch ?? { wght: true, wdth: true },
    groupByFamily: q.groupByFamily ?? false,
    anatomy: q.anatomy ?? [],
    anatomyGroup: q.anatomyGroup ?? 'face',
    gfTags: q.gfTags ?? [],
    foundries: q.foundries ?? [], designers: q.designers ?? [], personality: q.personality ?? [],
    otFeatures: q.otFeatures ?? [], otMode: q.otMode ?? 'all', color: q.color ?? null, formats: q.formats ?? [], styleCount: q.styleCount ?? null,
  };
}
const similarOpts = (o: SimilarQuery = {}) => ({
  weights: o.weights ?? { proportion: 1, weight: 1, structure: 1, detail: 1 }, useImage: o.useImage ?? true, k: o.k ?? 12, viOnly: o.viOnly ?? false,
  sourceIds: o.sourceIds ?? [], weightRange: o.weightRange ?? null,
});
const settingsPatch = (p: Partial<Record<keyof SettingsPatchDto, unknown>>): SettingsPatchDto => ({
  embedEnabled: (p.embedEnabled as boolean) ?? null, licenseNoticeAck: (p.licenseNoticeAck as boolean) ?? null, uiLang: (p.uiLang as string) ?? null,
  sampleText: (p.sampleText as string) ?? null, projectViDefault: (p.projectViDefault as boolean) ?? null, keepActiveOnExit: (p.keepActiveOnExit as boolean) ?? null,
  rescanOnLaunch: (p.rescanOnLaunch as boolean) ?? null, cloudPreviewDownload: (p.cloudPreviewDownload as boolean) ?? null, cloudWatch: (p.cloudWatch as boolean) ?? null, cloudAutoDownload: (p.cloudAutoDownload as boolean) ?? null,
  aiMcpRead: (p.aiMcpRead as boolean) ?? null, aiMcpCases: (p.aiMcpCases as boolean) ?? null, aiMcpOpenOnly: (p.aiMcpOpenOnly as boolean) ?? null, aiMcpActivate: (p.aiMcpActivate as boolean) ?? null, aiMcpPaths: (p.aiMcpPaths as boolean) ?? null, aiMcpPreviews: (p.aiMcpPreviews as boolean) ?? null, aiMcpFiles: (p.aiMcpFiles as boolean) ?? null, onlineSourcesEnabled: (p.onlineSourcesEnabled as boolean) ?? null, updateCheckOnLaunch: (p.updateCheckOnLaunch as boolean) ?? null,
});

export function createTauriApi(): Api {
  const previewUrl = makePreviewUrl(name => convertFileSrc(name, 'fontatlas-preview'));
  const fontUrl = makeFontUrl(name => convertFileSrc(name, 'fontatlas-font'));
  const none = async (p: Promise<unknown>): Promise<void> => { await p; };
  return {
    // Xem trước và lưới
    queryFaces: async q => parseFacePage(await call('query_faces', { q: toFaceQueryDto(q) })),
    familyGroups: (q = {}) => call('family_groups', { q: toFaceQueryDto(q) }),
    previewInfo: () => call('preview_info'),
    bumpGeneration: () => call('preview_bump_generation'),
    previewUrl, fontUrl,
    // Khởi động, onboarding
    startupStatus: () => call('startup_status'),
    bootSubscribe: (onEvent, subscriber) => subscribe('boot_subscribe', onEvent, subscriber),
    onboardingState: () => call('onboarding_state'),
    setOnboardingStep: step => none(call('set_onboarding_step', { step })),
    setWindowGlass: on => call('set_window_glass', { on }),
    reduceTransparency: () => call('reduce_transparency'),
    legacyImport: () => call('legacy_import'),
    legacyRetry: () => call('legacy_retry'),
    // Nguồn, quét
    listSources: () => call('list_sources'),
    addSource: path => call('add_source', { path }),
    removeSource: sourceId => call('remove_source', { sourceId }),
    removeSourcePreview: sourceId => call('remove_source_preview', { sourceId }),
    rebuildLibrary: () => call('rebuild_library'),
    rescanSources: sourceIds => none(call('rescan_sources', { sourceIds: sourceIds ?? null })),
    revealSource: sourceId => none(call('reveal_source', { sourceId })),
    revealBackups: () => none(call('reveal_backups')),
    importPathsInto: (paths, target, onProgress) => call('import_paths_into', { paths, target, onProgress: channel(onProgress).ch }),
    importPathsCancel: () => call('import_paths_cancel'),
    organizedCheckLocation: path => call('organized_check_location', { path }),
    organizedCreate: path => call('organized_create', { path }),
    organizedStatus: () => call('organized_status'),
    organizedPlan: scope => call('organized_plan', { scope }),
    organizedImport: (scope, onProgress) => call('organized_import', { scope, onProgress: channel(onProgress).ch }),
    organizedCancel: () => call('organized_cancel'),
    organizedResortPreview: () => call('organized_resort_preview'),
    organizedResortApply: () => call('organized_resort_apply'),
    organizedResortUndo: batchId => call('organized_resort_undo', { batchId }),
    organizedSnapshotNow: () => call('organized_snapshot_now'),
    packInspect: path => call('pack_inspect', { path }),
    packRestoreStage: (path, remap) => call('pack_restore_stage', { path, remap }),
    packRestorePending: () => call('pack_restore_pending'),
    packRestoreCancel: () => call('pack_restore_cancel'),
    caseAppSuppress: caseId => none(call('case_app_suppress', { caseId })),
    deriveRenamedCopy: face => call('derive_renamed_copy', { face }),
    activationKeepBoth: (faces, scope, o = {}) => call('activation_keep_both', { faces, scope: scope ?? null, onProgress: channel(o.onProgress).ch }),
    removeDerivedCopy: face => call('remove_derived_copy', { face }),
    restoreDerivedCopy: removalId => call('restore_derived_copy', { removalId }),
    derivedCopiesOf: face => call('derived_copies_of', { face }),
    caseApps: caseId => call('case_apps', { caseId }),
    caseSetApps: (caseId, apps) => none(call('case_set_apps', { caseId, apps })),
    installedApps: () => call('installed_apps'),
    sourceDownloadCloud: (sourceId, onProgress) => call('source_download_cloud', { sourceId, onProgress: channel(onProgress).ch }),
    sourceDownloadCancel: sourceId => call('source_download_cancel', { sourceId }),
    scanPause: () => none(call('scan_pause')), scanResume: () => none(call('scan_resume')), scanCancel: () => none(call('scan_cancel')),
    scanStatus: () => call('scan_status'),
    scanSubscribe: (onEvent, subscriber) => subscribe('scan_subscribe', onEvent, subscriber),
    // TaskHub: lệnh chưa có trong TauriCommandMap tới khi 02 sinh bindings → gọi invoke thẳng.
    taskList: () => call('list_tasks'),
    taskCancel: id => call('cancel_task', { id }).then(() => undefined),
    taskSubscribe: (onEvent, subscriber) => subscribe<TaskEvent>('task_subscribe', onEvent, subscriber),
    // Thư viện
    getFamilyStyles: family => call('get_family_styles', { family }),
    setFavorite: (face, on) => none(call('set_favorite', { face, on })),
    listCollections: () => call('list_collections'),
    createCollection: (name, color) => call('create_collection', { name, color }),
    renameCollection: (id, name) => none(call('rename_collection', { id, name })),
    deleteCollection: id => none(call('delete_collection', { id })),
    createSmartSet: (name, color, rules) => call('create_smart_set', { name, color, rules }),
    updateSmartSet: (id, rules) => call('update_smart_set', { id, rules }),
    smartSetRules: id => call('smart_set_rules', { id }),
    previewSmartRules: rules => call('preview_smart_rules', { rules }),
    deleteFontList: id => call('delete_font_list', { id }),
    restoreFontList: token => call('restore_font_list', { token }),
    addToCollection: (id, faces) => none(call('add_to_collection', { id, faces })),
    removeFromCollection: (id, faces) => none(call('remove_from_collection', { id, faces })),
    listTags: () => call('list_tags'),
    systemTagCatalog: () => call('system_tag_catalog'),
    tagsOf: face => call('tags_of', { face }),
    createTag: name => call('create_tag', { name }),
    renameTag: (id, name) => call('rename_tag', { id, name }),
    deleteTag: id => call('delete_tag', { id }),
    tagFaces: (tagId, faces) => none(call('tag_faces', { tagId, faces })),
    untagFaces: (tagId, faces) => none(call('untag_faces', { tagId, faces })),
    revealInFinder: face => none(call('reveal_in_finder', { face })),
    exportFacesToFolder: (faces, dest, opts) => call('export_faces_to_folder', { faces, dest, opts }),
    reanalyzeFaces: faces => call('reanalyze_faces', { faces }),
    getUiState: () => call('get_ui_state'),
    setUiState: state => none(call('set_ui_state', { state })),
    // Phân tích
    getFace: (face, lang) => call('get_face', { face, lang }),
    faceAnatomy: face => call('face_anatomy', { face }),
    similar: (face, opts) => call('similar', { face, opts: similarOpts(opts) }),
    // CHỜ 02: lệnh `similar_faces` chưa vào bindings nên gọi thẳng `invoke`; khi có thì đổi sang `call`.
    similarFaces: async (face, opts, q = {}) => {
      const raw = await call('similar_faces', { face, opts: similarOpts(opts), q: toFaceQueryDto(q) });
      const page = parseFacePage(raw); // parseFaceRow chấp nhận (không giữ) `similarity`: lấy điểm theo chỉ số từ bản thô
      return { total: page.total, offset: page.offset, items: page.items.map((row, i) => ({ row, score: Math.min(1, Math.max(0, raw.items[i]?.similarity ?? 0)) })) };
    },
    similarFamilies: (face, opts, q = {}) => call('similar_families', { face, opts: similarOpts(opts), q: toFaceQueryDto(q) }),
    langRecent: () => call('lang_recent'),
    langRecentPush: code => call('lang_recent_push', { code }),
    languageList: (q = {}) => call('language_list', { q: toFaceQueryDto({ ...q, langs: [] }) }),
    langCoverage: (faceId, code) => call('lang_coverage', { faceId, code }),
    axisStats: (q = {}) => call('axis_stats', { q: toFaceQueryDto(q) }),
    createCase: (name, brief, settings) => call('create_case', { name: name ?? null, brief: brief ?? null, settings: settings ?? null }),
    listCases: (includeDeleted = false) => call('list_cases', { includeDeleted }),
    openCase: id => call('open_case', { id }),
    getCase: id => call('get_case', { id }),
    updateCase: (id, patch) => call('update_case', { id, patch: { name: null, brief: null, clearBrief: false, settings: null, viewState: null, samples: null, ...patch } }),
    deleteCase: id => none(call('delete_case', { id })),
    restoreCase: id => call('restore_case', { id }),
    duplicateCase: (caseId, name) => call('duplicate_case', { caseId, name }),
    addToCase: (caseId, faces, origin) => call('add_to_case', { caseId, faces, origin: origin ?? null }),
    removeFromCase: (caseId, faces) => call('remove_from_case', { caseId, faces }),
    createCombo: (caseId, name, fromCombo) => call('create_combo', { caseId, name: name ?? null, fromCombo: fromCombo ?? null }),
    updateCombo: (id, patch) => call('update_combo', { id, patch: { name: null, isMain: null, note: null, clearNote: false, template: null, clearTemplate: false, ...patch } }),
    deleteCombo: id => none(call('delete_combo', { id })),
    reorderCombos: (caseId, ids) => none(call('reorder_combos', { caseId, ids })),
    setComboSlot: (comboId, role, face, note, style) => call('set_combo_slot', { comboId, role, face, note: note ?? null, style: style ?? null }),
    addComboRole: (comboId, name) => call('add_combo_role', { comboId, name }),
    removeComboRole: (comboId, role) => call('remove_combo_role', { comboId, role }),
    renameComboRole: (comboId, role, newName) => call('rename_combo_role', { comboId, role, newName }),
    reorderComboRoles: (comboId, roles) => call('reorder_combo_roles', { comboId, roles }),
    createCombos: (caseId, combos) => call('create_combos', { caseId, combos }),
    deskSuggest: req => call('desk_suggest', { req }),
    suggestPartners: (anchor, req) => call('suggest_partners', { anchor, req }),
    suggestCombos: req => call('suggest_combos', { req }),
    roleFit: (face, role, projectVi) => call('role_fit', { face, role, projectVi: projectVi ?? null }),
    recentViews: limit => call('recent_views', { limit }),
    recordView: face => none(call('record_view', { face })),
    clearRecentViews: () => call('clear_recent_views'),
    openThirdPartyNotices: () => none(call('open_third_party_notices')),
    caseCompare: (caseId, comboIds, lang = getLocale()) => call('case_compare', { caseId, comboIds, lang }),
    briefStarter: (brief, caseId) => call('brief_starter', { brief, caseId: caseId ?? null }),
    openCaseFromPeek: peek => call('open_case_from_peek', { peek: { replace: false, ...peek } }),
    axisHistogram: (q = {}, bins = 0) => call('axis_histogram', { q: toFaceQueryDto(q), bins }),
    async compareFaces(faces) {
      if (faces.length < COMPARE_MIN || faces.length > COMPARE_MAX) throw new Error(`compare needs ${COMPARE_MIN}–${COMPARE_MAX} faces, got ${faces.length}`);
      return fromWire(await call('compare_faces', { faces, opts: { lang: getLocale() } }));
    },
    async pairThese(faces, o = {}) {
      if (faces.length < 2 || faces.length > 4) throw new Error(`pair these needs 2–4 faces, got ${faces.length}`);
      return call('pair_these', { faces, opts: { projectVi: o.projectVi ?? true, lang: getLocale(), maxCombos: o.maxCombos ?? 3 } });
    },
    async savePng(png, suggestedName) {
      // Backend mở hộp thoại Lưu (lọc .png), kiểm PNG magic và ≤ 32 MB, rồi ghi file; trả đường dẫn hoặc null nếu huỷ.
      const bytes = new Uint8Array(await blobBuffer(png));
      let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return call('save_png', { suggestedName, pngBase64: btoa(bin) });
    },
    systemNotify: (title, body) => call('system_notify', { title, body }),
    revealLocation: path => none(call('reveal_location', { path })),
    missingChars: (face, chars) => call('missing_chars', { face, chars }),
    duplicateSummary: (q = {}) => call('duplicate_summary', { q: toFaceQueryDto(q) }),
    duplicateGroups: (q = {}) => call('duplicate_groups', { q: toFaceQueryDto(q) }),
    resolvePreview: (scope, q = {}) => call('resolve_preview', { scope, q: toFaceQueryDto(q) }),
    resolveApply: req => call('resolve_apply', { req }),
    resolveUndo: ids => call('resolve_undo', { ids }),
    resolveList: includeUndone => call('resolve_list', { includeUndone }),
    duplicateIgnore: (kind, key) => none(call('duplicate_ignore', { kind, key })),
    duplicateUnignore: (kind, key) => none(call('duplicate_unignore', { kind, key })),
    duplicateIgnored: () => call('duplicate_ignored'),
    sourcePriority: () => call('source_priority'),
    setSourcePriority: ids => call('set_source_priority', { ids }),
    classFacets: (q = {}) => call('class_facets', { q: toFaceQueryDto(q) }),
    anatomyFacets: (q = {}) => call('anatomy_facets', { q: toFaceQueryDto(q) }),
    filterFacets: (q = {}) => call('filter_facets', { q: toFaceQueryDto(q) }),
    personalityInfo: () => call('personality_info'),
    personalityFacets: (q = {}) => call('personality_facets', { q: toFaceQueryDto(q) }),
    makerFacets: (q, kind, search) => call('maker_facets', { q: toFaceQueryDto(q), kind, search }),
    setClassificationOverride: over => none(call('set_classification_override', { over })),
    clearClassificationOverride: face => none(call('clear_classification_override', { face })),
    pairCandidates: (face, opts) => call('pair_candidates', { face, opts }),
    // Dữ liệu và hệ thống
    backupUserDb: () => call('backup_user_db'),
    // Sao lưu dữ liệu (02 M4): `kind` BE là chuỗi; remap đường dẫn tuỳ chọn (bỏ qua = null).
    backupStatus: async () => { const r = await call('backup_status'); return { busy: r.busy, backups: r.backups.map(b => ({ ...b, kind: b.kind === 'auto' ? 'auto' : 'manual' })) }; },
    backupNow: async () => { const b = await call('backup_now'); return { ...b, kind: b.kind === 'auto' ? 'auto' : 'manual' }; },
    backupRestore: id => call('backup_restore', { id, remap: null }),
    previewCacheInfo: () => call('preview_cache_info'),
    clearPreviewCache: () => none(call('clear_preview_cache')),
    listProblems: () => call('list_problems'),
    nameClashes: () => call('name_clashes'),
    retryProblems: () => call('retry_problems'),
    // Cài đặt
    getSetting: key => call('get_setting', { key }),
    setSetting: (key, value) => none(call('set_setting', { key, value })),
    getSettings: () => call('get_settings'),
    setSettings: patch => call('set_settings', { patch: settingsPatch(patch) }),
    // Model, embed
    aiAppsStatus: () => call('ai_apps_status'),
    aiConnectPreview: (appId, action) => call('ai_connect_preview', { appId, action }),
    aiConnectApply: token => call('ai_connect_apply', { token }),
    aiConfigSnippet: () => call('ai_config_snippet'),
    aiPresence: () => call('ai_presence'),
    aiPresenceSubscribe: async onEvent => listen<AiPresenceDto>('ai-presence', e => onEvent(e.payload)),
    // Tự cập nhật: sự kiện Tauri `update-status` mang nguyên trạng thái.
    updateStatus: () => call('update_status'),
    updateCheck: () => call('update_check'),
    updateDownload: () => call('update_download'),
    updateInstall: () => none(call('update_install')),
    updateSubscribe: async onEvent => listen<UpdateStatusDto>('update-status', e => onEvent(e.payload)),
    // AI bật/tắt font (MCP v2 M2): sự kiện Tauri `ai-activation`; mã lỗi 'already_undone' đi thẳng qua CmdError.
    aiActivationSubscribe: async onEvent => listen<AiActivationEvent>('ai-activation', e => onEvent(e.payload)),
    undoAiActivation: logId => call('undo_ai_activation', { logId }),
    listAiLog: (offset, limit) => call('list_ai_log', { offset, limit }),
    clearAiLog: () => none(call('clear_ai_log')),
    listAiShareLog: limit => call('list_ai_share_log', { limit }),
    // Thẻ family (dùng chung Library và Google Fonts).
    queryFamilies: q => call('query_families', { query: familyQuery(q) }),
    familyFacets: q => call('facets_families', { query: familyQuery(q) }),
    getFamilyCard: key => call('get_family_card', { key }),
    setFamilyFavorite: (key, on) => none(call('set_family_favorite', { key, on })),
    tagFamilies: (tagId, keys, on) => none(call(on ? 'tag_families' : 'untag_families', { req: { tagId, keys } })),
    activateFamily: (key, proceed) => call('activate_family', { key, proceed: proceed ?? null }),
    deactivateFamily: key => call('deactivate_family', { key }),
    gfPreviewCancel: tickets => call('gf_preview_cancel', { tickets }),
    previewFamilyStyle: async (key, styleIndex, opts) => {
      const r = await call('preview_family_style', { key, styleIndex, ticket: opts?.ticket ?? null, priority: opts?.priority ?? null });
      return { ...r, url: r.file ? convertFileSrc(r.file, 'fontatlas-font') : '' };
    },
    ...onlineApi(name => convertFileSrc(name, 'fontatlas-font')),
    // Library (02 M1–M3): lệnh thật.
    libraryStatus: () => call('library_status'),
    libraryAdoptPreview: () => call('library_adopt_preview'),
    libraryAdoptOrganized: () => call('library_adopt_organized'),
    libraryCheckLocation: path => call('library_check_location', { path }),
    libraryMove: newPath => call('library_move', { newPath }),
    librarySyncPreview: sourceId => call('library_sync_preview', { sourceId }),
    librarySync: sourceId => call('library_sync', { sourceId }),
    sourceSetAutoSync: (sourceId, on) => none(call('source_set_auto_sync', { sourceId, on })),
    libraryCopyFolder: path => call('library_copy_folder', { path }),
    libraryImportFiles: paths => call('library_import_files', { paths }),
    taskPause: id => none(call('task_pause', { id })),
    taskResume: id => none(call('task_resume', { id })),
    libraryQueueAdd: (faces, confirmed) => call('library_queue_add', { faces, confirmed }),
    libraryQueueResume: () => call('library_queue_resume'),
    autoStatus: () => call('auto_status'),
    autoSetEnabled: on => call('auto_set_enabled', { on }),
    autoInstall: target => call('auto_install', { target }),
    autoRemove: target => call('auto_remove', { target }),
    autoForgetKey: () => call('auto_forget_key'),
    autoProbe: () => call('auto_probe'),
    autoLog: limit => call('auto_log', { limit: limit ?? null }),
    modelStatus: () => call('model_status'),
    modelDownload: onEvent => none(call('model_download', { onEvent: channel(onEvent).ch })),
    modelCancel: () => none(call('model_cancel')),
    modelRedownload: onEvent => none(call('model_redownload', { onEvent: channel(onEvent).ch })),
    modelRemove: () => none(call('model_remove')),
    embedStatus: () => call('embed_status'),
    embedPause: () => none(call('embed_pause')), embedResume: () => none(call('embed_resume')),
    embedSubscribe: (onEvent, subscriber) => subscribe('embed_subscribe', onEvent, subscriber),
    // Kích hoạt
    activationCaps: () => call('activation_caps'),
    activationState: () => call('activation_state'),
    activationPreflight: faces => call('activation_preflight', { faces }),
    activationActivate: (faces, o = {}) => call('activation_activate', { faces, scope: o.scope ?? null, proceed: o.proceed ?? false, onProgress: channel(o.onProgress).ch }),
    activationReplace: (faces, confirmed, o = {}) => call('activation_replace', { faces, scope: o.scope ?? null, confirmed, onProgress: channel(o.onProgress).ch }),
    activationListReplaced: () => call('activation_list_replaced'),
    activationRestoreReplaced: id => call('activation_restore_replaced', { id }),
    activationDeactivate: (faces, o = {}) => call('activation_deactivate', { faces, force: o.force ?? false, onProgress: channel(o.onProgress).ch }),
    activationActivateCollection: (collectionId, o = {}) => call('activation_activate_collection', { collectionId, scope: o.scope ?? null, proceed: o.proceed ?? false, onProgress: channel(o.onProgress).ch }),
    activationActivateCase: (caseId, o = {}) => call('activation_activate_case', { caseId, scope: o.scope ?? null, proceed: o.proceed ?? false, onProgress: channel(o.onProgress).ch }),
    activationDeactivateCase: (caseId, o = {}) => call('activation_deactivate_case', { caseId, onProgress: channel(o.onProgress).ch }),
    activationDeactivateCollection: (collectionId, o = {}) => call('activation_deactivate_collection', { collectionId, onProgress: channel(o.onProgress).ch }),
    activationDeactivateAll: (o = {}) => call('activation_deactivate_all', { onProgress: channel(o.onProgress).ch }),
    activationSetKeep: on => none(call('activation_set_keep', { on })),
    activationVfPolicy: () => call('activation_vf_policy'),
    activationSetVfPolicy: policy => none(call('activation_set_vf_policy', { policy })),
    activationSetScope: (faces, scope) => call('activation_set_scope', { faces, scope }),
    activationAvailability: (faces = []) => call('activation_availability', { faces }),
    activationSubscribe: (onEvent, subscriber) => subscribe('activation_subscribe', onEvent, subscriber),
  };
}

/** Online Sources (hợp đồng 02, bindings gf_ và adobe_). Giao diện dùng kiểu có trường tuỳ chọn; ở đây điền mặc định cho DTO truy vấn. */
function onlineApi(fontUrl: (name: string) => string): Pick<Api, 'gfCatalogStatus' | 'gfCatalogRefresh' | 'gfCatalogSearch' | 'gfFamilyDetail' | 'gfFaceTags' | 'gfTagFacets' | 'gfUntaggedCount' | 'gfPreviewFetch' | 'gfDownload' | 'gfRemoveDownload' | 'gfUndoRemove' | 'gfUpdatesList' | 'gfUpdate' | 'gfManagedFolder' | 'gfDeactivate' | 'adobeFamilies' | 'adobeFontsRefresh' | 'adobeOpenCreativeCloud' | 'gfAutoRecent' | 'gfAutoUndo'> {
  const none = (p: Promise<unknown>): Promise<void> => p.then(() => undefined);
  return {
    gfCatalogStatus: () => call('gf_catalog_status'),
    gfCatalogRefresh: force => call('gf_catalog_refresh', { force }),
    gfCatalogSearch: async q => {
      const r = await call('gf_catalog_search', { query: {
        query: q.query ?? null, category: q.category ?? [], subsets: q.subsets ?? [], vietnamese: q.vietnamese ?? false, axes: q.axes ?? [], tags: q.tags ?? [],
        license: q.license ?? null, state: (q.state ?? []).filter(x => x !== 'updateAvailable') as Array<'notDownloaded' | 'downloaded' | 'active'>,
        // 'Có bản mới' là cờ riêng ở BE (họ đang bật vẫn có bản mới): lọc bằng updatesOnly
        updatesOnly: (q.state ?? []).includes('updateAvailable'), sort: q.sort ?? null, offset: q.offset, limit: q.limit,
      } });
      return { total: r.total, items: r.items as GfFamilyDto[] };
    },
    gfFamilyDetail: family => call('gf_family_detail', { family }),
    gfFaceTags: face => call('gf_face_tags', { face }),
    gfTagFacets: (q = {}) => call('gf_tag_facets', { q: toFaceQueryDto(q) }),
    gfUntaggedCount: (q = {}) => call('gf_untagged_count', { q: toFaceQueryDto(q) }),
    // `url` là tên file trong bộ nhớ đệm xem trước (rỗng = họ này không xem trước được).
    gfPreviewFetch: async families => (await call('gf_preview_fetch', { families })).map(p => ({ family: p.family, url: p.url ? fontUrl(p.url) : '' })),
    gfDownload: (family, activate, auto) => call('gf_download', { family, activate, auto: auto ?? null }),
    gfRemoveDownload: family => call('gf_remove_download', { family }),
    gfUndoRemove: undoToken => none(call('gf_undo_remove', { undoToken })),
    gfUpdatesList: () => call('gf_updates_list'),
    gfUpdate: family => call('gf_update', { family }),
    gfManagedFolder: () => call('gf_managed_folder'),
    gfDeactivate: family => none(call('gf_deactivate', { family })),
    adobeFamilies: () => call('adobe_fonts_list'),
    adobeFontsRefresh: () => call('adobe_fonts_refresh'),
    adobeOpenCreativeCloud: () => call('adobe_open_creative_cloud'),
    gfAutoRecent: () => call('gf_auto_recent'),
    gfAutoUndo: family => call('gf_auto_undo', { family }),
  };
}
