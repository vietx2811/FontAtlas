/**
 * Chế độ "Theo họ": mỗi họ một thẻ (mọi weight trong một thẻ). Bấm thẻ = chọn + Side Peek; bấm đúp/Enter = vào các kiểu của họ;
 * ⌘ bật tắt, ⇧ chọn dải, ⌘A chọn hết, Esc bỏ chọn, mũi tên chuyển chọn (⇧ mở rộng). Chuột phải = thao tác cho các họ đang chọn.
 * TODO: kéo thả cả họ vào Font Set/Combo; kéo ra ngoài app = mọi file của họ.
 */
import { userTagsFirst } from '../../store/tags';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Api, FaceQuery } from '../../api';
import { toFaceQueryDto } from '../../api/tauri';
import type { FamilyCardDto, FamilyKeyDto, FamilyQueryDto, TagDto } from '../../bindings';
import { FamilyCard } from '../../features/library-grid/FamilyCard';
import { markReady } from '../../store/readiness';
import { defaultStyleIndex } from '../../features/library-grid/useHoverScrub';
import { createPreviewSource } from '../../features/library-grid/familyPreview';
import { useLate } from '../../features/library-grid/useLate';
import { useFastScroll } from '../../features/library-grid/useFastScroll';
import { pagesFor } from '../../features/library-grid/pageWindow';
import '../../features/library-grid/gridPending.css';
import type { FontFaceLoader } from '../../features/library-grid/fontFaceLoader';
import { t, tn, formatNumber } from '../../i18n';
import { fileFormat } from '../../features/library-grid/FaceCell';
import { bucketFor, cardHeight, cellMinWidth } from '../../features/library-grid/types';
import { useCardFields } from '../../store/cardFields';
import { useNoticeStore } from '../../store/notices';
import { useScanStore } from '../../store/scan';
import { useFamilySelection } from '../../store/familySelection';
import { usePairingsRev } from '../../store/pairingsRev';
import { SELECT_MAX, useFavoriteStore, useStarDelta } from '../../store/selection';
import { useUiStore } from '../../store/ui';
import { useFaceActions } from '../faces/FaceActions';
import { Modal } from '../Modal';
import { NoteMark } from '../ui/noteMark';
import { Icon, type IconName } from '../sidebar/icons';
import { Menu, type MenuAnchor, type MenuEntry } from '../ui/Menu';
import { arrangeMenu, menuItem } from '../faces/menuSpec';
import { pairingEntries } from '../faces/faceMenuModel';
import { copyText } from '../faces/FaceActions';
import { dropFacesInto } from '../dnd/dropFaces';
import { compareRows, pairRows, shortcutBlocked } from './SelectionPill';
import { runReanalyze } from '../faces/reanalyze';

const GAP = 8; const PAGE = 100; const OVERSCAN = 2;
/** Số trang giữ lại mỗi phía ngoài vùng đang xem; xa hơn thì bỏ khỏi state (thư viện 100k họ), cuộn về đọc lại. */
const KEEP_PAGES = 3;
type Slots = (FamilyCardDto | undefined)[];
const dropPages = (cards: Slots, pages: number[]): Slots => {
  const next = cards.slice();
  for (const p of pages) for (let i = p * PAGE; i < Math.min(next.length, (p + 1) * PAGE); i++) delete next[i];
  return next;
};
/**
 * Có bộ lọc hay mục (nguồn, Font Set, thẻ, Gần đây, Đang bật…) thu hẹp tập face không. Chỉ gửi `measured` khi cần: backend khớp một họ
 * khi có ít nhất một face lọt qua (chỉ bộ lọc ĐO mới loại họ chưa đo).
 */
export function restrictsFaces(q: FaceQuery): boolean {
  const some = (a: unknown[] | undefined) => !!a?.length;
  return !!(q.vi || q.variable != null || q.italic != null || q.collectionId != null || q.faceKeys || q.weightClass || q.widthClass || q.color != null || q.minConfidence != null || q.confidentOnly)
    || some(q.tagIds)
    || [q.license, q.sourceIds, q.rawAxisRanges, q.classes, q.subclasses, q.traits, q.langs, q.anatomy, q.otFeatures, q.formats, q.gfTags, q.foundries, q.designers, q.personality].some(some);
}
/** Truy vấn face (bộ lọc của thanh lọc) → truy vấn họ của một nguồn. */
export function familyQueryOf(source: 'library' | 'google', q: FaceQuery, text: string | undefined, favorites = false): Partial<FamilyQueryDto> {
  return {
    sources: [source], text: text?.trim() || null, favoritesOnly: favorites || !!q.favoritesOnly,
    // Thẻ đi qua `measured` (ít nhất một face mang thẻ); `tagIds` cấp trên đòi MỌI face trong họ có thẻ.
    tagIds: [], styleCount: q.styleCount ?? null, measured: restrictsFaces(q) ? toFaceQueryDto({ ...q, text: undefined }) : null,
  };
}
export const familyId = (k: FamilyKeyDto): string => `${k.source}\u0000${k.family}`;
/** Face đại diện cho họ (kiểu đang hiện trên thẻ, không có thì kiểu đầu tiên có file). Họ chưa tải: null. */
export const repFace = (c: FamilyCardDto) => c.styles[defaultStyleIndex(c.styles, c.previewStyle)]?.face ?? c.styles.find(s => s.face)?.face ?? null;
const localFaces = (c: FamilyCardDto) => c.styles.flatMap(s => (s.face ? [s.face] : []));
/** Hành động chỉ áp được cho một phần nhóm thì ghi rõ. */
const applies = (n: number, m: number): string | undefined => (n < m ? t('fam.applies', { n, m }) : undefined);

