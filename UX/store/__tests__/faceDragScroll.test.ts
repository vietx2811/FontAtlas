import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beginFaceDrag, cancelFaceDrag, edgeScrollSpeed } from '../faceDrag';
import { hoverFinderDrop, useFinderDropStore } from '../finderDrop';
import type { FaceRow } from '../../features/library-grid/types';

const rect = { left: 0, right: 200, top: 100, bottom: 500 };
const row = { faceId: 1 } as unknown as FaceRow;

function scroller() {
  const el = document.createElement('div');
  el.setAttribute('data-drag-scroll', '');
  el.getBoundingClientRect = () => rect as DOMRect;
  Object.defineProperty(el, 'scrollHeight', { value: 1000 });
  Object.defineProperty(el, 'clientHeight', { value: 400 });
  let top = 300;
  Object.defineProperty(el, 'scrollTop', { get: () => top, set: v => { top = Math.max(0, Math.min(600, v)); } });
  document.body.append(el);
  return el;
}
const move = (x: number, y: number) => window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }));
const start = () => beginFaceDrag({ button: 0, clientX: 600, clientY: 300, pointerId: 1, target: document.body }, row, { solo: true });

describe('sidebar tự cuộn khi kéo font', () => {
  beforeEach(() => { vi.useFakeTimers(); document.elementFromPoint = () => null; });
  afterEach(() => { cancelFaceDrag(); vi.runAllTimers(); vi.useRealTimers(); document.body.innerHTML = ''; });

  it('tốc độ: 0 ở giữa và ngoài cột; âm gần mép trên, dương gần mép dưới, càng sát càng nhanh', () => {
    expect(edgeScrollSpeed(rect, 100, 300)).toBe(0);
    expect(edgeScrollSpeed(rect, 400, 495)).toBe(0);
    expect(edgeScrollSpeed(rect, 100, 110)).toBeLessThan(0);
    expect(edgeScrollSpeed(rect, 100, 495)).toBeGreaterThan(edgeScrollSpeed(rect, 100, 470));
    expect(edgeScrollSpeed(rect, 100, 520)).toBeGreaterThan(0); // ra quá mép dưới một chút (chân sidebar)
  });

  it('giữ con trỏ gần mép dưới thì cuộn tiếp dù không nhúc nhích; rời mép thì dừng', () => {
    const el = scroller();
    start(); move(100, 490);
    vi.advanceTimersByTime(200);
    const a = el.scrollTop;
    expect(a).toBeGreaterThan(300);
    vi.advanceTimersByTime(200);
    expect(el.scrollTop).toBeGreaterThan(a);
    move(100, 300);
    const b = el.scrollTop;
    vi.advanceTimersByTime(200);
    expect(el.scrollTop).toBe(b);
  });

  it('gần mép trên cuộn lên; huỷ kéo thì ngừng cuộn', () => {
    const el = scroller();
    start(); move(100, 105);
    vi.advanceTimersByTime(100);
    expect(el.scrollTop).toBeLessThan(300);
    cancelFaceDrag();
    const c = el.scrollTop;
    vi.advanceTimersByTime(200);
    expect(el.scrollTop).toBe(c);
  });
});

describe('sidebar tự cuộn khi kéo file từ Finder vào', () => {
  beforeEach(() => { vi.useFakeTimers(); document.elementFromPoint = () => null; });
  afterEach(() => { hoverFinderDrop(null); vi.runAllTimers(); vi.useRealTimers(); document.body.innerHTML = ''; });

  it('file đứng yên ở mép dưới thì cột cuộn tiếp; rời cửa sổ hoặc thả thì ngừng', () => {
    const el = scroller();
    hoverFinderDrop({ x: 100, y: 490 }); // webview chỉ báo khi con trỏ nhúc nhích
    vi.advanceTimersByTime(200);
    const a = el.scrollTop;
    expect(a).toBeGreaterThan(300);
    vi.advanceTimersByTime(200);
    expect(el.scrollTop).toBeGreaterThan(a);
    hoverFinderDrop(null);
    const b = el.scrollTop;
    vi.advanceTimersByTime(200);
    expect(el.scrollTop).toBe(b);
  });

  it('cuộn xong thì đích sáng là mục mới nằm dưới con trỏ', () => {
    const el = scroller();
    const item = (id: number) => { const d = document.createElement('div'); d.setAttribute('data-drop-col', String(id)); d.dataset.dropName = `S${id}`; document.body.append(d); return d; };
    const first = item(1), second = item(2);
    document.elementFromPoint = () => (el.scrollTop > 330 ? second : first);
    hoverFinderDrop({ x: 100, y: 490 });
    expect(useFinderDropStore.getState().over?.id).toBe(1);
    vi.advanceTimersByTime(300);
    expect(useFinderDropStore.getState().over?.id).toBe(2);
  });
});
