import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { markReady } from '../../store/readiness';
import { useCardFields } from '../../store/cardFields';
import { List, useListRef, type RowComponentProps } from 'react-window';
import type { LibraryApi } from './api';
import { DEFAULT_PREVIEW_MODE, FaceCell, type PickMods, type PreviewMode } from './FaceCell';
import { FontFaceLoader, ScrollVelocity, browserLoaderDeps } from './fontFaceLoader';
import { usePagedFaces, type PagedFaces } from './pagedFaces';
import { useLate } from './useLate';
import './gridPending.css';
import { GroupHeader } from './GroupHeader';
import { useFamilyGroups } from './familyGroups';
import { HEADER_H, buildLayout, faceSpansOf, groupsCover, rowOfFace, type FamilyGroup, type LayoutRow } from './groupLayout';
import { PreviewBlobs } from './previewBlobs';
import type { FaceTagSource } from './faceTags';
import { DEFAULT_SAMPLE, bucketFor, cardHeight, cellMinWidth, cssSize, previewBox, listRowMetrics, wBucketFor, LIST_SPEC_CHROME, type FaceRow, type GridQuery, type PxBucket, type WBucket } from './types';
import { t } from '../../i18n';

export { HOVER_DELAY_MS, DEFAULT_PREVIEW_MODE, type CellState, type PickMods, type PreviewMode } from './FaceCell';

export type LibraryGridProps = {
  api: LibraryApi; query: GridQuery; sampleText?: string; px?: PxBucket; previewMode?: PreviewMode;
  selectedFaceId?: number | null; selectedKey?: string | null; onSelect?(row: FaceRow): void; loader?: FontFaceLoader; blobs?: PreviewBlobs;
  width?: number; height?: number;
  /** Cỡ chữ mẫu 18–72: quyết định bucket ảnh, bề rộng ô và hộp ảnh (Plan 6b T6). */
  fontSize?: number; layout?: 'grid' | 'list';
  /** Tổng kết quả của lưới: số; null = lỗi; 'loading' = đang chờ; undefined = lưới đã gỡ. */
  onTotal?(total: number | null | 'loading' | undefined): void;
  /** Hàng đệm ở đáy (px) cho ô nổi che thẻ cuối. */
  bottomInset?: number;
  isActive?(row: FaceRow): boolean; isFavorite?(row: FaceRow): boolean; onToggleFavorite?(row: FaceRow): void;
  activeScopeOf?(row: FaceRow): 'session' | 'persistent' | 'available' | undefined; onToggleActive?(row: FaceRow): void;
  /** Tập khoá `${hashHex}:${faceIndex}` đang được chọn (đa chọn). Có → thay cho selectedFaceId/selectedKey khi tô thẻ. */
  /** Bộ nạp dùng chung toàn app kèm ScrollVelocity của nó (lưới đưa tốc độ cuộn vào). Thiếu → lưới tự tạo bộ nạp riêng. */
  velocity?: ScrollVelocity;
  selectedKeys?: ReadonlySet<string>;
  /** Bấm thẻ kèm ⌘/Ctrl/Shift; index là vị trí trong truy vấn. Thiếu → onSelect. */
  onPick?(row: FaceRow, index: number, mods: PickMods): void;
  onContextMenu?(row: FaceRow, index: number, at: { x: number; y: number; keyboard: boolean; el: HTMLElement }): void;
  /** Nhóm theo Family: khoảng chỉ số face của các nhóm đang thu gọn (ẩn khỏi lưới) — để vùng chọn dải / chọn tất cả bỏ qua. */
  onHiddenRanges?(ranges: ReadonlyArray<readonly [number, number]>): void;
  /** Nhóm đang thu gọn (theo tên family) + cách đổi: điều khiển từ ngoài để trạng thái sống qua lần dựng lại; thiếu → lưới tự giữ. */
  collapsed?: ReadonlySet<string>; onToggleGroup?(group: FamilyGroup, collapse: boolean): void;
  /** Thay cho dòng "Không có font nào khớp" khi kết quả rỗng. */
  emptyState?: React.ReactNode;
  /** Tăng khi dữ liệu có thể đã đổi (quét thêm font): lưới làm tươi tại chỗ, không dựng lại. */
  refreshKey?: number;
  /** Đang quét: total=0 thoáng qua không được thay dữ liệu cũ ngay. */
  scanning?: boolean;
  /** Tag gán cho từng face, hiện ở chân thẻ dạng lưới. */
  faceTags?: FaceTagSource;
};

