import { describe, expect, it } from 'vitest';
import { createPreviewQueue, PreviewDropped } from '../previewQueue';

const gate = () => { let open!: () => void; const p = new Promise<void>(r => { open = r; }); return { p, open }; };
const tick = () => new Promise(r => setTimeout(r, 0));

function harness(max: number) {
  const q = createPreviewQueue(max);
  const started: string[] = [];
  const gates = new Map<string, () => void>();
  const ask = (k: string, o?: { urgent?: boolean; signal?: AbortSignal }) => q.run(k, () => { started.push(k); const g = gate(); gates.set(k, g.open); return g.p.then(() => k); }, o);
  const finish = async (k: string) => { gates.get(k)!(); await tick(); };
  return { ask, started, finish };
}

describe('hàng đợi xem trước qua mạng', () => {
  it('giữ tối đa max việc; urgent chen lên đầu, còn lại mới xin làm trước', async () => {
    const h = harness(1);
    void h.ask('a'); void h.ask('b'); void h.ask('c'); void h.ask('d');
    void h.ask('b', { urgent: true });
    expect(h.started).toEqual(['a']);
    await h.finish('a'); expect(h.started).toEqual(['a', 'b']);
    await h.finish('b'); expect(h.started).toEqual(['a', 'b', 'd']);
  });

  it('thẻ rời màn hình khi chưa tới lượt thì bỏ; còn người chờ khác thì giữ', async () => {
    const h = harness(1);
    void h.ask('a');
    const gone = new AbortController(); const dropped = h.ask('b', { signal: gone.signal });
    const one = new AbortController(); const first = h.ask('c', { signal: one.signal }).catch(() => 'x'); const other = h.ask('c');
    gone.abort(); one.abort();
    await expect(dropped).rejects.toBeInstanceOf(PreviewDropped);
    await h.finish('a');
    expect(h.started).toEqual(['a', 'c']);
    await h.finish('c');
    await expect(other).resolves.toBe('c');
    await first;
  });

  it('cùng khoá chỉ tải một lần; lỗi không làm kẹt hàng', async () => {
    const q = createPreviewQueue(1);
    let n = 0;
    const boom = () => { n += 1; return Promise.reject(new Error('offline')); };
    await Promise.all([expect(q.run('k', boom)).rejects.toThrow('offline'), expect(q.run('k', boom)).rejects.toThrow('offline')]);
    expect(n).toBe(1);
    await expect(q.run('j', () => Promise.resolve(2))).resolves.toBe(2);
  });
});
