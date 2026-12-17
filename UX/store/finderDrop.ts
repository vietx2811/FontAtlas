// File/thư mục kéo từ Finder đang lơ lửng trên cửa sổ (G8): đích thả sáng lên như khi kéo font từ lưới.
// Tách khỏi faceDrag vì nguồn sự kiện khác (onDragDropEvent của webview, không phải pointer events của trang).
import { create } from 'zustand';
import { edgeScroll, targetAt, type DropTarget } from './faceDrag';

type State = { armed: boolean; over: DropTarget | null };
export const useFinderDropStore = create<State>()(() => ({ armed: false, over: null }));

const overAt = (x: number, y: number): DropTarget | null => {
  const t = targetAt(x, y);
  return t && (t.kind === 'col' || t.kind === 'case') ? { ...t, valid: true } : null; // xem chính Dự án đó vẫn nhập được
};
// Webview chỉ báo khi con trỏ nhúc nhích: tự cuộn theo khung hình để file đứng yên ở mép cột vẫn cuộn tiếp.
let last = { x: 0, y: 0 };
let frame = 0;
const tick = () => {
  if (edgeScroll(last.x, last.y)) useFinderDropStore.setState({ over: overAt(last.x, last.y) });
  frame = requestAnimationFrame(tick);
};

/** Cập nhật theo vị trí con trỏ (px CSS); null = đã rời cửa sổ hoặc đã thả. Chỉ Dự án/Case nhận file từ Finder. */
export function hoverFinderDrop(at: { x: number; y: number } | null): void {
  if (!at) {
    cancelAnimationFrame(frame); frame = 0;
    useFinderDropStore.setState({ armed: false, over: null });
    return;
  }
  last = at;
  if (!frame) frame = requestAnimationFrame(tick);
  useFinderDropStore.setState({ armed: true, over: overAt(at.x, at.y) });
}
