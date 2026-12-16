// Phân trang + lọc ở backend; bỏ phản hồi cũ; an toàn với StrictMode (tạo/huỷ trong cùng effect).
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { LibraryApi } from './api';
import type { FaceRow, GridQuery } from './types';

export const PAGE_SIZE = 200;
/** Số trang giữ trong bộ nhớ (thư viện 100k): quá thì bỏ trang lâu không xem nhất. */
export const MAX_PAGES = 12;

/** `query`/`queryKey`: truy vấn mà `total` và các trang thuộc về (đã áp dụng, không phải prop mới nhất đang chờ debounce); chỉ mục nhóm chỉ ghép khi khớp. */
export type PagedSnapshot = { total: number | null; version: number; error: string | null; query: GridQuery | null; queryKey: string; pending: boolean };

const restKey = (q: GridQuery) => { const { text: _, ...rest } = q; return JSON.stringify(rest); };
/** Phần truy vấn không do thanh trượt đổi: giống nhau nghĩa là đang chỉnh khoảng (kéo slider). */
const nonRangeKey = (q: GridQuery) => { const { rawAxisRanges: _a, weightClass: _w, widthClass: _d, ...rest } = q; return JSON.stringify(rest); };

export class PagedFaces {
  private epoch = 0;
  private disposed = false;
  private query: GridQuery;
  private pages = new Map<number, FaceRow[]>();
  private inflight = new Set<number>();
  /** Trang lỗi: không tự fetch lại (tránh vòng lặp lỗi → render → fetch); chỉ thử lại qua retry() hoặc đổi query. */
  private failed = new Set<number>();
  private listeners = new Set<() => void>();
  private snap: PagedSnapshot;
  private lastRange: [number, number] = [0, 0];
  private refreshSeq = 0;
  /** Lần làm tươi trước đã nhận total=0 khi đang quét (và ta chưa tin): cần lần thứ hai xác nhận mới bỏ dữ liệu cũ. */
  private zeroPending = false;
  private swapping = false;
  private swapSeq = 0;
  private swapApplied = 0;
  private swapFloor = 0;

  /** `prepare`: thứ phải về cùng trang 0 trước khi thay lưới đang hiện (chỉ mục nhóm); không bao giờ lỗi. */
  constructor(private api: Pick<LibraryApi, 'queryFaces'>, query: GridQuery, private prepare?: (q: GridQuery) => Promise<void> | undefined) {
    this.query = query;
    this.snap = { total: null, version: 0, error: null, query, queryKey: JSON.stringify(query), pending: true };
    this.fetchPage(0);
  }

  subscribe = (cb: () => void) => { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; };
  getSnapshot = () => this.snap;

  setQuery(q: GridQuery) {
    if (this.disposed) return;
    if (JSON.stringify(q) === JSON.stringify(this.query)) return;
    if (nonRangeKey(q) === nonRangeKey(this.query) && (this.snap.total ?? 0) > 0) {
      this.applyKeepingPages(q); // đang kéo thanh trượt: giữ lưới cũ tới khi kết quả mới về, không nháy trống
      return;
    }
    // Chỉ đổi chữ tìm (ô tìm đã debounce): hỏi ngay và giữ lưới cũ tới khi có kết quả mới, không chớp trống.
    if (restKey(q) === restKey(this.query) && this.snap.total !== null) { this.applyKeepingPages(q); return; }
    this.apply(q); // bộ lọc khác → áp dụng ngay
  }