const NOOP = () => {};
type Applied = { rendererVersion: string; generation: number; text: string; px: PxBucket };

type RowProps = {
  cols: number; total: number; paged: PagedFaces | null; version: number; applied: Applied | null;
  api: LibraryApi; px: PxBucket; w: WBucket; text: string; mode: PreviewMode; selectedFaceId: number | null; selectedKey: string | null;
  blobs: PreviewBlobs; loader: FontFaceLoader | null; onSelect(row: FaceRow): void; onStale(): void;
  fontSize?: number; layout: 'grid' | 'list'; boxHeight: number; rows: number; faceTags?: FaceTagSource;
  isActive?(row: FaceRow): boolean; isFavorite?(row: FaceRow): boolean; onToggleFavorite?(row: FaceRow): void;
  activeScopeOf?(row: FaceRow): 'session' | 'persistent' | 'available' | undefined; onToggleActive?(row: FaceRow): void;
  selectedKeys?: ReadonlySet<string>; onPick?: LibraryGridProps['onPick']; onContextMenu?: LibraryGridProps['onContextMenu'];
  /** Nhóm theo Family (R3): có → hàng là tiêu đề nhóm hoặc hàng thẻ của một nhóm. */
  gl: readonly LayoutRow[] | null; groups: readonly FamilyGroup[] | null; collapsed: ReadonlySet<string>; onToggleGroup(group: FamilyGroup, collapse: boolean): void;
  headFamily: string | null; onHeadFocus(family: string): void; onHeadNav(groupIndex: number, delta: number): void;
};

function Row({ index, style, rows, cols, total, paged, applied, api, px, w, text, mode, selectedFaceId, selectedKey, selectedKeys, blobs, loader, onSelect, onPick, onContextMenu, onStale, fontSize, layout, boxHeight, faceTags, isActive, isFavorite, onToggleFavorite, activeScopeOf, onToggleActive, gl, groups, collapsed, onToggleGroup, headFamily, onHeadFocus, onHeadNav }: RowComponentProps<RowProps>) {
  if (index >= rows) return <div role="presentation" style={style} />; // hàng đệm đáy
  const lr: LayoutRow | null = gl ? gl[index] ?? null : null;
  if (lr && lr.kind === 'head') return <GroupHeader group={groups![lr.g]} collapsed={collapsed.has(groups![lr.g].family)} onToggle={onToggleGroup} tabStop={headFamily === groups![lr.g].family} onFocusHead={onHeadFocus} onNavigate={d => onHeadNav(lr.g, d)} style={style} />;
  const cardsRow = lr && lr.kind === 'cards' ? lr : null;
  const base = cardsRow ? cardsRow.first : index * cols; const end = cardsRow ? cardsRow.first + cardsRow.n : total;
  const cells = [];
  for (let c = 0; c < cols; c++) {
    const i = base + c;
    if (i >= end) break; // hàng cuối thiếu thẻ: cột đã cố định ở hàng, không cần ô lót
    const row = paged?.rowAt(i);
    // URL dùng chữ/cỡ "đã áp dụng" (cùng thế hệ backend) → ảnh cũ giữ nguyên trong lúc xin thế hệ mới.
    const url = row && applied
      ? api.previewUrl(row, { text: applied.text, px: applied.px, generation: applied.generation, rendererVersion: applied.rendererVersion, w })
      : null;
    cells.push(
      <FaceCell key={row ? `${i}:${row.faceId}` : `p${i}`} row={row} url={url} px={px} w={w} text={text} mode={mode}
        selected={!!row && (selectedKeys ? selectedKeys.has(`${row.hashHex}:${row.faceIndex}`) || `${row.hashHex}:${row.faceIndex}` === selectedKey : selectedKey ? `${row.hashHex}:${row.faceIndex}` === selectedKey : row.faceId === selectedFaceId)} blobs={blobs} loader={loader} onSelect={onSelect} onStale={onStale}
        index={i} onPick={onPick} onContextMenu={onContextMenu}
        fontSize={fontSize} layout={layout} boxHeight={boxHeight} faceTags={faceTags} active={!!row && !!isActive?.(row)} favorite={row ? (isFavorite ? isFavorite(row) : row.isFavorite) : false} onToggleFavorite={onToggleFavorite} activeScope={row ? activeScopeOf?.(row) : undefined} onToggleActive={onToggleActive} />,
    );
  }
  // Cột cố định theo số cột (như lưới họ). Không dùng flex: thẻ lưới (.fa-fam) và thẻ khác (.fa-cell) khác padding nên flex chia chỗ không đều.
  return <div role="row" style={{ ...style, display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, alignContent: 'start' }}>{cells}</div>;
}

