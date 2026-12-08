/**
 * Hàng đợi tải file xem trước qua mạng (họ chưa tải về). Chỉ MAX_FETCH việc chạy cùng lúc; việc `urgent` (style đang rê)
 * chen lên đầu; còn lại làm cái mới nhất trước (đang hiện trên màn hình); thẻ rời màn hình khi chưa tới lượt thì bị bỏ.
 */
export const MAX_FETCH = 4;

export class PreviewDropped extends Error { constructor() { super('preview dropped'); this.name = 'PreviewDropped'; } }

type Job = { key: string; urgent: boolean; waiters: number; started: boolean; promise: Promise<unknown>; start(): void; drop(): void };

export function createPreviewQueue(max: number = MAX_FETCH) {
  const jobs = new Map<string, Job>();
  const waiting: Job[] = [];
  let running = 0;

  const pump = () => {
    while (running < max && waiting.length) {
      let i = waiting.length - 1; // mới xin trước
      for (let k = waiting.length - 1; k >= 0; k -= 1) if (waiting[k]!.urgent) { i = k; break; }
      const [job] = waiting.splice(i, 1);
      running += 1;
      job!.start();
    }
  };

  function run<T>(key: string, task: () => Promise<T>, o: { urgent?: boolean; signal?: AbortSignal } = {}): Promise<T> {
    if (o.signal?.aborted) return Promise.reject(new PreviewDropped());
    let job = jobs.get(key);
    if (!job) {
      let ok!: (v: T) => void; let fail!: (e: unknown) => void;
      const promise = new Promise<T>((res, rej) => { ok = res; fail = rej; });
      promise.catch(() => {}); // người chờ tự nhận lỗi; tránh "unhandled" khi mọi người chờ đã bỏ
      const end = () => { running -= 1; jobs.delete(key); pump(); };
      const made: Job = {
        key, urgent: false, waiters: 0, started: false, promise,
        start() { made.started = true; new Promise<T>(res => res(task())).then(v => { end(); ok(v); }, e => { end(); fail(e); }); },
        drop() { jobs.delete(key); const i = waiting.indexOf(made); if (i >= 0) waiting.splice(i, 1); fail(new PreviewDropped()); },
      };
      job = made;
      jobs.set(key, job);
      waiting.push(job);
    }
    const mine = job;
    mine.waiters += 1;
    if (o.urgent) mine.urgent = true;
    o.signal?.addEventListener('abort', () => { mine.waiters -= 1; if (mine.waiters <= 0 && !mine.started && jobs.get(key) === mine) mine.drop(); }, { once: true });
    pump();
    return mine.promise as Promise<T>;
  }

  return { run };
}
