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
export const resetReadiness = (): void => useReadiness.setState({ done: {}, late: false });

const FONT_POLL_MS = 100;
/** Sau khi dữ liệu về, chờ bộ nạp rảnh hai nhịp liền (thẻ đòi font ở effect, ngay sau khi vẽ). */
export function watchFirstScreenFonts(busy: () => boolean): () => void {
  let idle = 0;
  const h = setInterval(() => {
    const { done } = useReadiness.getState();
    if (done.fonts) { clearInterval(h); return; }
    idle = PARTS.every(p => p === 'fonts' || done[p]) && !busy() ? idle + 1 : 0;
    if (idle >= 2) { clearInterval(h); markReady('fonts'); }
  }, FONT_POLL_MS);
  return () => clearInterval(h);
}