  /**
   * Đổi truy vấn nhưng giữ trang và total đang hiện; khi trang 0 của truy vấn mới về thì thay một lần. Kết quả của một nhịp kéo trước đó
   * vẫn được hiện nếu chưa có gì mới hơn: backend chậm hơn nhịp kéo thì lưới vẫn đổi dần theo tay, không đứng chờ tới lúc thả.
   */
  private applyKeepingPages(q: GridQuery) {
    this.query = q;
    const e = ++this.epoch; // trang lẻ đang bay của truy vấn cũ bị bỏ
    const mine = ++this.swapSeq;
    this.zeroPending = false;
    this.inflight.clear();
    this.failed.clear();
    this.swapping = true;
    this.setPending(true);
    const first = this.api.queryFaces({ ...q, offset: 0, limit: PAGE_SIZE });
    const extra = q.groupByFamily ? this.prepare?.(q) : undefined;
    (extra ? Promise.all([first, extra]).then(([p]) => p) : first).then(
      page => {
        if (this.disposed || mine < this.swapFloor || mine <= this.swapApplied) return;
        this.swapApplied = mine;
        this.swapping = mine !== this.swapSeq;
        this.pages = new Map([[0, page.items]]);
        this.snap = { ...this.snap, query: q, queryKey: JSON.stringify(q) };
        this.emit({ total: page.total, error: null, pending: this.swapping });
        this.ensureRange(...this.lastRange);
      },
      () => { if (!this.disposed && e === this.epoch) this.apply(q); },
    );
  }

  private apply(q: GridQuery) {
    this.swapping = false;
    this.swapFloor = this.swapSeq + 1; // mọi kết quả "giữ lưới" đang bay đều thành cũ
    this.query = q;
    this.snap = { ...this.snap, query: q, queryKey: JSON.stringify(q) };
    this.epoch++;
    this.zeroPending = false; // số 0 đầu tiên của truy vấn mới vẫn phải qua bước xác nhận
    this.pages.clear();
    this.inflight.clear();
    this.failed.clear();
    this.emit({ total: null, error: null, pending: true });
    this.fetchPage(0);
  }

  ensureRange(start: number, stop: number) {
    if (this.disposed) return;
    this.lastRange = [start, stop];
    if (this.swapping) return; // đang chờ kết quả mới: không trộn trang của truy vấn mới vào trang cũ
    const first = Math.floor(Math.max(0, start - PAGE_SIZE / 2) / PAGE_SIZE);
    let last = Math.floor((stop + PAGE_SIZE / 2) / PAGE_SIZE);
    const total = this.snap.total;
    if (total !== null) last = Math.min(last, Math.max(0, Math.floor((total - 1) / PAGE_SIZE)));
    if (total === 0) return;
    for (let n = first; n <= last; n++) {
      const held = this.pages.get(n);
      if (held) { this.pages.delete(n); this.pages.set(n, held); } // vừa xem: đưa xuống cuối hàng bị bỏ
      else if (!this.inflight.has(n) && !this.failed.has(n)) this.fetchPage(n);
    }
  }

  /**
   * Làm tươi tại chỗ (quét thêm font…): tải lại ngầm các trang đang giữ + trang 0, chỉ thay dữ liệu khi cả nhóm đã về; trong lúc chờ lưới giữ
   * nguyên trang/total (không rỗng, không mất cuộn). `scanning`: total=0 khi đang quét có thể là trạng thái ghi dở → giữ dữ liệu cũ tới lần
   * xác nhận thứ hai; khi không quét thì 0 là thật (vd đã gỡ nguồn) và hiện ngay. Đổi truy vấn (epoch) huỷ lần làm tươi đang chờ.
   */
  refresh(scanning = false) {
    if (this.disposed) return;
    if (this.swapping) { this.apply(this.query); return; }
    const mySeq = ++this.refreshSeq;
    this.inflight.clear(); // fetch bắt đầu trước lần làm tươi sẽ bị bỏ (fetchPage kiểm refreshSeq); trang thiếu được tải lại qua ensureRange
    const e = this.epoch;
    // Chỉ tải lại các trang đang nhìn (viewport ± 1 trang) + trang 0 (nơi lấy total); trang khác bị bỏ (stale) và tải lại khi cuộn tới.
    const [a, b] = this.lastRange;
    const lo = Math.max(0, Math.floor(a / PAGE_SIZE) - 1), hi = Math.floor(b / PAGE_SIZE) + 1;
    const want = [...new Set<number>([0, ...[...this.pages.keys()].filter(n => n >= lo && n <= hi)])];
    void Promise.allSettled(want.map(n => this.api.queryFaces({ ...this.query, offset: n * PAGE_SIZE, limit: PAGE_SIZE }).then(page => ({ n, page })))).then(rs => {
      if (this.disposed || e !== this.epoch || mySeq !== this.refreshSeq) return;
      const ok = rs.flatMap(r => (r.status === 'fulfilled' ? [r.value] : []));
      const first = ok.find(x => x.n === 0);
      if (!first) { this.ensureRange(...this.lastRange); return; } // trang 0 lỗi: giữ nguyên, lần bump sau thử lại
      const total = first.page.total;
      if (total === 0 && scanning && (this.snap.total ?? 0) > 0 && !this.zeroPending) { this.zeroPending = true; this.ensureRange(...this.lastRange); return; }
      this.zeroPending = false;
      const next = new Map<number, FaceRow[]>();
      for (const { n, page } of ok) if (n === 0 || page.items.length > 0) next.set(n, page.items);
      this.pages = next; // trang lỗi lần này bị bỏ → ensureRange tải lại khi cần
      this.failed.clear();
      this.emit({ total, error: null, pending: false });
      this.ensureRange(...this.lastRange);
    });
  }

