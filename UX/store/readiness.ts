// Mốc "app đã dùng được" mà splash chờ: dữ liệu của màn đầu, không chờ mạng, quét lại hay phân tích nền.
import { create } from 'zustand';

/** settings = backend sẵn sàng + đã đọc cài đặt/ngôn ngữ; view = trang đầu của màn đang mở; fonts = font của thẻ trên màn đầu. */
export const PARTS = ['settings', 'ui', 'view', 'sidebar', 'active', 'fonts'] as const;
export type Part = (typeof PARTS)[number];

type State = { done: Partial<Record<Part, true>>; /** Đã cho vào app khi chưa xong: khay tác vụ hiện một dòng tới khi xong. */ late: boolean };
export const useReadiness = create<State>()(() => ({ done: {}, late: false }));
export const isReady = (s: State): boolean => PARTS.every(p => s.done[p]);

const put = (parts: readonly Part[]) => useReadiness.setState(s => {
  if (parts.every(p => s.done[p])) return s;
  const done = { ...s.done };
  for (const p of parts) done[p] = true;
  if (PARTS.every(p => done[p])) performance.mark?.('fa-ready'); // QA đo thời gian mở app → dùng được
  return { done, late: s.late && !PARTS.every(p => done[p]) };
});
export const markReady = (part: Part): void => put([part]);
/** Màn hình không dựng thư viện (onboarding, lỗi khởi động): không có gì để chờ. */
export const markAllReady = (): void => put(PARTS);
export const markLate = (): void => useReadiness.setState(s => (isReady(s) ? s : { late: true }));
export const resetReadiness = (): void => { firstPageExpected = false; useReadiness.setState({ done: {}, late: false }); };

/** Cùng mốc splash bỏ chờ (GIVE_UP_MS): trang đầu lỗi hay không bao giờ tới thì việc nền vẫn chạy. */
const DEFER_MAX_MS = 20000;
let firstPageExpected = false;
/** App gọi trước khi dựng thư viện: lưới sẽ xin trang đầu, việc nền nhường cho nó (backend giữ một khoá Store). */
export const expectFirstPage = (): void => { firstPageExpected = true; };
/** Xong ngay nếu không chờ lưới nào; không thì khi trang đầu về (hoặc quá hạn). */
export function whenViewReady(): Promise<void> {
  if (!firstPageExpected || useReadiness.getState().done.view) return Promise.resolve();
  return new Promise(resolve => {
    const end = () => { clearTimeout(timer); off(); resolve(); };
    const timer = setTimeout(end, DEFER_MAX_MS);
    const off = useReadiness.subscribe(s => { if (s.done.view) end(); });
  });
}

const FONT_POLL_MS = 100;
/** Font thẻ màn đầu chỉ giữ splash tới mốc này sau khi trang đầu về; còn lại nạp sau (thẻ cao cố định, đổi từ font dự phòng không nhảy bố cục). */
const FONT_CAP_MS = 600;
/** Sau khi dữ liệu về, chờ bộ nạp rảnh hai nhịp liền (thẻ đòi font ở effect, ngay sau khi vẽ). */
export function watchFirstScreenFonts(busy: () => boolean): () => void {
  let idle = 0; let sinceView = 0;
  const h = setInterval(() => {
    const { done } = useReadiness.getState();
    if (done.fonts) { clearInterval(h); return; }
    idle = PARTS.every(p => p === 'fonts' || done[p]) && !busy() ? idle + 1 : 0;
    if (done.view) sinceView += FONT_POLL_MS;
    if (idle >= 2 || sinceView >= FONT_CAP_MS) { clearInterval(h); markReady('fonts'); }
  }, FONT_POLL_MS);
  return () => clearInterval(h);
}
