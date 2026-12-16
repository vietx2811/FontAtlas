import type { PersonalityDimDto } from '../bindings';
// UI state của app (Plan 6b §3). Lọc không chạy ở client: view/tag/query/viOnly → GridQuery → query_faces.
import type { FaceRow } from '../features/library-grid/types';
import { defaultSample, isDefaultSample } from '../i18n/sample';
import { subscribeLocale } from '../i18n/locale';
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import type { Api, FaceKeyDto, ReasonDto, ReasonNamesDto, UiStateDto } from '../api';
import type { ComboRoleDto, OwnerDto } from '../bindings';
import { DEFAULT_UI_STATE } from '../api';
import type { GridQuery, FaceQuery } from '../features/library-grid/types';

export const PERSIST_DEBOUNCE_MS = 400;
export const RECENT_MAX = 200;
export const RECENT_DEBOUNCE_MS = 1000;
import { DEFAULT_SORT, SORT_KEY, defaultDesc, effectiveSort, isDefaultSort, parseSort, serializeSort, type SortField, type SortPrefs } from './sortPrefs';
export const RECENT_KEY = 'ui.recent_views'; // 6a: ^ui\.[a-z0-9_.-]{1,60}$ (không chữ hoa)
const FACE_KEYS_MAX = 2000;
export const SAMPLE_MIN = 18;
export const SAMPLE_MAX = 72;
export const COMPARE_MAX = 8;
export const COMPARE_MIN = 2;
export const OVERLAY_MAX = 4;
export { defaultSample };

export type View = 'all' | 'star' | 'recent' | 'active' | 'dups' | 'gf' | 'adobe' | 'fontlists' | `col:${string}` | `src:${string}`;
export type RecentView = { face: string; at: number };
export type PanelTab = 'spec' | 'vi' | 'anat' | 'sim' | 'pair';
export type SectionKey = 'col' | 'src' | 'tag' | 'case' | 'online';
/** Phiên so sánh sống ngoài màn Compare (rời trang không mất): tập font, các cột pin (theo thứ tự pin), và overlay. */
export type CompareSession = { faces: FaceKeyDto[]; pinned: string[]; overlayOn: boolean; overlayIds: string[] };

export type LibraryFilters = Pick<FaceQuery, 'variable' | 'italic' | 'rawAxisRanges' | 'vi' | 'license' | 'sourceIds' | 'favoritesOnly' | 'classes' | 'subclasses' | 'weightClass' | 'widthClass' | 'varAxisMatch' | 'langs' | 'langMode' | 'tagIds' | 'includeSecondary' | 'confidentOnly' | 'certainOnly' | 'anatomy' | 'traits' | 'otFeatures' | 'otMode' | 'color' | 'formats' | 'styleCount' | 'gfTags' | 'foundries' | 'designers' | 'personality'>;
export type DeskState = { caseId: number; comboId: number; role: ComboRoleDto };
export type FamilyScope = { name: string; faces: FaceKeyDto[] };
/**
 * "Xem tất cả" font giống (0.9.2): lưới chính chỉ hiện các face này theo thứ tự giống nhất (như `familyScope`, bộ lọc thanh công cụ vẫn thu hẹp thêm).
 * `scores` theo `faceKey` (0..1) cho huy hiệu %; `back` là ảnh chụp view trước để "Quay lại" trả đúng bộ lọc và vị trí cuộn.
 */
export type SimilarScope = {
  face: FaceKeyDto; /** Hàng đầy đủ của font gốc: có thì thẻ Gốc chọn được và có menu. */ row?: FaceRow; name: string; style?: string | null; /** Mặc định true: Compare/Pair ở thanh đáy tự thêm font gốc vào đầu bộ chọn; tắt được bằng chip. */ includeSource?: boolean; faces: FaceKeyDto[]; scores: Record<string, number>; /** Đang lấy danh sách: view mở ngay với skeleton, `finishSimilar` điền kết quả. */ loading?: boolean; /** Lấy danh sách thất bại: hiện lỗi ở thân view, vẫn Quay lại được. */ error?: string;
  back: { view: View; query: string; viOnly: boolean; filters: LibraryFilters; familyScope: FamilyScope | null; sort: SortPrefs; scrollTop: number };
};

