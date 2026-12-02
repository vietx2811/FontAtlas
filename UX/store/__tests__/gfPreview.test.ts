import { describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../api/mock';
import { createPreviewStore, MAX_PARALLEL } from '../gfPreview';

const NAMES = ['Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Playfair Display', 'Merriweather', 'Lora', 'Be Vietnam Pro', 'Noto Serif', 'Inter'];
const gate = () => { let go!: () => void; const p = new Promise<void>(r => { go = r; }); return { p, go }; };

describe('gfPreview (xem trước lười)', () => {
  it('không bao giờ quá 4 yêu cầu cùng lúc; xong thì chạy tiếp hàng chờ', async () => {
    const g = gate();
    const load = vi.fn(() => g.p);
    const q = createPreviewStore({ load });
    const api = createMockApi();
    for (let i = 0; i < 10; i++) q.request(api, NAMES[i]!);
    await new Promise(r => setTimeout(r, 20));
    expect(load).toHaveBeenCalledTimes(MAX_PARALLEL);
    g.go();
    await new Promise(r => setTimeout(r, 50));
    expect(load).toHaveBeenCalledTimes(10);
    expect(q.peak()).toBeLessThanOrEqual(4);
    expect(Object.keys(q.useStore.getState().state)).toHaveLength(10);
  });

  it('họ rời màn hình khi chưa bắt đầu thì không tải; họ vừa hiện được ưu tiên', async () => {
    const g = gate();
    const seen: string[] = [];
    const q = createPreviewStore({ max: 1, load: async f => { seen.push(f); await g.p; } });
    const api = createMockApi();
    q.request(api, 'Roboto');
    const cancelB = q.request(api, 'Lato');
    q.request(api, 'Lora');
    cancelB();
    await new Promise(r => setTimeout(r, 20));
    g.go();
    await new Promise(r => setTimeout(r, 50));
    expect(seen).toEqual(['Roboto', 'Lora']);
  });

  it('không xin lại họ đã xong; lỗi tải thì đánh dấu failed, không ném', async () => {
    const q = createPreviewStore({ load: async f => { if (f === 'Lato') throw new Error('x'); } });
    const api = createMockApi();
    const spy = vi.spyOn(api, 'gfPreviewFetch');
    q.request(api, 'Roboto'); q.request(api, 'Lato');
    await new Promise(r => setTimeout(r, 30));
    q.request(api, 'Roboto');
    await new Promise(r => setTimeout(r, 10));
    expect(spy).toHaveBeenCalledTimes(2);
    expect(q.useStore.getState().state).toEqual({ Roboto: 'ready', Lato: 'failed' });
  });
});