/** Lưới dùng cho một nguồn trực tuyến: truy vấn riêng thay cho truy vấn face của Library, cùng thẻ và thao tác. */
export type FamilyScope = {
  /** Phải ổn định (useMemo): đổi tham chiếu = truy vấn mới. */
  query: Partial<FamilyQueryDto>;
  /** Đổi khi dữ liệu nguồn đổi (tải xong, gỡ…): đọc lại tại chỗ. */
  rev: number;
  mark(card: FamilyCardDto): React.ReactNode;
  /** Mục menu riêng của nguồn, đứng sau Bật/Tắt. */
  entries(targets: FamilyCardDto[]): MenuEntry[];
  open(card: FamilyCardDto): void;
  /** Đang chọn nhiều hơn một họ (hoặc không còn chọn): đóng khung xem nhanh. */
  closePeek?(): void;
  /** `excluded`: số họ chưa tải bị loại chỉ vì bộ lọc cần đo. */
  onResult(total: number, excluded: number): void;
  onError(e: unknown): void;
  /** Sau một thao tác trên thẻ. */
  changed(): void;
  /** Các họ vừa được đánh dấu yêu thích (lưu xong). */
  favorited?(cards: FamilyCardDto[]): void;
};

type Props = {
  scope?: FamilyScope;
  api: Api; loader: FontFaceLoader | null; query: FaceQuery; sample: string; emptyState?: React.ReactNode;
  width?: number; height?: number; bottomInset?: number; fontSize?: number;
};