  /** Lần làm tươi trước nhận total=0 khi đang quét và chưa được xác nhận. */
  hasZeroPending(): boolean { return this.zeroPending; }

  /** Thử lại các trang còn thiếu quanh vùng đang xem (sau lỗi). */
  retry() {
    if (this.disposed) return;
    this.failed.clear();
    this.emit({ error: null });
    if (this.snap.total === null && !this.inflight.has(0) && !this.pages.has(0)) this.fetchPage(0);
    this.ensureRange(...this.lastRange);
  }

  rowAt(i: number): FaceRow | undefined {
    return this.pages.get(Math.floor(i / PAGE_SIZE))?.[i % PAGE_SIZE];
  }

  dispose() {
    this.disposed = true;
    this.listeners.clear();
  }

  private fetchPage(n: number) {
    const e = this.epoch; const r = this.refreshSeq;
    this.inflight.add(n);
    this.api.queryFaces({ ...this.query, offset: n * PAGE_SIZE, limit: PAGE_SIZE }).then(
      page => {
        if (this.disposed || e !== this.epoch || r !== this.refreshSeq) return; // bắt đầu trước lần làm tươi: dữ liệu cũ, bỏ
        this.inflight.delete(n);
        this.pages.set(n, page.items);
        for (const old of this.pages.keys()) { if (this.pages.size <= MAX_PAGES) break; this.pages.delete(old); }
        this.emit({ total: page.total, error: null, pending: false });
      },
      err => {
        if (this.disposed || e !== this.epoch || r !== this.refreshSeq) return;
        this.inflight.delete(n);
        this.failed.add(n);
        this.emit({ error: err?.message ?? String(err), pending: false });
      },
    );
  }

  /** Đổi cờ đang chờ mà không tăng version: dữ liệu ô không đổi. */
  private setPending(pending: boolean) {
    if (this.snap.pending === pending) return;
    this.snap = { ...this.snap, pending };
    this.listeners.forEach(cb => cb());
  }

  private emit(patch: Partial<PagedSnapshot>) {
    this.snap = { ...this.snap, ...patch, version: this.snap.version + 1 };
    this.listeners.forEach(cb => cb());
  }
}

const EMPTY: PagedSnapshot = { total: null, version: 0, error: null, query: null, queryKey: '', pending: false };
const noopSubscribe = () => () => {};

export function usePagedFaces(api: LibraryApi, query: GridQuery, prepare?: (q: GridQuery) => Promise<void> | undefined): { paged: PagedFaces | null; snap: PagedSnapshot } {
  const [paged, setPaged] = useState<PagedFaces | null>(null);
  const queryRef = useRef(query);
  queryRef.current = query;
  const prepareRef = useRef(prepare); prepareRef.current = prepare;
  useEffect(() => {
    const p = new PagedFaces(api, queryRef.current, q => prepareRef.current?.(q));
    setPaged(p);
    return () => p.dispose();
  }, [api]);
  const key = JSON.stringify(query);
  useEffect(() => { paged?.setQuery(queryRef.current); }, [paged, key]);
  const snap = useSyncExternalStore(paged ? paged.subscribe : noopSubscribe, paged ? paged.getSnapshot : () => EMPTY);
  return { paged, snap };
}
