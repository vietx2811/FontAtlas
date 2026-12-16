import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Api, SourceDto } from '../../api';
import { LibraryGrid } from '../../features/library-grid';
import { createFaceTagSource } from '../../features/library-grid/faceTags';
import { sharedFontLoader } from '../../features/library-grid/sharedLoader';
import type { FaceRow } from '../../features/library-grid';
import type { FamilyGroup, Ranges } from '../../features/library-grid/groupLayout';
import { openPrivacySettings } from '../../privacy';
import { useScanStore } from '../../store/scan';
import { refreshActivation } from '../../store/activationSync';
import { t } from '../../i18n';
import { useNoticeStore } from '../../store/notices';
import { dropFromSelection, rowKey, useFavoriteStore, useSelectionStore, useStarDelta } from '../../store/selection';
import { useFaceActions } from '../faces/FaceActions';
import { useLibrarySelection } from './useLibrarySelection';
import { SimilarHeader, SimilarSkeleton } from './SimilarHeader';
import { ZeroState } from '../zero/ZeroState';
import { PersonaEmpty } from './PersonaEmpty';
import { useSmartSetOf } from '../../features/smart-sets/useSmartSetOf';
import { openSmartSetEditor } from '../../store/smartEditor';
import { downloadTargets, libraryEmpty, notDownloadedOf, type Empty } from '../zero/zeroStates';
import { copyToLibrary, downloadAll } from '../zero/CloudBanner';
import { useCloudDownloadStore } from '../../store/cloudDownload';
import { useFilterBar } from '../../store/filterBar';
import { COMPOSER_INSET } from './SampleComposer';
import { useGroupShortcut } from './useGroupShortcut';
import { useGridTotal } from '../../store/gridTotal';
import { faceKey, singleTagId, toGridQuery, activeSort, useUiStore } from '../../store/ui';
import { cancelFaceDrag, registerFaceDropHandler } from '../../store/faceDrag';
import { FamilyGrid } from './FamilyGrid';
import { DragLayer } from '../dnd/DragLayer';
import { dropFacesOn } from '../dnd/dropFaces';

type Props = { api: Api; width?: number; height?: number };

/** Nối store → GridQuery → LibraryGrid. Không lọc ở client. */
function useStableByContent<T>(v: T): T {
  const ref = useRef<{ json: string; v: T }>({ json: JSON.stringify(v), v });
  const json = JSON.stringify(v);
  if (ref.current.json !== json) ref.current = { json, v };
  return ref.current.v;
}