export interface UiState {
  filters: LibraryFilters;
  /** Bộ lọc đang cất của bên kia (Library ↔ Google Fonts): cùng thanh lọc, mỗi bên một bộ riêng. */
  parkedFilters: LibraryFilters;
  familyScope: FamilyScope | null;
  similarScope: SimilarScope | null;
  /** Sắp TẠM theo chiều tính cách vừa chọn từ ô tìm; không lưu, hết khi bỏ lọc chiều đó. Đọc qua `activeSort`. */
  wordSort: PersonalityDimDto | null;
  view: View;
  query: string;
  viOnly: boolean;
  layout: 'grid' | 'list';
  sample: string;
  sampleSize: number;
  selectedId: string | null; // `${hashHex}:${faceIndex}`
  style: string | null;
  panelTab: PanelTab;
  sidebarCollapsed: boolean;
  openSections: Record<SectionKey, boolean>;
  infoExpanded: boolean;
  /** Các file đang bật: hashHex → các faceIndex của file (activation_state); nạp bằng refreshActive. */
  active: ReadonlyMap<string, readonly number[]>;
  /** Phạm vi bật của từng file đang bật (hashHex → session | persistent). */
  activeScope: ReadonlyMap<string, 'session' | 'persistent'>;
  /** Vì sao mỗi file đang bật (activation_state.reasons): thủ công / từ Dự án-Case / mở cùng app / tự bật theo app. */
  activeReasons: ReadonlyMap<string, readonly ReasonDto[]>;
  /** Tên hiển thị của từng lý do ở `activeReasons` (cùng thứ tự; từ activation_state.reasonNames). Thiếu → giao diện tra lẻ. */
  activeReasonNames: ReadonlyMap<string, readonly ReasonNamesDto[]>;
  /** "Có sẵn trên máy": file giống hệt do bên khác cung cấp (hashHex → ai và ở đâu). Font Atlas không bật gì cho chúng; không tính vào "Đang bật". */
  available: ReadonlyMap<string, { owner: OwnerDto; path: string }>;
  /** Tăng mỗi lần có nơi nào đó (trạng thái trống) muốn mở hộp chọn thư mục; Sidebar lắng nghe. */
  addFolderRequest: number;
  /** Màn Cài đặt (S7) đang mở. */
  settingsOpen: boolean;
  /** Face đang so sánh (2–8); null = đang ở thư viện. */
  compare: FaceKeyDto[] | null;
  /** Phiên so sánh gần nhất; còn sau khi rời Compare (sidebar "Đang so sánh") cho tới khi mở phiên mới. */
  compareSession: CompareSession | null;
  /** Font đang ghép bằng "Pair these" (2–4); null = không mở. Loại trừ với `compare`. */
  pairThese: FaceKeyDto[] | null;
  /** Pairing Desk đang mở (Case + Combo + vai đang chọn + ứng viên đang thử); null = không mở. Loại trừ với `compare`/`pairThese`. */
  desk: DeskState | null;
  /** Pairing Studio đang mở ở màn trống (chưa có Pairing nào). */
  studio: boolean;
  /** Desk đang mở lúc vào Compare: đóng Compare thì quay về đúng chỗ. */
  deskReturn: DeskState | null;
  /** Cách sắp xếp thư viện (toàn cục); lưu ở setting `ui.sort`. Gần đây / Đang bật khoá thứ tự. */
  sort: SortPrefs;
  /** Nhóm Family đang thu gọn (R3), theo tên family; chỉ trong phiên, mở hết khi truy vấn đổi (`groupScope` = khoá truy vấn đã áp dụng). Nằm ở store để không mất khi Library dựng lại sau quét. */
  groupCollapsed: ReadonlySet<string>;
  groupScope: string;
  /** Mới nhất trước, ≤ 200; lưu ở setting `ui.recent_views`. */
  recentViews: readonly RecentView[];
  /** Tăng khi dữ liệu thư viện đổi từ nơi khác (thêm vào dự án, gắn thẻ…): thanh bên nạp lại số đếm/danh sách. */
  libraryRev: number;
  /** Tăng khi lưới phải nạp lại (bỏ yêu thích trong view Yêu thích, gỡ khỏi dự án…). */
  gridRev: number;
  /** Tăng khi DANH SÁCH font đổi mà không có sự kiện quét (chép/di chuyển/nhập vào Library). Yêu thích, tag… không tăng. */
  contentRev: number;
}