/**
 * Kích thước khung chứa. Đo ĐỒNG BỘ sau mỗi lần render (trước khi vẽ) bằng clientWidth/clientHeight, nên không phụ thuộc thời điểm
 * ResizeObserver chạy (WebView ở nền/bị che có thể hoãn RO rất lâu, để lại số cột cũ khi panel/thanh chọn đổi bề rộng).
 * ResizeObserver vẫn giữ để bắt các thay đổi không kéo theo render (kéo cửa sổ).
 */
function useSize(ref: React.RefObject<HTMLDivElement | null>, fixed: { width?: number; height?: number }) {
  const [size, setSize] = useState({ width: fixed.width ?? 1280, height: fixed.height ?? 800 });
  const apply = useCallback((w: number, h: number) => {
    const width = fixed.width ?? w; const height = fixed.height ?? h;
    setSize(s => (s.width === width && s.height === height ? s : { width, height }));
  }, [fixed.width, fixed.height]);
  const both = fixed.width !== undefined && fixed.height !== undefined;
  useLayoutEffect(() => {
    const el = ref.current;
    if (both || !el) return;
    if (el.clientWidth > 0 && el.clientHeight > 0) apply(el.clientWidth, el.clientHeight); // 0 = chưa có layout (ẩn/jsdom): giữ số cũ
  });
  useEffect(() => {
    if (both) return;
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => apply(e.contentRect.width, e.contentRect.height));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, both, apply]);
  return size;
}