export function Library({ api, width, height }: Props): React.JSX.Element {
  useGroupShortcut();
  const filters = useUiStore(s => s.filters);
  const familyScope = useUiStore(s => s.familyScope);
  const similarScope = useUiStore(s => s.similarScope);
  const view = useUiStore(s => s.view);
  const tag = useUiStore(s => { const id = singleTagId(s.filters); return id === null ? null : String(id); });
  const query = useUiStore(s => s.query);
  const viOnly = useUiStore(s => s.viOnly);
  const recentViews = useUiStore(s => s.recentViews);
  const sample = useUiStore(s => s.sample);
  const select = useUiStore(s => s.select);
  const selectedKey = useUiStore(s => s.selectedId);
  const fontSize = useUiStore(s => s.sampleSize);
  const layout = useUiStore(s => s.layout);
  const active = useUiStore(s => s.active);
  const scanVersion = useScanStore(s => s.version);
  const contentRev = useUiStore(s => s.contentRev); // chép vào Library xong không có sự kiện quét → lưới làm tươi tại chỗ
  const sourcesRev = useScanStore(s => s.sourcesRev);
  const scanning = useScanStore(s => s.scanning);
  const access = useScanStore(s => s.access);
  const cloud = useScanStore(s => s.cloud);
  const [sources, setSources] = useState<SourceDto[]>([]);
  useEffect(() => { let alive = true; api.listSources().then(x => { if (alive) setSources(x); }, () => {}); return () => { alive = false; }; }, [api, scanVersion, sourcesRev]);
  const groupPref = useUiStore(s => !!s.sort.group);
  const gridRev = useUiStore(s => s.gridRev); // bỏ sao trong view Yêu thích, gỡ khỏi dự án → nạp lại để thẻ biến mất ngay
  const favs = useFavoriteStore(s => s.overrides);
  const actions = useFaceActions();
  const wrap = useRef<HTMLDivElement>(null);
  // Đổi giữa lưới face và lưới họ: vùng chọn của chế độ kia không còn nhìn thấy → bỏ (lưới họ giữ vùng chọn riêng, mất khi gỡ).
  const byFamily = layout === 'grid' && groupPref && !familyScope && !similarScope;
  const wasByFamily = useRef(byFamily);
  useEffect(() => {
    if (wasByFamily.current === byFamily) return;
    wasByFamily.current = byFamily;
    useSelectionStore.getState().clear(); useUiStore.setState({ selectedId: null });
  }, [byFamily]);
  // View mà thành viên đổi theo thao tác (tag, Font Set, Yêu thích, Đang bật): bỏ tag/gỡ khỏi list phải nạp lại; All/nguồn thì không.
  const libraryRev = useUiStore(s => s.libraryRev);
  const byMembership = useUiStore(s => s.view === 'star' || s.view === 'active' || s.view.startsWith('col:') || !!s.filters.tagIds?.length || !!s.filters.favoritesOnly);
  useEffect(() => { void refreshActivation(api); }, [api]);
  const isActive = useCallback((r: FaceRow) => active.has(r.hashHex), [active]);
  const activeScope = useUiStore(s => s.activeScope);
  const available = useUiStore(s => s.available);
  const activeScopeOf = useCallback((r: FaceRow) => activeScope.get(r.hashHex) ?? (available.has(r.hashHex) ? 'available' as const : undefined), [activeScope, available]);
  const toggleActive = useCallback((r: FaceRow) => { void actions?.setActive([r], !useUiStore.getState().active.has(r.hashHex)); }, [actions]);
  const isFavorite = useCallback((r: FaceRow) => favs.get(r.faceId) ?? r.isFavorite, [favs]);
  const toggleFavorite = useCallback((r: FaceRow) => {
    const next = !(useFavoriteStore.getState().overrides.get(r.faceId) ?? r.isFavorite);
    useFavoriteStore.getState().set([r], next); // sao đổi ngay; lưu hỏng thì trả lại
    useStarDelta.getState().add(next ? 1 : -1);
    api.setFavorite({ hashHex: r.hashHex, faceIndex: r.faceIndex }, next)
      .then(() => {
        const inStar = !next && useUiStore.getState().view === 'star';
        if (inStar) dropFromSelection([r]); // thẻ sắp biến khỏi truy vấn
        useUiStore.getState().bumpLibrary(inStar);
      })
      .catch(e => {
        useFavoriteStore.getState().set([r], !next);
        useStarDelta.getState().add(next ? -1 : 1);
        useNoticeStore.getState().push({ kind: 'error', text: t('faces.favFailed', { n: 1, msg: e instanceof Error ? e.message : String(e) }) });
      });
  }, [api]);
  // "Gần đây": chọn/mở font đẩy nó lên đầu danh sách, nhưng thứ tự trên lưới đứng yên cho tới khi rời view (hoặc mở lại thư viện).
  const sort = useUiStore(useShallow(activeSort));
  const locked = view === 'recent' || view === 'active'; // thứ tự khoá: đổi cách sắp xếp không được xoá vùng chọn
  const inRecent = view === 'recent';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const frozenRecents = useMemo(() => recentViews, [inRecent]);
  const gridQueryRaw = useMemo(() => toGridQuery({ view, query, viOnly, recentViews: frozenRecents, active, filters, familyScope, similarScope, sort, layout }), [view, query, viOnly, frozenRecents, active, filters, familyScope, similarScope, sort, layout]);
  // So theo nội dung: `active` (Map) đổi tham chiếu mỗi lần nạp lại kích hoạt nhưng không đổi thành viên → không đổi truy vấn.
  const gridQuery = useStableByContent(gridQueryRaw);
  // Vùng chọn gắn với view/truy vấn; "Gần đây"/"Đang bật" đổi thành viên khi bấm chọn nên không tính vào khoá.
  const scopeKey = useMemo(() => JSON.stringify([view, query, viOnly, filters, familyScope?.name ?? null, similarScope?.name ?? null, locked ? null : gridQuery.sort ? [gridQuery.sort, gridQuery.descending ?? false] : null]), [view, query, viOnly, filters, familyScope, similarScope, locked, gridQuery.sort, gridQuery.descending]);
  const onTotal = useCallback((n: number | null | 'loading' | undefined) => {
    if (n === undefined) useGridTotal.setState({ present: false, total: null });
    else useGridTotal.setState(n === 'loading' ? { present: true } : { present: true, total: n });
  }, []);
  const hiddenRanges = useRef<Ranges>([]);
  const onHiddenRanges = useCallback((r: Ranges) => { hiddenRanges.current = r; }, []);
  // Nhóm Family thu gọn nằm ở store (sống qua lần dựng lại sau quét); truy vấn khác → mở hết.
  const collapsedGroups = useUiStore(s => s.groupCollapsed);
  const gridScope = useMemo(() => JSON.stringify(gridQuery), [gridQuery]);
  useEffect(() => { useUiStore.getState().syncGroupScope(gridScope); }, [gridScope]);
  const selection = useLibrarySelection(api, gridQuery, scopeKey, wrap, hiddenRanges, !byFamily);
  const { deselectRange } = selection;
  const onToggleGroup = useCallback((g: FamilyGroup, collapse: boolean) => {
    useUiStore.getState().setGroupCollapsed(g.family, collapse);
    if (collapse) void deselectRange(g.start, g.count).catch(() => undefined);
  }, [deselectRange]);
  const onContextMenu = useMemo(() => actions && ((row: FaceRow, index: number, at: { x: number; y: number; keyboard: boolean; el: HTMLElement }) => {
    const st = useSelectionStore.getState();
    let target: FaceRow[];
    if (st.rows.has(rowKey(row))) target = [...st.rows.values()];
    else { st.replace([row], { key: rowKey(row), index }); useUiStore.getState().select(faceKey(row)); target = [row]; }
    actions.openMenu(target, { x: at.x, y: at.y }, { keyboard: at.keyboard, returnFocus: at.el });
  }), [actions]);
  const [selectedFaceId, setSelectedFaceId] = useState<number | null>(null);

  // Lối bàn phím cho "Thêm vào…" (G1): ⌥⌘P mở danh sách Font Set/Pairing cho các font đang chọn (cùng menu với nút ở thanh chọn).
  useEffect(() => {
    if (!actions) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyP' || !e.altKey || !(e.metaKey || e.ctrlKey) || e.shiftKey) return;
      if (document.querySelector('[role="menu"], [role="dialog"], [role="alertdialog"]')) return;
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')) return;
      const rows = [...useSelectionStore.getState().rows.values()];
      if (!rows.length) return;
      e.preventDefault();
      const anchorEl = wrap.current?.querySelector<HTMLElement>('[role="gridcell"][aria-selected="true"]') ?? wrap.current;
      const rect = anchorEl?.getBoundingClientRect() ?? { left: 0, right: 0, top: 0, bottom: 0 };
      actions.openProjectMenu(rows, { rect }, { keyboard: true, returnFocus: anchorEl });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions]);

  // G1: thả font vào một dự án ở thanh bên (xem dropFaces.ts).
  useEffect(() => {
    const off = registerFaceDropHandler((rows, target, opts) => void dropFacesOn(api, rows, target, { setActive: actions?.setActive }, opts), () => { const v = useUiStore.getState().view; return v.startsWith('col:') ? Number(v.slice(4)) : null; });
    return () => { off(); cancelFaceDrag(); };
  }, [api, actions]);

  const filtered = !!(filters.variable != null || filters.italic != null || filters.rawAxisRanges?.length || familyScope || similarScope);
  const smartSet = useSmartSetOf(api, view);
  const empty: Empty = libraryEmpty({ view, tag, query, viOnly, sources, scanning, access, cloud, filtered, familyName: familyScope?.name, smartSet: smartSet ?? undefined });
  // Font trên đám mây ở "Tất cả" / Library: đã có font khác → dải nhỏ; chưa có font nào → chính trạng thái trống nói, đang tải thì thay nút bằng tiến độ.
  const aggregate = view === 'all' || sources.some(x => x.kind === 'library' && view === `src:${x.id}`);
  // Đích của dải = đúng nguồn của view đang xem; nguồn đang tải vẫn tính dù số còn lại đã về 0.
  const inView = aggregate ? sources.filter(x => view === 'all' || view === `src:${x.id}`) : [];
  const runs = useCloudDownloadStore(s => s.runs);
  const cloudRunning = inView.some(x => runs[x.id]);
  const personaAware = (zero: React.JSX.Element) => (empty.kind === 'no-match' && query.trim() ? <PersonaEmpty query={query} fallback={zero} /> : zero);
  const onEmptyAction = (id: string) => {
    const ui = useUiStore.getState();
    if (id === 'add-folder') ui.requestAddFolder();
    else if (id === 'go-all') ui.setView('all');
    else if (id === 'edit-smart' && smartSet) openSmartSetEditor({ id: smartSet.id, name: smartSet.name });
    else if (id === 'clear-filters') { ui.setQuery(''); ui.setViOnly(false); ui.setTag(null); ui.setFilters({}); useFilterBar.getState().clear(); }
    else if (id === 'grant') void openPrivacySettings();
    else if (id === 'download') void downloadAll(api, downloadTargets(view, sources, cloud));
    else if (id === 'lib-copy') void copyToLibrary(api, downloadTargets(view, sources, cloud));
    else if (id === 'rescan') void api.rescanSources(view.startsWith('src:') ? [Number(view.slice(4))] : Object.keys(access).length ? Object.keys(access).map(Number) : undefined);
  };
  // Mở Detail (chọn thẻ) ghi một lần xem cho nguồn "Vừa xem" của Desk; lướt lưới không ghi. Lỗi ghi không ảnh hưởng thao tác.
  const onSelect = useCallback((row: FaceRow) => { setSelectedFaceId(row.faceId); select(faceKey(row)); }, [select]);
  useEffect(() => {
    if (!selectedKey) return;
    const [hashHex, idx] = selectedKey.split(':');
    if (hashHex && idx !== undefined && Number.isFinite(Number(idx))) void api.recordView({ hashHex, faceIndex: Number(idx) }).catch(() => undefined);
  }, [selectedKey, api]);
  const shared = useMemo(() => sharedFontLoader(api), [api]);
  // Tag trên chân thẻ: một bản cho mỗi vòng đời dữ liệu (đổi tag/nội dung thì hỏi lại), tag đang lọc đứng đầu.
  const filterTagIds = filters.tagIds;
  const faceTags = useMemo(() => createFaceTagSource(api, new Set(filterTagIds ?? [])), [api, filterTagIds, libraryRev, contentRev]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={wrap} className="fa-lib" data-similar={similarScope ? '' : undefined} style={{ position: 'relative', display: 'flex', flexDirection: 'column', width: width ?? '100%', height: height ?? '100%' }}>
      {similarScope && <SimilarHeader api={api} />}
      <div className="fa-lib-body" style={{ flex: 1, minHeight: 0 }}>
      {similarScope?.loading
        ? <SimilarSkeleton />
        : similarScope?.error
        ? <p role="alert" className="fa-sim-error" data-testid="similar-error">{similarScope.error}</p>
        : byFamily
        ? <FamilyGrid key={gridRev} fontSize={fontSize} api={api} loader={shared.loader} query={gridQuery} sample={sample.trim()} bottomInset={COMPOSER_INSET} width={width} height={height} emptyState={personaAware(<ZeroState glyph={empty.glyph} text={empty.text} action={cloudRunning && empty.kind === 'source-cloud' ? undefined : empty.action} secondary={cloudRunning && empty.kind === 'source-cloud' ? undefined : empty.secondary} onAction={onEmptyAction} />)} />
        : (
      <LibraryGrid key={gridRev} faceTags={faceTags} refreshKey={scanVersion + contentRev + (byMembership ? libraryRev : 0)} scanning={scanning} api={api} loader={shared.loader} velocity={shared.velocity} query={gridQuery} sampleText={sample.trim() ? sample : 'Ặa'} bottomInset={COMPOSER_INSET} emptyState={personaAware(<ZeroState glyph={empty.glyph} text={empty.text} action={empty.action} secondary={empty.secondary} onAction={onEmptyAction} />)} fontSize={fontSize} layout={layout === 'list' ? 'list' : 'grid'} isActive={isActive} activeScopeOf={activeScopeOf} onToggleActive={toggleActive} isFavorite={isFavorite} onToggleFavorite={toggleFavorite} width={width} height={height} selectedFaceId={selectedFaceId} selectedKey={selectedKey} onSelect={onSelect}
        selectedKeys={selection.keys} onPick={selection.pick} onTotal={onTotal} onHiddenRanges={onHiddenRanges} collapsed={collapsedGroups} onToggleGroup={onToggleGroup} onContextMenu={onContextMenu ?? undefined} />
        )}
      </div>
      <DragLayer />
    </div>
  );
}