export interface UiActions {
  setFilters(filters: LibraryFilters): void;
  openFamily(scope: FamilyScope): void;
  openSimilar(scope: Omit<SimilarScope, 'back'>, scrollTop?: number): void;
  /** Điền kết quả cho view Similar đang `loading` của đúng font gốc đó; bỏ qua nếu người dùng đã rời đi. */
  finishSimilar(face: FaceKeyDto, faces: FaceKeyDto[], scores: Record<string, number>): void;
  failSimilar(face: FaceKeyDto, error: string): void;
  closeSimilar(): void;
  setSimilarSource(on: boolean): void;
  setView(v: View): void;
  setTag(t: string | null): void;
  setQuery(q: string): void;
  setViOnly(on: boolean): void;
  setLayout(l: 'grid' | 'list'): void;
  setSample(s: string): void;
  setSampleSize(n: number): void;
  select(id: string | null): void;
  setStyle(s: string | null): void;
  setPanelTab(t: PanelTab): void;
  toggleSidebar(): void;
  toggleSection(k: SectionKey): void;
  toggleInfo(): void;
  /** Đọc get_ui_state, rồi ghi ngược (debounce) mỗi khi một trường bền đổi. */
  hydrate(api: Api): Promise<void>;
  requestAddFolder(): void;
  setSettingsOpen(on: boolean): void;
  openCompare(faces: FaceKeyDto[]): void;
  closeCompare(): void;
  /** Đóng và quên phiên so sánh (menu Sidebar: Đóng phiên so sánh). */
  closeCompareSession(): void;
  clearRecent(): void;
  setSortBy(by: SortField): void;
  setSortDesc(desc: boolean): void;
  /** Nhóm theo Family (R3): bật/tắt; lưu cùng `ui.sort`. */
  setGroupByFamily(on: boolean): void;
  setGroupCollapsed(family: string, collapse: boolean): void;
  /** Truy vấn khác khoá đã nhớ → mở hết các nhóm; cùng khoá → giữ nguyên (dựng lại không làm mất trạng thái). */
  syncGroupScope(key: string): void;
  resetSort(): void;
  /** Quay lại phiên so sánh đang giữ (sidebar). */
  resumeCompare(): void;
  addCompareFace(f: FaceKeyDto): boolean;
  removeCompareFace(key: string): void;
  /** Gỡ các face khỏi phiên (không đọc được / thêm thất bại); không áp mức tối thiểu 2. */
  pruneCompareFaces(keys: string[]): void;
  toggleComparePin(key: string): void;
  setCompareOverlay(on: boolean): void;
  toggleCompareOverlayFace(key: string): void;
  openPairThese(faces: FaceKeyDto[]): void;
  openDesk(desk: DeskState): void;
  openStudio(): void;
  closeDesk(): void;
  closePairThese(): void;
  toggleSettings(): void;
  refreshActive(api: Api): Promise<void>;
  /** Tính lại "Có sẵn trên máy" từ hệ điều hành (mở app, đối soát, quay lại cửa sổ, sau mỗi lần bật/tắt). */
  refreshAvailable(api: Api): Promise<void>;
  bumpLibrary(reloadGrid?: boolean): void;
  bumpContent(): void;
}

export const faceKey = (k: FaceKeyDto): string => `${k.hashHex}:${k.faceIndex}`;
export const parseFaceKey = (id: string): FaceKeyDto => {
  const i = id.lastIndexOf(':');
  return { hashHex: id.slice(0, i), faceIndex: Number(id.slice(i + 1)) };
};

/** Metadata dùng cho discovery/stats; không phụ thuộc membership của family/Gần đây/Đang bật. */
export function toMetadataQuery(s: Pick<UiState, 'view' | 'query' | 'viOnly'> & Partial<Pick<UiState, 'filters'>>): GridQuery {
  const q: GridQuery = { ...s.filters };
  if (s.view === 'star') q.favoritesOnly = true;
  else if (s.view.startsWith('col:')) q.collectionId = Number(s.view.slice(4));
  else if (s.view.startsWith('src:')) q.sourceIds = [Number(s.view.slice(4))];
  if (s.query.trim()) q.text = s.query.trim();
  if (s.viOnly && !q.vi) q.vi = 'full';
  // Chỉ báo ngôn ngữ trên thẻ theo ngôn ngữ đang lọc (đầu tiên); không lọc thì mặc định của backend (vie).
  if (q.langs?.length && !q.badgeLang) q.badgeLang = q.langs[0].code;
  return q;
}

