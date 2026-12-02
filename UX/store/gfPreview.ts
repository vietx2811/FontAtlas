// Xem trước lười font Google Fonts chưa tải: chỉ họ đang hiện trên màn hình, tối đa MAX_PARALLEL yêu cầu cùng lúc.
// File xem trước chỉ nằm trong bộ nhớ đệm xem trước: không cài, không bật, không lập chỉ mục thành font thư viện.
import { create } from 'zustand';
import type { Api } from '../api';

export const MAX_PARALLEL = 4;
export type PreviewState = 'ready' | 'failed';
type Loader = (family: string, url: string) => Promise<void>;

/** Tên CSS riêng cho bản xem trước (không đụng font thật của hệ thống). */
export const previewCss = (family: string): string => `gfp-${family.replace(/[^A-Za-z0-9]+/g, '-')}`;

const defaultLoader: Loader = async (family, url) => {
  if (typeof FontFace === 'undefined') throw new Error('no FontFace');
  const face = new FontFace(previewCss(family), `url("${url}")`);
  await face.load();
  document.fonts.add(face);
};

export type PreviewStore = ReturnType<typeof createPreviewStore>;
export function createPreviewStore(opts: { max?: number; load?: Loader } = {}) {
  const max = opts.max ?? MAX_PARALLEL;
  const load = opts.load ?? defaultLoader;
  const useStore = create<{ state: Record<string, PreviewState> }>(() => ({ state: {} }));
  const waiting: Array<{ family: string; api: Api }> = [];
  const running = new Set<string>();
  let peak = 0;

  const done = (family: string, st: PreviewState) => { running.delete(family); useStore.setState(s => ({ state: { ...s.state, [family]: st } })); pump(); };
  function pump(): void {
    while (running.size < max && waiting.length) {
      // Mới được yêu cầu = đang hiện: làm trước (LIFO), họ đã cuộn qua nằm lại cuối.
      const { family, api } = waiting.pop()!;
      running.add(family); peak = Math.max(peak, running.size);
      api.gfPreviewFetch([family]).then(r => { if (!r[0]?.url) throw new Error('no preview'); return load(family, r[0].url); }).then(() => done(family, 'ready'), () => done(family, 'failed'));
    }
  }
  return {
    useStore,
    /** Xin xem trước một họ; trả hàm huỷ (họ rời màn hình khi chưa bắt đầu thì bỏ khỏi hàng chờ). */
    request(api: Api, family: string): () => void {
      if (useStore.getState().state[family] || running.has(family)) return () => {};
      if (!waiting.some(w => w.family === family)) waiting.push({ family, api });
      pump();
      return () => { const i = waiting.findIndex(w => w.family === family); if (i >= 0) waiting.splice(i, 1); };
    },
    /** Cho test: số yêu cầu đồng thời cao nhất đã thấy. */
    peak: () => peak,
    reset() { waiting.length = 0; running.clear(); peak = 0; useStore.setState({ state: {} }); },
  };
}
export const gfPreview = createPreviewStore();