export function FamilyGrid({ scope, api, loader, query, sample, emptyState, width, height, bottomInset = 0, fontSize = 30 }: Props): React.JSX.Element {
  const scanVersion = useScanStore(s => s.version);
  const libraryRev = useUiStore(s => s.libraryRev);
  const contentRev = useUiStore(s => s.contentRev);
  const favoritesView = useUiStore(s => s.view === 'star');
  const filteredTags = useUiStore(s => s.filters.tagIds);
  const [cards, setCards] = useState<(FamilyCardDto | undefined)[] | null>(null);
  const [tags, setTags] = useState<TagDto[]>([]);
  const [cases, setCases] = useState<{ id: number; name: string; faceCount: number }[]>([]);
  const selected = useFamilySelection(s => s.cards);
  const pairingsRev = usePairingsRev(s => s.rev);
  const setSelected = useFamilySelection(s => s.set);
  const faceActions = useFaceActions();
  const selectedId = useUiStore(s => s.selectedId);
  const view = useUiStore(s => s.view);
  const [menu, setMenu] = useState<{ at: MenuAnchor; targets: FamilyCardDto[]; el: HTMLElement | null } | null>(null);
  const [confirm, setConfirm] = useState<{ cards: FamilyCardDto[]; files: number } | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const scrolling = useFastScroll();
  const heading = useRef<{ top: number; dir: -1 | 0 | 1 }>({ top: 0, dir: 0 });
  const [size, setSize] = useState({ w: width ?? 0, h: height ?? 0 });
  const gen = useRef(0);
  const asked = useRef(new Set<number>());
  /** Trang đầu và cuối đang vẽ. */
  const shown = useRef<[number, number]>([0, 0]);
  const swap = useRef(0);
  const [pending, setPending] = useState(false);
  /** Truy vấn thay thẻ (lọc đổi) bị lỗi: không giữ thẻ của truy vấn trước như thể bộ lọc đã chạy. */
  const [loadError, setLoadError] = useState<string | null>(null);
  /** Số họ chưa đo bị bộ lọc đo loại (chỉ lưới Library; trang Online Sources tự hiện qua scope). */
  const [excluded, setExcluded] = useState(0);
  const late = useLate(pending);
  const anchor = useRef<number | null>(null);

  useEffect(() => {
    if (width !== undefined && height !== undefined) { setSize({ w: width, h: height }); return; }
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [width, height]);

  const scopeQuery = scope?.query;
  const scopeRef = useRef(scope); scopeRef.current = scope;
  const familyQuery = useMemo((): Partial<FamilyQueryDto> => scopeQuery ?? ({
    ...familyQueryOf('library', query, query.text, favoritesView),
    sort: query.sort === 'added' ? 'dateAdded' : 'name', descending: query.descending ?? false,
  }), [scopeQuery, query, favoritesView]);

  const load = useCallback(async (page: number, g: number) => {
    asked.current.add(page);
    try {
      const r = await api.queryFamilies({ ...familyQuery, offset: page * PAGE, limit: PAGE });
      if (g !== gen.current) return;
      if (swap.current !== g && !asked.current.has(page)) return; // đã cuộn xa và bỏ trang này trong lúc chờ
      const first = swap.current === g; // lần đầu của truy vấn mới: thay hẳn, không trộn với thẻ cũ
      scopeRef.current?.onResult(r.total, r.excludedUnmeasured);
      if (!scopeRef.current) setExcluded(r.excludedUnmeasured ?? 0);
      if (first) { swap.current = 0; setPending(false); setLoadError(null); if (box.current) box.current.scrollTop = 0; setScrollTop(0); }
      setCards(prev => {
        const next = !first && prev && prev.length === r.total ? prev.slice() : new Array<FamilyCardDto | undefined>(r.total);
        r.items.forEach((c, i) => { next[r.offset + i] = c; });
        return next;
      });
    } catch (e) {
      asked.current.delete(page);
      if (g === gen.current) {
        const first = swap.current === g;
        swap.current = 0; setPending(false); console.warn('query_families failed', e); scopeRef.current?.onError(e);
        if (first) { setCards([]); setExcluded(0); setLoadError(e instanceof Error ? e.message : String(e)); } // thẻ cũ thuộc truy vấn khác
        else setCards(p => p ?? []);
      }
    }
  }, [api, familyQuery]);

  /** Dữ liệu đổi (quét, chép vào Library, vừa sửa): đọc lại các trang đang có, giữ vị trí cuộn. */
  const reload = useCallback(() => {
    const g = ++gen.current;
    if (swap.current) swap.current = g; // đọc lại khi còn chờ truy vấn mới: lượt này mới là lượt thay thẻ
    // Chỉ đọc lại các trang quanh chỗ đang xem; trang khác bỏ đi (dữ liệu cũ), cuộn tới thì đọc.
    const [a, b] = shown.current;
    const near = [...asked.current].filter(p => p >= a - 1 && p <= b + 1);
    const far = [...asked.current].filter(p => !near.includes(p));
    if (far.length) setCards(prev => prev && dropPages(prev, far));
    const pages = !asked.current.size ? [0] : near.length ? near : [a];
    asked.current = new Set();
    pages.forEach(p => void load(p, g));
  }, [load]);
  const retryLoad = () => { setLoadError(null); asked.current = new Set(); swap.current = gen.current + 1; setPending(true); reload(); };

  // Chỉ danh sách thành viên đổi (Gần đây/Đang bật cập nhật ngay khi chọn thẻ) thì đọc lại tại chỗ, không coi là truy vấn mới.
  const queryId = `${view}:${JSON.stringify(familyQuery, (k, v) => (k === 'faceKeys' ? undefined : v))}`;
  const lastQuery = useRef<string | null>(null);
  useEffect(() => {
    if (lastQuery.current === queryId) { reload(); return; }
    lastQuery.current = queryId;
    // Giữ thẻ cũ tới khi truy vấn mới trả về (không chớp trống); vùng chọn bỏ ngay.
    asked.current = new Set(); clearPicked(); anchor.current = null;
    swap.current = gen.current + 1; setPending(true);
    reload();
  }, [reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const dataRev = `${scanVersion}:${libraryRev}:${contentRev}:${scope?.rev ?? 0}`;
  const seen = useRef(dataRev);
  const selectedRef = useRef(selected); selectedRef.current = selected;
  useEffect(() => {
    if (seen.current === dataRev) return;
    seen.current = dataRev;
    reload();
    // Họ đã bị gỡ thì bỏ khỏi vùng chọn; họ còn lại lấy dữ liệu mới.
    void Promise.all([...selectedRef.current].map(([id, c]) => api.getFamilyCard(c.key).then(x => [id, x] as const, () => [id, null] as const))).then(r => {
      if (!r.length) return;
      const next = new Map(useFamilySelection.getState().cards);
      for (const [id, x] of r) if (next.has(id)) { if (x) next.set(id, x); else next.delete(id); }
      setSelected(next);
    });
  }, [dataRev, reload, api]);
  useEffect(() => { let alive = true; api.listCases().then(x => { if (alive) setCases(x); }, () => {}); return () => { alive = false; }; }, [api, libraryRev, pairingsRev]); // Pairing tạo/đổi ở bất kỳ đâu (Studio, thanh bên) → danh sách của menu đọc lại
  // Danh sách Pairing đọc lại CHỈ khi mở menu (chuột phải, nút của thanh chọn / Side Peek mở submenu), khử lặp 500 ms: phủ cả Pairing tạo/khôi phục
  // ngoài wrapper `withPairingsRev` (lệnh trực tiếp, undo) mà không tốn một IPC cho mỗi cú bấm chọn thẻ. Chỉ cập nhật state khi danh sách thật sự đổi.
  useEffect(() => {
    let alive = true;
    const sig = (l: readonly { id: number; name: string; faceCount: number }[]) => l.map(c => `${c.id}:${c.name}:${c.faceCount}`).join('|');
    let last = 0;
    const load = () => {
      const now = Date.now(); if (now - last < 500) return; last = now;
      api.listCases().then(x => { if (alive) setCases(prev => (sig(prev) === sig(x) ? prev : x)); }, () => {});
    };
    const onDown = (e: Event) => { if ((e.target as Element | null)?.closest?.('.fa-selbar-acts, .fa-peek-acts')) load(); };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('contextmenu', load, true);
    return () => { alive = false; document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('contextmenu', load, true); };
  }, [api]);
  useEffect(() => { let alive = true; api.listTags().then(x => { if (alive) setTags(userTagsFirst(x)); }, () => {}); return () => { alive = false; }; }, [api, libraryRev]);

  const firstPageIn = cards !== null;
  useEffect(() => { if (firstPageIn) markReady('view'); }, [firstPageIn]);

  const total = cards?.length ?? 0;
  // Cùng công thức với lưới face (LibraryGrid): bật/tắt gộp thì thẻ giữ nguyên cỡ và cột.
  const density = useCardFields(s => s.density);
  const boxHeight = cardHeight(bucketFor(fontSize), fontSize, density);
  const ROW_H = boxHeight + GAP;
  const cols = Math.max(1, Math.floor((size.w - 28) / (cellMinWidth(fontSize) + GAP)) || 1);
  const rows = Math.ceil(total / cols);
  const first = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
  const last = Math.min(rows, Math.ceil((scrollTop + (size.h || 800)) / ROW_H) + OVERSCAN);
  shown.current = [Math.floor((first * cols) / PAGE), Math.floor(Math.max(0, last * cols - 1) / PAGE)];
  useEffect(() => {
    if (swap.current) return; // thẻ đang hiện là của truy vấn trước: giữ nguyên tới khi có kết quả mới
    const [a, b] = shown.current;
    const far = [...asked.current].filter(p => p < a - KEEP_PAGES || p > b + KEEP_PAGES);
    if (!far.length) return;
    far.forEach(p => asked.current.delete(p));
    setCards(prev => prev && dropPages(prev, far));
  }, [first, last, cols, cards]);
  useEffect(() => {
    for (const p of pagesFor(first * cols, last * cols, total, heading.current.dir, PAGE)) {
      if (!swap.current && !cards?.[p * PAGE] && !asked.current.has(p)) void load(p, gen.current);
    }
  }, [first, last, cols, total, cards, load]);

  const preview = useMemo(() => createPreviewSource(api, loader), [api, loader]);
  const tagNames = useMemo(() => new Map(tags.map(x => [x.id, x.name])), [tags]);
  const filtered = useMemo(() => new Set(filteredTags ?? []), [filteredTags]);
  const showFormat = useCardFields(s => s.fields.includes('format')); // cùng ô "Định dạng file" trong View
  const loadFormat = useMemo(() => {
    const seen = new Map<string, Promise<string | null>>();
    return (c: FamilyCardDto) => {
      const face = c.styles[0]?.face;
      if (!face) return Promise.resolve(null);
      const id = `${face.hashHex}:${face.faceIndex}`;
      let got = seen.get(id);
      if (!got) { got = api.getFace(face, 'vi').then(d => fileFormat(d.row.path)); got.catch(() => seen.delete(id)); seen.set(id, got); }
      return got;
    };
  }, [api]);

  const busy = useRef(false);
  const confirming = useRef(false); confirming.current = !!confirm;
  /** Một thao tác một lúc (bấm đúp không gọi hai lần); lỗi gom theo từng họ, không bỏ dở các họ còn lại. */
  const run = useCallback(async (targets: FamilyCardDto[], job: (c: FamilyCardDto) => Promise<unknown>, after?: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    const errors: string[] = [];
    try {
      for (const c of targets) {
        try { await job(c); } catch (e) { errors.push(`${c.family}: ${e instanceof Error ? e.message : String(e)}`); }
      }
      await after?.();
    } catch (e) { errors.push(e instanceof Error ? e.message : String(e)); } finally { busy.current = false; }
    if (errors.length) useNoticeStore.getState().push({ kind: 'error', text: t('fam.actFail', { msg: errors.join(' · ') }) });
    useUiStore.getState().bumpLibrary(false); // thanh bên + lưới này đọc lại
    scopeRef.current?.changed();
  }, []);
  const refreshActive = () => useUiStore.getState().refreshActive(api);

  /** Bật nhiều họ: họ nào có xung đột tên thì gom lại hỏi một lần, rồi mới gọi lại với proceed. */
  const activate = (targets: FamilyCardDto[], proceed?: boolean) => {
    if (confirming.current && !proceed) return Promise.resolve(); // đang chờ trả lời hộp xác nhận
    const need: FamilyCardDto[] = []; let files = 0; let failed = 0;
    return run(targets, async c => {
      const r = await api.activateFamily(c.key, proceed);
      if (r.needsConfirmation > 0) { need.push(c); files += r.needsConfirmation; }
      failed += r.failed + r.busy;
    }, async () => {
      if (need.length) setConfirm({ cards: need, files });
      if (failed) useNoticeStore.getState().push({ kind: 'error', text: tn('fam.someFailed', { n: failed }) });
      await refreshActive();
    });
  };
  const deactivate = (targets: FamilyCardDto[]) => run(targets, c => api.deactivateFamily(c.key), refreshActive);
  /** Sao không đi qua `run`: `busy` của việc bật/tải sẽ nuốt cú bấm. Đổi ngay trên thẻ, đọc lại sau khi lưu (lỗi thì tự về đúng). */
  const favorite = async (targets: FamilyCardDto[], on: boolean) => {
    // Số ở thanh bên đếm theo face. Chỉ cộng/trừ trước khi biết chắc: đánh dấu họ chưa có sao (mọi face đổi), hoặc bỏ sao họ 1 face.
    const delta = (c: FamilyCardDto) => { const n = c.styles.filter(s => s.face).length; return c.isFavorite === on ? 0 : on ? n : n === 1 ? -1 : 0; };
    useStarDelta.getState().add(targets.reduce((sum, c) => sum + delta(c), 0));
    const ids = new Set(targets.map(c => familyId(c.key)));
    setSelected(new Map([...useFamilySelection.getState().cards].map(([id, c]) => [id, ids.has(id) ? { ...c, isFavorite: on } : c])));
    setCards(p => p && p.map(c => (c && ids.has(familyId(c.key)) ? { ...c, isFavorite: on } : c)));
    const done: FamilyCardDto[] = []; const errors: string[] = [];
    for (const c of targets) {
      try { await api.setFamilyFavorite(c.key, on); done.push(c); } catch (e) { useStarDelta.getState().add(-delta(c)); errors.push(`${c.family}: ${e instanceof Error ? e.message : String(e)}`); }
    }
    if (errors.length) useNoticeStore.getState().push({ kind: 'error', text: t('fam.actFail', { msg: errors.join(' · ') }) });
    if (done.length) {
      useFavoriteStore.setState({ overrides: new Map() }); // dấu tạm theo face đã cũ: mọi face của họ vừa đổi
      if (on) scopeRef.current?.favorited?.(done);
    }
    useUiStore.getState().bumpLibrary(false);
    scopeRef.current?.changed();
  };
  const tag = (targets: FamilyCardDto[], tagId: number, on: boolean) => run(targets, c => api.tagFamilies(tagId, [c.key], on));
  const reveal = (targets: FamilyCardDto[]) => run(targets.slice(0, 1), async c => {
    const face = c.styles.find(s => s.face)?.face;
    if (face) await api.revealInFinder(face);
  });

  const open = (c: FamilyCardDto) => {
    if (scope) { scope.open(c); return; }
    const faces = localFaces(c);
    if (faces.length) useUiStore.getState().openFamily({ name: c.family, faces });
  };

  /** selectedId do lưới này đặt: đổi khác đi (đóng Side Peek, mở font khác) thì vùng chọn họ không còn đúng. */
  const ours = useRef(selectedId);
  const show = (id: string | null) => { ours.current = id; useUiStore.getState().select(id); };
  useEffect(() => {
    if (selectedId === ours.current) return;
    ours.current = selectedId;
    clearPicked(); anchor.current = null;
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Đặt vùng chọn và đồng bộ Side Peek: một họ = xem họ đó; nhiều họ = bảng tóm tắt. */
  const choose = (next: ReadonlyMap<string, FamilyCardDto>) => {
    setSelected(next);
    const one = next.size === 1 ? [...next.values()][0]! : null;
    if (scope) { if (one) scope.open(one); else scope.closePeek?.(); return; }
    const face = one && repFace(one);
    show(face ? `${face.hashHex}:${face.faceIndex}` : null);
  };
  function clearPicked() { setSelected(new Map()); scopeRef.current?.closePeek?.(); }
  const clearAll = () => { anchor.current = null; if (scope) clearPicked(); else choose(new Map()); };

  /** Các họ trong dải [a, b] theo vị trí; trang chưa nạp thì đọc thêm. */
  const rangeCards = async (a: number, b: number): Promise<FamilyCardDto[]> => {
    const loaded = Array.from({ length: b - a + 1 }, (_, i) => cards?.[a + i]);
    if (loaded.every(Boolean)) return loaded as FamilyCardDto[];
    const out: FamilyCardDto[] = [];
    for (let off = a; off <= b; off += PAGE) {
      const r = await api.queryFamilies({ ...familyQuery, offset: off, limit: Math.min(PAGE, b - off + 1) });
      out.push(...r.items);
      if (!r.items.length) break;
    }
    return out;
  };
  const selectRange = (from: number, to: number, add: boolean) => {
    const a = Math.min(from, to); const b = Math.min(Math.max(from, to), a + SELECT_MAX - 1);
    const apply = (list: FamilyCardDto[]) => {
      const next = new Map(add ? useFamilySelection.getState().cards : []);
      list.forEach(x => next.set(familyId(x.key), x));
      choose(next);
    };
    const loaded = Array.from({ length: b - a + 1 }, (_, i) => cards?.[a + i]);
    if (loaded.every(Boolean)) apply(loaded as FamilyCardDto[]);
    else void rangeCards(a, b).then(apply);
  };

  const pick = (c: FamilyCardDto, index: number, e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }) => {
    const toggle = e.metaKey || e.ctrlKey;
    if (e.shiftKey && anchor.current !== null) { selectRange(anchor.current, index, toggle); return; }
    anchor.current = index;
    const id = familyId(c.key);
    if (!toggle) { choose(new Map([[id, c]])); return; }
    const next = new Map(useFamilySelection.getState().cards);
    if (next.has(id)) next.delete(id); else next.set(id, c);
    choose(next);
  };

  /** Mũi tên chuyển vùng chọn; ⇧ mở rộng từ mốc. */
  const wantFocus = useRef<number | null>(null);
  const move = (from: number, key: string, shift: boolean) => {
    const step = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : key === 'ArrowUp' ? -cols : cols;
    const to = from + step;
    if (to < 0 || to >= total) return;
    wantFocus.current = to;
    const el = box.current;
    if (el) {
      const top = Math.floor(to / cols) * ROW_H;
      if (top < el.scrollTop) el.scrollTop = top;
      else if (size.h && top + ROW_H > el.scrollTop + size.h) el.scrollTop = top + ROW_H - size.h;
      setScrollTop(el.scrollTop);
    }
    if (shift) { if (anchor.current === null) anchor.current = from; selectRange(anchor.current, to, false); return; }
    anchor.current = to;
    const x = cards?.[to];
    if (x) choose(new Map([[familyId(x.key), x]]));
  };
  useEffect(() => {
    if (wantFocus.current === null) return;
    const el = box.current?.querySelector<HTMLElement>(`[data-index="${wantFocus.current}"] .fa-fam`);
    if (!el) return;
    wantFocus.current = null;
    el.focus({ preventScroll: true });
  });

  const selectAll = async () => {
    if (!total) return;
    const list = await rangeCards(0, Math.min(total, SELECT_MAX) - 1);
    anchor.current = 0;
    choose(new Map(list.map(x => [familyId(x.key), x])));
    if (total > SELECT_MAX) useNoticeStore.getState().push({ kind: 'info', text: t('sel.firstN', { n: SELECT_MAX, total }) });
  };
  // ⌘A / Esc: không gõ chữ, không menu/hộp thoại, focus ở lưới hoặc ngoài mọi vùng.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = e => {
    if (shortcutBlocked(e)) return;
    const a = document.activeElement;
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
      if (!(box.current?.contains(a) || a === document.body || a === null)) return;
      e.preventDefault(); void selectAll();
    } else if (e.key === 'Escape' && useFamilySelection.getState().cards.size) { e.preventDefault(); clearAll(); }
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  }, []);

  const targetsOf = (c: FamilyCardDto): FamilyCardDto[] => {
    const now = useFamilySelection.getState().cards;
    if (now.has(familyId(c.key))) return [...now.keys()].map(id => cards?.find(x => x && familyId(x.key) === id) ?? now.get(id)!);
    choose(new Map([[familyId(c.key), c]]));
    return [c];
  };

  /** Thêm vào Font Set / Pairing: mọi file đã có của các họ được chọn. */
  const addToLists = (targets: FamilyCardDto[], at: MenuAnchor) => {
    const faceKeys = targets.flatMap(localFaces).slice(0, SELECT_MAX);
    if (!faceKeys.length || !faceActions) return;
    // Menu hiện ngay; danh sách file lấy song song, chỉ cần xong trước khi ghi (thư viện lớn: không bắt người dùng chờ rồi mới thấy menu).
    faceActions.openProjectMenuLazy(() => api.queryFaces({ faceKeys, offset: 0, limit: faceKeys.length }).then(p => p.items), at);
  };

  /** Thêm vào Pairing: dùng kiểu đại diện của họ (như Giống/Ghép). */
  const addRepToCase = async (faces: { hashHex: string; faceIndex: number }[], id: number, name: string) => {
    if (!faces.length) return;
    try {
      const page = await api.queryFaces({ faceKeys: faces, offset: 0, limit: faces.length });
      await dropFacesInto(api, page.items, { kind: 'case', id, name });
    } catch (e) { useNoticeStore.getState().push({ kind: 'error', text: t('fam.actFail', { msg: e instanceof Error ? e.message : String(e) }) }); }
  };
  /** Sao chép tên họ; nhiều họ thì mỗi tên một dòng. */
  const copyFamilyNames = async (targets: FamilyCardDto[]) => {
    try {
      await copyText(targets.map(c => c.family).join('\n'));
      useNoticeStore.getState().push({ kind: 'info', text: targets.length === 1 ? t('faces.copiedFamOne') : t('faces.copiedFamN', { n: formatNumber(targets.length) }) });
    } catch (e) { useNoticeStore.getState().push({ kind: 'error', text: e instanceof Error ? e.message : String(e) }); }
  };

  const entries = (targets: FamilyCardDto[], at: () => MenuAnchor): MenuEntry[] => {
    const m = targets.length;
    const one = m === 1 ? targets[0]! : null;
    const allActive = targets.every(c => c.availability === 'active');
    const allFav = targets.every(c => c.isFavorite);
    const reps = targets.flatMap(c => repFace(c) ?? []);
    const part = applies(reps.length, m);
    const rep = one ? repFace(one) : null;
    /** Giống / Ghép từ họ: dùng kiểu đại diện (Regular, không có thì kiểu đầu) và nói rõ ở mục. */
    const viaRep = one ? t('fam.repHint', { style: one.styles[defaultStyleIndex(one.styles, one.previewStyle)]?.name ?? '' }) : undefined;
    const goRep = (tab: 'sim' | 'pair') => { if (!rep) return; show(`${rep.hashHex}:${rep.faceIndex}`); useUiStore.getState().setPanelTab(tab); };
    const body: MenuEntry[] = [
      ...(one ? [
        menuItem('open', { disabled: !rep && !scope, reason: t('fam.needLocal'), onSelect: () => { if (scope) scope.open(one); else if (rep) show(`${rep.hashHex}:${rep.faceIndex}`); } }),
        ...(scope ? [] : [menuItem('family', { disabled: !localFaces(one).length, reason: t('fam.needLocal'), onSelect: () => open(one) })]),
        menuItem('similar', { hint: viaRep, disabled: !rep || !!scope, reason: t('fam.needLocal'), onSelect: () => goRep('sim') }),
        menuItem('pair', { hint: viaRep, disabled: !rep || !!scope, reason: t('fam.needLocal'), onSelect: () => goRep('pair') }),
      ] : [
        menuItem('compare', { hint: part, disabled: reps.length < 2, reason: t('fam.needLocal'), onSelect: () => compareRows(reps) }),
        menuItem('pair-these', { hint: part, disabled: reps.length < 2, reason: t('fam.needLocal'), onSelect: () => pairRows(reps) }),
      ]),
      menuItem('fav', { onSelect: () => void favorite(targets, !allFav) }, { on: allFav }),
      ...(faceActions ? [menuItem('project', { hint: part, disabled: !reps.length, reason: t('fam.needLocal'), onSelect: () => void addToLists(targets, at()) })] : []),
      ...(cases.length ? [menuItem('pairing', { hint: one ? viaRep : part, disabled: !reps.length || !!scope, reason: t('fam.needLocal'), items: pairingEntries(cases, (id, name) => void addRepToCase(reps, id, name)) })] : []),
      menuItem('tag', {
        disabled: !tags.length, reason: tags.length ? undefined : t('fam.noTags'),
        items: tags.map(x => {
          const has = targets.every(c => c.tagIds.includes(x.id));
          return { id: `tag:${x.id}`, label: x.name, checked: has, onSelect: () => void tag(targets, x.id, !has) };
        }),
      }),
      menuItem('activate', { onSelect: () => void (allActive ? deactivate(targets) : activate(targets)) }, { on: allActive, family: true, multi: m > 1 }),
      menuItem('reanalyze', { hint: applies(targets.filter(c => localFaces(c).length).length, m), disabled: !reps.length, reason: t('fam.needLocal'), onSelect: () => void runReanalyze(api, targets.flatMap(localFaces)) }),
      menuItem('copy', { onSelect: () => void copyFamilyNames(targets) }),
      menuItem('reveal', { disabled: m !== 1 || !targets[0]!.styles.some(s => s.face), onSelect: () => void reveal(targets) }),
    ];
    const own = scope?.entries(targets) ?? [];
    return [...own, ...(own.length ? [{ type: 'sep' as const, id: 'sep-source' }] : []), ...arrangeMenu(body)];
  };

  // Side Peek và thanh chọn dùng đúng các hành động này.
  const api_ = useRef({ entries, open, clearAll }); api_.current = { entries, open, clearAll };
  const scoped = !!scope;
  useEffect(() => {
    useFamilySelection.setState({ actions: {
      entries: (targets, at) => api_.current.entries(targets, at),
      open: scoped ? null : c => api_.current.open(c),
      clear: () => api_.current.clearAll(),
    } });
    return () => { useFamilySelection.setState({ actions: null, cards: new Map() }); };
  }, [scoped]);

  return (
    <div ref={box} className="fa-fam-grid" data-testid="family-grid" data-pending={late || undefined} aria-busy={late || undefined} style={{ width: width ?? '100%', height: height ?? '100%', overflowY: 'auto' }}
      onScroll={e => {
        const top = e.currentTarget.scrollTop, h = heading.current;
        if (top !== h.top) heading.current = { top, dir: top > h.top ? 1 : -1 };
        setScrollTop(top); scrolling.onScroll(top);
      }}
>
      <span className="fa-grid-status" role="status" aria-live="polite" data-testid="grid-status">{late ? t('grid.loading') : ''}</span>
      {loadError && total === 0 && (
        <div className="fa-grid-error note-host" data-testid="grid-error" role="alert">
          <NoteMark inline kind="warn" text={t('grid.loadFail', { msg: loadError })} />
          <button type="button" data-testid="grid-error-retry" onClick={retryLoad}>{t('grid.retry')}</button>
        </div>
      )}
      {cards && total === 0 && !loadError && emptyState}
      {excluded > 0 && !scope && (
        <span className="fa-gf-excluded fa-fam-excluded" data-testid="lib-excluded"><NoteMark inline kind="info" text={t('lib.unmeasured.tip', { n: formatNumber(excluded) })} /><span aria-hidden>{formatNumber(excluded)}</span></span>
      )}
      {total > 0 && (
        <div style={{ position: 'relative', height: rows * ROW_H + bottomInset + GAP }}>
          {Array.from({ length: Math.max(0, last - first) }, (_, r) => first + r).map(r => (
            <div key={r} className="fa-fam-row" style={{ top: r * ROW_H + GAP / 2, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
              {Array.from({ length: cols }, (_, i) => r * cols + i).filter(i => i < total).map(i => {
                const c = cards![i];
                if (!c) return <div key={`s${i}`} className="fa-cell fa-cell-skeleton fa-skel" data-testid="grid-skeleton" style={{ height: boxHeight, '--k': i % cols } as React.CSSProperties} aria-hidden />;
                return (
                  <div key={familyId(c.key)} className="fa-fam-slot" data-selected={selected.has(familyId(c.key)) || undefined} data-testid="family-slot"
                    data-index={i} aria-current={selected.has(familyId(c.key)) || undefined}
                    onClick={e => { if (!(e.target as HTMLElement).closest('button')) pick(c, i, e); }}
                    onMouseDown={e => { if (e.shiftKey) e.preventDefault(); }}
                    onContextMenu={e => { e.preventDefault(); setMenu({ at: { x: e.clientX, y: e.clientY }, targets: targetsOf(c), el: e.currentTarget.querySelector<HTMLElement>('.fa-fam') }); }}
                    onKeyDown={e => {
                      if (/^Arrow/.test(e.key) && !e.altKey && !e.metaKey && !e.ctrlKey && (e.target as HTMLElement).classList.contains('fa-fam')) { e.preventDefault(); move(i, e.key, e.shiftKey); return; }
                      if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
                      e.preventDefault();
                      const rect = e.currentTarget.getBoundingClientRect();
                      setMenu({ at: { rect }, targets: targetsOf(c), el: e.target as HTMLElement });
                    }}>
                    <FamilyCard card={c} defer={scrolling.fast} inView={(r + 1) * ROW_H > scrollTop && r * ROW_H < scrollTop + (size.h || 800)} preview={preview} sample={sample} tagNames={tagNames} filteredTags={filtered} mark={scope?.mark(c)} boxHeight={boxHeight} fontSize={fontSize} lang={query.badgeLang ?? query.langs?.[0]?.code} loadFormat={showFormat ? loadFormat : undefined}
                      onOpen={open} onToggleFavorite={x => void favorite([x], !x.isFavorite)} onToggleActive={x => void (x.availability === 'active' ? deactivate([x]) : activate([x]))} />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
      {menu && <Menu entries={entries(menu.targets, () => menu.at)} anchor={menu.at} label={tn('fam.menu', { n: menu.targets.length })} focusFirst returnFocus={menu.el} onClose={() => setMenu(null)} />}
      {confirm && (
        <Modal title={t('fam.confirm.title')} onClose={() => setConfirm(null)}>
          <p data-testid="family-confirm">{t('fam.confirm.body', { n: confirm.files, name: confirm.cards.map(c => c.family).join(', ') })}</p>
          <div className="fa-fam-confirm-actions">
            <button type="button" onClick={() => setConfirm(null)}>{t('fam.confirm.cancel')}</button>
            <button type="button" className="primary" data-testid="family-confirm-ok" onClick={() => { const c = confirm.cards; setConfirm(null); confirming.current = false; void activate(c, true); }}>{t('fam.confirm.ok')}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