export function LibraryGrid({
  api, query, sampleText = DEFAULT_SAMPLE, px: pxProp = 48, previewMode = DEFAULT_PREVIEW_MODE,
  selectedFaceId = null, selectedKey = null, onSelect = NOOP, loader: loaderProp, velocity: velocityProp, blobs: blobsProp, width, height,
  fontSize, layout = 'grid', bottomInset = 0, emptyState, refreshKey = 0, scanning = false, faceTags, isActive, isFavorite, onToggleFavorite, activeScopeOf, onToggleActive, selectedKeys, onPick, onContextMenu, onTotal, onHiddenRanges, collapsed: collapsedProp, onToggleGroup: onToggleGroupProp,
}: LibraryGridProps): React.JSX.Element {
  const px: PxBucket = fontSize ? bucketFor(fontSize) : pxProp;
  const box = useRef<HTMLDivElement>(null);
  const size = useSize(box, { width, height });
  // Bậc bề rộng ảnh: chỉ Danh sách (chữ mẫu phủ tới mép phải). Lần đầu tính ngay; đổi cỡ cửa sổ thì debounce và chỉ đổi khi sang bậc MỚI.
  // Bề rộng THẬT của khung chữ mẫu (.fa-spec của một dòng đã dựng) nên đổi cột thông tin/đệm không làm lệch; chưa có dòng thì dùng ước lượng.
  const [specW, setSpecW] = useState(0);
  const wTarget: WBucket = fontSize && layout === 'list' ? wBucketFor(fontSize, specW > 0 ? specW : size.width - LIST_SPEC_CHROME) : 10;
  const [w, setW] = useState<WBucket>(wTarget);
  useEffect(() => {
    if (wTarget === w) return;
    const t = setTimeout(() => setW(wTarget), 200);
    return () => clearTimeout(t);
  }, [wTarget, w]);
  const prefetchGroups = useRef<((q: GridQuery) => Promise<void>) | null>(null);
  const { paged, snap } = usePagedFaces(api, query, q => prefetchGroups.current?.(q));
  useLayoutEffect(() => {
    if (layout !== 'list') { setSpecW(0); return; }
    const spec = box.current?.querySelector<HTMLElement>('.fa-cell[data-layout="list"] .fa-spec');
    setSpecW(spec ? Math.round(spec.clientWidth) : 0);
  }, [layout, size.width, snap.total, snap.version]);
  const late = useLate(snap.pending && snap.total !== null);
  // Tổng cho nơi khác (thanh trên): giữ số cũ khi đang chờ truy vấn mới, lỗi thì null.
  const report = useRef(onTotal); report.current = onTotal;
  useEffect(() => () => report.current?.(undefined), []);
  useEffect(() => {
    if (snap.error) report.current?.(null);
    else report.current?.(snap.total ?? 'loading');
  }, [snap.total, snap.error]);
  const firstPageIn = snap.total !== null || !!snap.error;
  useEffect(() => { if (firstPageIn) markReady('view'); }, [firstPageIn]);
  const seenRefresh = useRef(refreshKey);
  const scanningRef = useRef(scanning); scanningRef.current = scanning;
  useEffect(() => {
    if (!paged || seenRefresh.current === refreshKey) return;
    seenRefresh.current = refreshKey;
    paged.refresh(scanningRef.current);
  }, [paged, refreshKey]);
  // Quét kết thúc bằng 'failed' không bump: khi hết quét, làm tươi một lần với scanning=false để số 0 (nếu có) được xác nhận.
  const wasScanning = useRef(scanning);
  useEffect(() => {
    const was = wasScanning.current; wasScanning.current = scanning;
    if (was && !scanning && paged?.hasZeroPending()) paged.refresh(false); // chỉ khi còn số 0 chờ xác nhận (tránh nạp thừa)
  }, [paged, scanning]);
  // velocity/blobs không giữ tài nguyên cần huỷ → khởi tạo lười an toàn với StrictMode.
  const [ownVelocity] = useState(() => new ScrollVelocity());
  const velocity = velocityProp ?? ownVelocity;
  const [ownBlobs] = useState(() => (blobsProp ? null : new PreviewBlobs()));
  const blobs = blobsProp ?? ownBlobs!;
  // Loader tự tạo giữ FontFace trong document.fonts → tạo và huỷ trong cùng một effect.
  const [ownLoader, setOwnLoader] = useState<FontFaceLoader | null>(null);
  useEffect(() => {
    if (loaderProp) return;
    const l = new FontFaceLoader(browserLoaderDeps(api, velocity));
    setOwnLoader(l);
    return () => { l.dispose(); setOwnLoader(null); };
  }, [api, velocity, loaderProp]);
  const loader = loaderProp ?? ownLoader;

  // Thế hệ preview do backend sở hữu: lấy giá trị đầu qua previewInfo, xin mới khi chữ/cỡ đổi.
  const [applied, setApplied] = useState<Applied | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const want = useRef({ text: sampleText, px });
  want.current = { text: sampleText, px };
  const [infoTry, setInfoTry] = useState(0);
  useEffect(() => {
    let alive = true;
    api.previewInfo().then(
      info => {
        if (!alive) return;
        setPreviewError(null);
        setApplied({ rendererVersion: info.rendererVersion, generation: info.generation, ...want.current });
      },
      err => { if (alive) setPreviewError(err?.message ?? String(err)); },
    );
    return () => { alive = false; };
  }, [api, infoTry]);
  // Ô gặp 410: lấy lại thế hệ hiện tại của backend (gộp nhiều ô thành một lần gọi).
  const refreshing = useRef(false);
  const onStale = useCallback(() => {
    if (refreshing.current) return;
    refreshing.current = true;
    api.previewInfo().then(
      info => setApplied(a => (a && info.generation > a.generation ? { ...a, generation: info.generation, rendererVersion: info.rendererVersion } : a)),
      err => setPreviewError(err?.message ?? String(err)),
    ).finally(() => { refreshing.current = false; });
  }, [api]);
  const pending = useRef<string | null>(null);
  useEffect(() => {
    if (!applied || (applied.text === sampleText && applied.px === px)) return;
    const key = `${px}\0${sampleText}`;
    if (pending.current === key) return;
    pending.current = key;
    let alive = true;
    api.bumpGeneration().then(
      g => {
        if (pending.current === key) pending.current = null;
        if (alive) setApplied(a => (a ? { ...a, generation: g, text: sampleText, px } : a));
      },
      err => {
        if (pending.current === key) pending.current = null;
        if (alive) setPreviewError(err?.message ?? String(err));
      },
    );
    return () => { alive = false; if (pending.current === key) pending.current = null; };
  }, [api, applied, sampleText, px]);

  const density = useCardFields(s => s.density);
  let cols: number; let rowH: number; let boxHeight: number;
  if (fontSize) {
    const dispH = previewBox(px, fontSize, w).height;
    cols = layout === 'list' ? 1 : Math.max(1, Math.floor((size.width - 28) / (cellMinWidth(fontSize) + 8)));
    boxHeight = layout === 'list' ? listRowMetrics(px, fontSize, w).rowHeight : cardHeight(px, fontSize, density);
    rowH = boxHeight + 8;
  } else {
    const { width: cw, height: ch } = cssSize(px);
    cols = Math.max(1, Math.floor(size.width / (cw + 24)));
    rowH = ch + 64;
    boxHeight = layout === 'grid' ? ch + 80 : ch + 48;
    rowH = boxHeight + 8;
  }
  // Trang đầu chưa về (total chưa biết, không lỗi): dựng sẵn khung xương cùng kích thước thẻ thay vì vùng trắng (máy nặng: có thể chờ vài giây).
  const skeletonCount = snap.total === null && !snap.error ? cols * (Math.ceil(size.height / Math.max(1, rowH)) + 1) : 0;
  const total = snap.total ?? skeletonCount;
  // Nhóm theo Family (R3): chỉ dùng khi chỉ mục nhóm phủ đúng toàn bộ kết quả; chưa có/lệch/lỗi → lưới phẳng.
  // Theo truy vấn mà các trang đang thuộc về (snap.query), không theo prop mới nhất: chỉ mục nhóm và các trang luôn cùng một truy vấn.
  const pagedQuery = snap.query;
  const wantGroups = !!pagedQuery?.groupByFamily;
  const fam = useFamilyGroups(api, pagedQuery ?? query, wantGroups, refreshKey);
  prefetchGroups.current = fam.prefetch;
  const groups = useMemo(
    () => (wantGroups && fam.queryKey === snap.queryKey && groupsCover(fam.groups, snap.total) ? fam.groups : null),
    [wantGroups, fam.groups, fam.queryKey, snap.queryKey, snap.total],
  );
  // Thu gọn: điều khiển từ ngoài (store, sống qua lần dựng lại) khi có `collapsedProp`; không thì giữ trong lưới và mở hết khi truy vấn đổi.
  const [innerCollapsed, setInnerCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const collapsed = collapsedProp ?? innerCollapsed;
  const queryKey = JSON.stringify(query);
  useEffect(() => { if (!collapsedProp) setInnerCollapsed(new Set()); }, [queryKey, collapsedProp]);
  const toggleGroup = useCallback((g: FamilyGroup, collapse: boolean) => {
    if (onToggleGroupProp) { onToggleGroupProp(g, collapse); return; }
    setInnerCollapsed(prev => { const n = new Set(prev); if (collapse) n.add(g.family); else n.delete(g.family); return n; });
  }, [onToggleGroupProp]);
  useEffect(() => {
    onHiddenRanges?.(groups ? groups.filter(g => collapsed.has(g.family)).map(g => [g.start, g.start + g.count - 1] as const) : []);
  }, [groups, collapsed, onHiddenRanges]);
  const glayout = useMemo(() => (groups ? buildLayout(groups, cols, collapsed) : null), [groups, cols, collapsed]);
  const headRows = useMemo(() => { const out: number[] = []; glayout?.forEach((r, i) => { if (r.kind === 'head') out[r.g] = i; }); return out; }, [glayout]);
  const rowCount = glayout ? glayout.length : Math.ceil(total / cols);
  // Neo cuộn theo FACE đầu tiên đang thấy: bật/tắt nhóm, thu gọn, đổi số cột, đổi cao hàng… đều giữ đúng font đó trong tầm nhìn.
  const listRef = useListRef(null);
  // Kết quả của chữ tìm mới thay tại chỗ (lưới không bị dựng lại) → cuộn về đầu.
  const shownText = useRef(snap.query?.text ?? '');
  useEffect(() => {
    const next = snap.query?.text ?? '';
    if (shownText.current === next || snap.pending) return;
    shownText.current = next;
    const el = listRef.current?.element;
    if (el) el.scrollTop = 0;
  }, [snap.query, snap.pending, listRef]);
  const topFace = useRef(0);
  const anchorQuery = useRef(snap.queryKey);
  useLayoutEffect(() => {
    if (anchorQuery.current !== snap.queryKey) { anchorQuery.current = snap.queryKey; topFace.current = 0; return; } // truy vấn khác: bắt đầu từ đầu
    if (topFace.current <= 0) return;
    const index = glayout && groups ? rowOfFace(glayout, groups, topFace.current) : Math.floor(topFace.current / cols);
    listRef.current?.scrollToRow({ index: Math.min(index, Math.max(0, rowCount - 1)), align: 'start' });
  }, [glayout, groups, cols, rowH, rowCount, snap.queryKey, listRef]);
  // Tiêu đề nhóm: một tab-stop cho cả dải (roving tabindex); ↑/↓ chuyển giữa các tiêu đề (cuộn tới nếu chưa dựng).
  const [activeHead, setActiveHead] = useState<string | null>(null);
  const headFamily = groups && groups.some(g => g.family === activeHead) ? activeHead : groups?.[0]?.family ?? null;
  const navHead = useCallback((gi: number, delta: number) => {
    if (!groups) return;
    const t = gi + delta; if (t < 0 || t >= groups.length) return;
    setActiveHead(groups[t].family);
    listRef.current?.scrollToRow({ index: headRows[t], align: 'smart' });
    let tries = 0;
    const focus = () => { const el = box.current?.querySelector<HTMLElement>(`[data-testid="group-head"][data-family="${CSS.escape(groups[t].family)}"]`); if (el) { el.focus(); el.scrollIntoView?.({ block: 'nearest' }); } else if (tries++ < 6) requestAnimationFrame(focus); };
    requestAnimationFrame(focus);
  }, [groups, headRows, listRef]);

  /** Mũi tên chuyển vùng chọn giữa các thẻ (⇧ mở rộng từ mốc); thẻ ngoài khung được cuộn tới rồi mới focus. */
  const onArrow = (e: React.KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (!onPick || !paged || !/^Arrow/.test(e.key) || e.altKey || e.metaKey || e.ctrlKey || el.getAttribute('role') !== 'gridcell' || !el.dataset.index) return;
    const from = Number(el.dataset.index);
    const side = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (side && layout === 'list') return;
    e.preventDefault();
    const down = e.key === 'ArrowDown' ? 1 : -1;
    let to = from + (side || down * cols);
    if (glayout && groups) {
      // Nhóm theo Family: hàng thẻ kế tiếp (bỏ tiêu đề và nhóm thu gọn), giữ cột.
      const cardRows = glayout.flatMap(r => (r.kind === 'cards' ? [r] : []));
      const at = cardRows.findIndex(r => from >= r.first && from < r.first + r.n);
      if (at < 0) return;
      const col = from - cardRows[at].first;
      if (side) {
        const inRow = col + side >= 0 && col + side < cardRows[at].n;
        const next = cardRows[at + side];
        to = inRow ? from + side : next ? (side > 0 ? next.first : next.first + next.n - 1) : -1;
      } else {
        const next = cardRows[at + down];
        to = next ? next.first + Math.min(col, next.n - 1) : -1;
      }
    }
    if (to < 0 || to >= total) return;
    listRef.current?.scrollToRow({ index: glayout && groups ? rowOfFace(glayout, groups, to) : Math.floor(to / cols), align: 'smart' });
    let tries = 0;
    const go = () => {
      const row = paged.rowAt(to);
      const cell = box.current?.querySelector<HTMLElement>(`[role="gridcell"][data-index="${to}"]`);
      if (row && cell) { onPick(row, to, { meta: false, shift: e.shiftKey }); cell.focus({ preventScroll: true }); cell.scrollIntoView?.({ block: 'nearest' }); }
      else if (tries++ < 30) requestAnimationFrame(go);
    };
    go();
  };

  return (
    <div ref={box} onKeyDown={onArrow} role="grid" data-layout={layout} data-grouped={glayout ? 'true' : undefined} data-pending={late || undefined} aria-busy={late || undefined} aria-rowcount={rowCount} aria-colcount={cols} style={{ width: width ?? '100%', height: height ?? '100%' }}>
      <span className="fa-grid-status" role="status" aria-live="polite" data-testid="grid-status">{late ? t('grid.loading') : ''}</span>
      {previewError && (
        <div role="alert">
          {t('grid.previewFail', { msg: previewError })}{' '}
          <button type="button" onClick={() => { setPreviewError(null); setInfoTry(n => n + 1); }}>{t('grid.retry')}</button>
        </div>
      )}
      {snap.error && snap.total !== null && (
        // Lỗi ở một trang khi đã có dữ liệu: giữ lưới, cho thử lại.
        <div role="alert">{t('grid.loadFail', { msg: snap.error })} <button type="button" onClick={() => paged?.retry()}>{t('grid.retry')}</button></div>
      )}
      {snap.error && snap.total === null ? (
        <div role="alert">{t('grid.loadFail', { msg: snap.error })} <button type="button" onClick={() => paged?.retry()}>{t('grid.retry')}</button></div>
      ) : snap.total === 0 ? (
        emptyState ?? <p>{t('grid.noMatch')}</p>
      ) : (
        <List
          data-testid="library-grid-scroller"
          listRef={listRef}
          rowComponent={Row}
          rowCount={rowCount + (bottomInset ? 1 : 0)}
          rowHeight={(i: number) => (i >= rowCount ? bottomInset : glayout && glayout[i].kind === 'head' ? HEADER_H : rowH)}
          overscanCount={2}
          defaultHeight={size.height}
          style={{ height: '100%', width: '100%' }}
          rowProps={{ headFamily, onHeadFocus: setActiveHead, onHeadNav: navHead, cols, total, paged, version: snap.version, applied, api, px, w, text: sampleText, mode: previewMode, selectedFaceId, selectedKey, selectedKeys, blobs, loader, onSelect, onPick, onContextMenu, onStale, fontSize, layout, boxHeight, rows: rowCount, faceTags, isActive, isFavorite, onToggleFavorite, activeScopeOf, onToggleActive, gl: glayout, groups, collapsed, onToggleGroup: toggleGroup }}
          onRowsRendered={({ startIndex, stopIndex }) => {
            if (glayout && groups) { const r0 = glayout[startIndex]; if (r0) topFace.current = r0.kind === 'head' ? groups[r0.g].start : r0.first; } else topFace.current = startIndex * cols;
            if (glayout && groups) faceSpansOf(glayout, groups, startIndex, stopIndex).forEach(([a, b]) => paged?.ensureRange(a, b));
            else paged?.ensureRange(startIndex * cols, (stopIndex + 1) * cols - 1);
          }}
          onScroll={e => { velocity.sample((e.currentTarget as HTMLElement).scrollTop, performance.now()); loader?.onScroll(); }}
        />
      )}
    </div>
  );
}