/** Sort đang áp dụng: sort đã lưu, trừ khi đang sắp tạm theo một chiều tính cách vẫn còn được lọc. */
export function activeSort(s: Pick<UiState, 'sort' | 'wordSort' | 'filters'>): SortPrefs {
  if (!s.wordSort || !s.filters.personality?.includes(s.wordSort)) return s.sort;
  return { by: s.wordSort, desc: true, explicit: true, ...(s.sort.group ? { group: true } : {}) };
}

/** Gần đây/Đang bật/family giới hạn library bằng faceKeys; discovery dùng toMetadataQuery. */
export function toGridQuery(s: Pick<UiState, 'view' | 'query' | 'viOnly' | 'recentViews' | 'active'> & Partial<Pick<UiState, 'filters' | 'familyScope' | 'similarScope' | 'sort' | 'layout'>>): GridQuery {
  const q = toMetadataQuery(s);
  // Sắp xếp của người dùng; 'match' chỉ khi đang có chữ tìm. Gần đây / Đang bật ghi đè bên dưới (thứ tự đưa vào).
  // Khớp chỉ khi đang tìm (mặc định lúc tìm); Tên/Ngày/Weight tường minh xếp thuần theo trường. Match không có chiều.
  const so = s.sort && effectiveSort(s.sort, !!s.query.trim());
  if (so && so.by === 'match') q.sort = 'match';
  else if (so && (so.explicit || !isDefaultSort(so))) { q.sort = so.by; q.descending = so.desc; }
  if (s.sort?.group && s.layout !== 'grid') q.groupByFamily = true; // Danh sách: tiêu đề nhóm (R3). Lưới gộp = một thẻ/family, không cần tiêu đề
  if (s.view === 'recent') {
    q.faceKeys = s.recentViews.slice(0, FACE_KEYS_MAX).map(r => parseFaceKey(r.face));
    q.sort = 'match';
  } else if (s.view === 'active') {
    q.faceKeys = [...s.active].flatMap(([hashHex, faces]) => faces.map(faceIndex => ({ hashHex, faceIndex }))).slice(0, FACE_KEYS_MAX);
    q.sort = 'match';
  }
  if (s.familyScope) q.faceKeys = s.familyScope.faces;
  if (s.similarScope) { q.faceKeys = s.similarScope.faces.slice(0, FACE_KEYS_MAX); q.sort = 'match'; q.descending = false; } // thứ tự = giống nhất trước
  return q;
}

export const dropTags = (f: LibraryFilters): LibraryFilters => { const { tagIds: _, ...rest } = f; return rest; };

/** Thẻ duy nhất đang lọc (chế độ "xem một thẻ" của thanh bên); nhiều thẻ hoặc không có → null. */
export const singleTagId = (f: LibraryFilters): number | null => (f.tagIds?.length === 1 ? f.tagIds[0] : null);

const SECTIONS: SectionKey[] = ['col', 'src', 'tag'];
/** Nhóm mới mặc định mở: lưu phần đã ĐÓNG (`closedSections`) để dữ liệu cũ không có trường này vẫn mở. */
const DEFAULT_OPEN: SectionKey[] = ['case', 'online'];
const toDto = (s: UiState): UiStateDto => ({
  sidebarCollapsed: s.sidebarCollapsed,
  openSections: SECTIONS.filter(k => s.openSections[k]),
  closedSections: DEFAULT_OPEN.filter(k => !s.openSections[k]),
  layout: s.layout,
  sampleSize: s.sampleSize,
  infoExpanded: s.infoExpanded,
});
const fromDto = (d: UiStateDto): Pick<UiState, 'sidebarCollapsed' | 'openSections' | 'layout' | 'sampleSize' | 'infoExpanded'> => ({
  sidebarCollapsed: d.sidebarCollapsed,
  openSections: { col: d.openSections.includes('col'), src: d.openSections.includes('src'), tag: d.openSections.includes('tag'), case: !(d.closedSections ?? []).includes('case'), online: !(d.closedSections ?? []).includes('online') },
  layout: d.layout === 'list' ? 'list' : 'grid', // 'family' (≤0.7) = Lưới + gộp theo family, xem hydrate
  sampleSize: Math.min(SAMPLE_MAX, Math.max(SAMPLE_MIN, d.sampleSize)),
  infoExpanded: d.infoExpanded,
});

/** Overlay đang bật mà việc bỏ cột làm cạn danh sách chọn → chọn lại mốc + font kế tiếp (chỉ khi do bỏ cột; tự bỏ chọn hết thì giữ nguyên). */
const reseedOverlay = (on: boolean, ids: string[], faces: FaceKeyDto[]): string[] => (on && ids.length === 0 ? faces.slice(0, 2).map(faceKey) : ids);

export type UiStore = UseBoundStore<StoreApi<UiState & UiActions>>;

/** Đi vào hoặc rời Google Fonts: đổi chỗ bộ lọc đang dùng với bộ đang cất. */
const swapFilters = (s: UiState, to: View): Partial<UiState> => ((s.view === 'gf') === (to === 'gf') ? {} : { filters: s.parkedFilters, parkedFilters: s.filters, viOnly: s.parkedFilters.vi === 'full' });

export function createUiStore(): UiStore {
  const initial = fromDto(DEFAULT_UI_STATE);
  let stop: (() => void) | undefined;
  const store: UiStore = create<UiState & UiActions>()((set, get) => ({
    filters: {}, parkedFilters: {}, familyScope: null, similarScope: null, view: 'all', query: '', viOnly: false, sample: defaultSample(), sort: { ...DEFAULT_SORT }, wordSort: null, groupCollapsed: new Set(), groupScope: '',
    selectedId: null, style: null, panelTab: 'spec', active: new Map<string, readonly number[]>(), activeScope: new Map<string, 'session' | 'persistent'>(), activeReasons: new Map<string, readonly ReasonDto[]>(), activeReasonNames: new Map<string, readonly ReasonNamesDto[]>(), available: new Map<string, { owner: OwnerDto; path: string }>(), recentViews: [], addFolderRequest: 0, settingsOpen: false, compare: null, compareSession: null, pairThese: null, desk: null, deskReturn: null, libraryRev: 0, gridRev: 0, contentRev: 0, studio: false, ...initial,

    setFilters: filters => set(s => ({ filters, viOnly: filters.vi === 'full', wordSort: s.wordSort && filters.personality?.includes(s.wordSort) ? s.wordSort : null })),
    openSimilar: (scope, scrollTop = 0) => set(s => ({ similarScope: { ...scope, back: { view: s.view, query: s.query, viOnly: s.viOnly, filters: s.filters, familyScope: s.familyScope, sort: s.sort, scrollTop } }, familyScope: null, view: 'all', query: '', selectedId: null, style: null, settingsOpen: false, compare: null, pairThese: null, desk: null, studio: false })),
    finishSimilar: (face, faces, scores) => set(s => (s.similarScope?.loading && s.similarScope.face.hashHex === face.hashHex && s.similarScope.face.faceIndex === face.faceIndex ? { similarScope: { ...s.similarScope, faces, scores, loading: false, error: undefined } } : {})),
    failSimilar: (face, error) => set(s => (s.similarScope?.loading && s.similarScope.face.hashHex === face.hashHex && s.similarScope.face.faceIndex === face.faceIndex ? { similarScope: { ...s.similarScope, loading: false, error } } : {})),
    setSimilarSource: on => set(s => (s.similarScope ? { similarScope: { ...s.similarScope, includeSource: on } } : {})),
    // Bộ lọc / viOnly / sort đổi hay reset TRONG lúc xem Similar là lựa chọn mới nhất: giữ nguyên, không ghi đè bằng ảnh chụp lúc mở.
    closeSimilar: () => set(s => (s.similarScope ? { ...s.similarScope.back, filters: s.filters, viOnly: s.viOnly, sort: s.sort, similarScope: null, selectedId: null } : {})),
    openFamily: familyScope => set(s => ({ ...swapFilters(s, 'all'), similarScope: null, filters: dropTags(s.view === 'gf' ? s.parkedFilters : s.filters), familyScope, view: 'all', query: '', selectedId: null, style: null, panelTab: 'spec', settingsOpen: false, compare: null, pairThese: null, desk: null, studio: false })),
    setView: v => set(s => ({ ...swapFilters(s, v), view: v, familyScope: null, similarScope: null, settingsOpen: false, compare: null, pairThese: null, desk: null, studio: false })),
    // Mục "Thẻ" ở thanh bên đặt tagIds = [id] (thay mọi thẻ đang chọn); bấm lại thẻ đang là thẻ duy nhất thì bỏ.
    setTag: t => set(s => (s.view === 'gf' ? { ...swapFilters(s, 'all'), view: 'all' as const, filters: t === null ? dropTags(s.parkedFilters) : { ...s.parkedFilters, tagIds: [Number(t)] } } : { filters: t === null ? dropTags(s.filters) : { ...s.filters, tagIds: [Number(t)] }, familyScope: null, settingsOpen: false, compare: null, pairThese: null, desk: null, studio: false })),
    // Xoá hết chữ tìm: Khớp không còn nghĩa → về mặc định (không để sort treo ở Khớp).
    setQuery: q => set(s => ({ query: q, familyScope: null, similarScope: null, ...(!q.trim() && s.sort.by === 'match' ? { sort: { ...DEFAULT_SORT } } : {}) })),
    setViOnly: on => set(s => { const { vi: _vi, ...rest } = s.filters; return { viOnly: on, filters: on ? { ...rest, vi: 'full' } : rest }; }),
    setLayout: l => set({ layout: l }),
    setSample: s => set({ sample: s }),
    setSampleSize: n => set({ sampleSize: Math.min(SAMPLE_MAX, Math.max(SAMPLE_MIN, Math.round(n))) }),
    select: id => set(s => {
      if (s.selectedId === id) return s;
      if (id === null) return { selectedId: null, style: null };
      const recentViews = [{ face: id, at: Date.now() }, ...s.recentViews.filter(r => r.face !== id)].slice(0, RECENT_MAX);
      return { selectedId: id, style: null, recentViews };
    }),
    setStyle: s => set({ style: s }),
    setPanelTab: t => set({ panelTab: t }),
    toggleSidebar: () => set(s => ({ sidebarCollapsed: !s.sidebarCollapsed })),
    toggleSection: k => set(s => ({ openSections: { ...s.openSections, [k]: !s.openSections[k] } })),
    setSettingsOpen: on => set({ settingsOpen: on }),
    openCompare: faces => {
      if (faces.length < COMPARE_MIN) return;
      const f = faces.slice(0, COMPARE_MAX);
      set({ compare: f, compareSession: { faces: f, pinned: [], overlayOn: false, overlayIds: [] }, pairThese: null, desk: null, studio: false, deskReturn: get().desk, settingsOpen: false });
    },
    setSortBy: by => set(s => ({ wordSort: null, sort: { by, desc: defaultDesc(by), explicit: true, ...(s.sort.group ? { group: true } : {}) } })),
    setSortDesc: desc => set(s => ({ wordSort: null, sort: { ...activeSort(s), desc, explicit: true } })),
    setGroupByFamily: on => set(s => ({ sort: on ? { ...s.sort, group: true } : (({ group: _g, ...rest }) => rest)(s.sort) })),
    setGroupCollapsed: (family, collapse) => set(s => { if (s.groupCollapsed.has(family) === collapse) return s; const n = new Set(s.groupCollapsed); if (collapse) n.add(family); else n.delete(family); return { groupCollapsed: n }; }),
    syncGroupScope: key => set(s => (s.groupScope === key ? s : { groupScope: key, groupCollapsed: s.groupCollapsed.size ? new Set() : s.groupCollapsed })),
    resetSort: () => set({ sort: { ...DEFAULT_SORT } }),
    closeCompareSession: () => set({ compare: null, compareSession: null }),
    clearRecent: () => set({ recentViews: [] }),
    closeCompare: () => set(s => ({ compare: null, desk: s.deskReturn, deskReturn: null })),
    resumeCompare: () => set(s => (s.compareSession ? { compare: s.compareSession.faces, pairThese: null, desk: null, studio: false, settingsOpen: false } : s)),
    addCompareFace: f => {
      const s = get(); const cs = s.compareSession;
      if (!cs || cs.faces.length >= COMPARE_MAX || cs.faces.some(x => faceKey(x) === faceKey(f))) return false;
      const faces = [...cs.faces, f];
      set({ compareSession: { ...cs, faces }, compare: s.compare ? faces : s.compare });
      return true;
    },
    removeCompareFace: key => set(s => {
      const cs = s.compareSession;
      if (!cs || cs.faces.length <= COMPARE_MIN || !cs.faces.some(x => faceKey(x) === key)) return s;
      const faces = cs.faces.filter(x => faceKey(x) !== key);
      const overlayIds = reseedOverlay(cs.overlayOn, cs.overlayIds.filter(k => k !== key), faces);
      return { compareSession: { ...cs, faces, pinned: cs.pinned.filter(k => k !== key), overlayIds }, compare: s.compare ? faces : s.compare };
    }),
    pruneCompareFaces: keys => set(s => {
      const cs = s.compareSession;
      if (!cs || !cs.faces.some(x => keys.includes(faceKey(x)))) return s;
      const faces = cs.faces.filter(x => !keys.includes(faceKey(x)));
      const overlayIds = reseedOverlay(cs.overlayOn, cs.overlayIds.filter(k => !keys.includes(k)), faces);
      return { compareSession: { ...cs, faces, pinned: cs.pinned.filter(k => !keys.includes(k)), overlayIds }, compare: s.compare ? faces : s.compare };
    }),
    toggleComparePin: key => set(s => {
      const cs = s.compareSession;
      if (!cs || !cs.faces.some(x => faceKey(x) === key)) return s;
      return { compareSession: { ...cs, pinned: cs.pinned.includes(key) ? cs.pinned.filter(k => k !== key) : [...cs.pinned, key] } };
    }),
    setCompareOverlay: on => set(s => {
      const cs = s.compareSession;
      if (!cs) return s;
      // Bật lần đầu chưa chọn font nào: chọn sẵn mốc + font kế tiếp để có cái xem ngay.
      const overlayIds = on && cs.overlayIds.length === 0 ? cs.faces.slice(0, 2).map(faceKey) : cs.overlayIds;
      return { compareSession: { ...cs, overlayOn: on, overlayIds } };
    }),
    toggleCompareOverlayFace: key => set(s => {
      const cs = s.compareSession;
      if (!cs || !cs.faces.some(x => faceKey(x) === key)) return s;
      if (cs.overlayIds.includes(key)) return { compareSession: { ...cs, overlayIds: cs.overlayIds.filter(k => k !== key) } };
      if (cs.overlayIds.length >= OVERLAY_MAX) return s;
      return { compareSession: { ...cs, overlayIds: [...cs.overlayIds, key] } };
    }),
    openPairThese: faces => { if (faces.length >= 2) set({ pairThese: faces.slice(0, 4), compare: null, desk: null, studio: false, settingsOpen: false }); },
    closePairThese: () => set({ pairThese: null }),
    openDesk: desk => set({ desk, studio: false, compare: null, pairThese: null, settingsOpen: false }),
    openStudio: () => set({ studio: true, desk: null, deskReturn: null, compare: null, pairThese: null, settingsOpen: false }),
    closeDesk: () => set({ desk: null, studio: false, deskReturn: null }),
    toggleSettings: () => set(s => ({ settingsOpen: !s.settingsOpen })),
    requestAddFolder: () => set(s => ({ addFolderRequest: s.addFolderRequest + 1 })),
    toggleInfo: () => set(s => ({ infoExpanded: !s.infoExpanded })),
    bumpContent: () => set(s => ({ contentRev: s.contentRev + 1 })),
    bumpLibrary: (reloadGrid = false) => set(s => ({ libraryRev: s.libraryRev + 1, gridRev: reloadGrid ? s.gridRev + 1 : s.gridRev })),

    async refreshActive(api) {
      const st = await api.activationState();
      const on = st.filter(x => x.state === 'active');
      set({ active: new Map(on.map(x => [x.hashHex, x.faces] as const)), activeScope: new Map(on.map(x => [x.hashHex, x.scope] as const)), activeReasons: new Map(on.map(x => [x.hashHex, x.reasons] as const)), activeReasonNames: new Map(on.filter(x => x.reasonNames).map(x => [x.hashHex, x.reasonNames as ReasonNamesDto[]] as const)) });
    },

    async refreshAvailable(api) {
      const list = await api.activationAvailability();
      set({ available: new Map(list.map(a => [a.hashHex, { owner: a.owner, path: a.path }] as const)) });
    },

    async hydrate(api) {
      stop?.();
      const saved = await api.getUiState();
      set(fromDto(saved));
      try {
        const parsed = JSON.parse((await api.getSetting(RECENT_KEY)) ?? '[]');
        set({ recentViews: Array.isArray(parsed) ? parsed.filter((r: RecentView) => typeof r?.face === 'string' && typeof r?.at === 'number').slice(0, RECENT_MAX) : [] });
      } catch { set({ recentViews: [] }); }
      try { set({ sort: parseSort(await api.getSetting(SORT_KEY)) }); } catch { set({ sort: { ...DEFAULT_SORT } }); }
      let sortWritten = serializeSort(get().sort);
      let sortTimer: ReturnType<typeof setTimeout> | undefined;
      // Ghi ngay phần còn treo khi dừng / đóng cửa sổ; `sortWritten` chỉ cập nhật sau khi ghi thành công (lỗi thì lần đổi sau thử lại).
      const flushSort = () => {
        clearTimeout(sortTimer); sortTimer = undefined;
        const now = serializeSort(get().sort);
        if (now === sortWritten) return;
        api.setSetting(SORT_KEY, now).then(() => { sortWritten = now; }, e => console.warn('set_setting failed', e));
      };
      window.addEventListener('pagehide', flushSort);
      let recentWritten = JSON.stringify(get().recentViews);
      let recentTimer: ReturnType<typeof setTimeout> | undefined;
      let written = JSON.stringify(toDto(get()));
      let timer: ReturnType<typeof setTimeout> | undefined;
      const unsub = store.subscribe(() => {
        const sjson = serializeSort(get().sort);
        if (sjson !== sortWritten) {
          clearTimeout(sortTimer);
          sortTimer = setTimeout(flushSort, PERSIST_DEBOUNCE_MS);
        }
        const rjson = JSON.stringify(get().recentViews);
        if (rjson !== recentWritten) {
          clearTimeout(recentTimer);
          recentTimer = setTimeout(() => {
            const now = JSON.stringify(get().recentViews);
            if (now === recentWritten) return;
            recentWritten = now;
            api.setSetting(RECENT_KEY, now).catch(e => console.warn('set_setting failed', e));
          }, RECENT_DEBOUNCE_MS);
        }
        clearTimeout(timer);
        timer = setTimeout(() => {
          const dto = toDto(get());
          const json = JSON.stringify(dto);
          if (json === written) return;
          written = json;
          api.setUiState(dto).catch(e => console.warn('set_ui_state failed', e));
        }, PERSIST_DEBOUNCE_MS);
      });
      // Pref cũ layout 'family' → Lưới + gộp; đặt sau khi đã theo dõi để cả hai được ghi lại.
      // `written = ''`: ép ghi lại ui state, nếu không 'family' còn nằm trong DB và lần mở sau lại bật gộp dù người dùng đã tắt.
      if (saved.layout === 'family') { written = ''; set(s => ({ layout: 'grid', sort: { ...s.sort, group: true } })); }
      stop = () => { unsub(); clearTimeout(timer); clearTimeout(recentTimer); window.removeEventListener('pagehide', flushSort); flushSort(); };
    },
  }));
  return store;
}

export const useUiStore = createUiStore();

// Chữ mẫu còn là mặc định → đổi theo ngôn ngữ giao diện (lúc khởi động / khi người dùng đổi ngôn ngữ). Chữ người dùng đã gõ không bao giờ bị ghi đè.
subscribeLocale(() => { const s = useUiStore.getState().sample; if (isDefaultSample(s) && s !== defaultSample()) useUiStore.setState({ sample: defaultSample() }); });
