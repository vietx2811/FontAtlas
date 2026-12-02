import type { Unsubscribe } from './types';
import type { TaskDto, TaskEvent, TaskKind, TaskListDto, TaskUnit } from './taskTypes';

export type MockTaskSpec = {
  key: string; kind: TaskKind; titleKey: string; titleArgs?: Record<string, string | number>; total: number | null; unit?: TaskUnit;
  groupKey?: string; pausable?: boolean; stepMs?: number;
  /** Số nhịp (mặc định = total). `total` có thể là byte trong khi nhịp là số file. */
  steps?: number;
  /** `done` báo ra theo nhịp (mặc định = số nhịp). */
  progress?(step: number): number;
  /** Mỗi bước (1..total): gọi để cập nhật dữ liệu giả; trả khoá lỗi để dừng việc với `failed`. */
  onStep?(done: number): string | void;
  end?(): void;
};

/** TaskHub giả dùng chung cho Online Sources và Library: tiến độ, tạm dừng/tiếp tục, huỷ. Không đụng mạng/đĩa. */
export function createMockTasks() {
  const subs = new Set<(e: TaskEvent) => void>();
  let rev = 0; let seq = 0;
  const live = new Map<string, TaskDto>();
  const paused = new Set<string>();
  const fire = (e: TaskEvent) => subs.forEach(f => f(e));
  const upsert = (t: TaskDto) => { live.set(t.id, t); fire({ type: 'upsert', task: t }); };
  const finish = (id: string, outcome: 'done' | 'failed' | 'cancelled', errorKey?: string) => {
    live.delete(id); paused.delete(id);
    fire({ type: 'removed', id, rev: ++rev, outcome, ...(errorKey ? { errorKey } : {}) });
  };

  function run(spec: MockTaskSpec): string {
    const id = `${spec.key}-${++seq}`;
    const base: Omit<TaskDto, 'rev' | 'done' | 'state'> = {
      id, kind: spec.kind, trigger: 'user', titleKey: spec.titleKey, titleArgs: spec.titleArgs ?? {}, total: spec.total, unit: spec.unit ?? 'items',
      cancellable: true, ...(spec.groupKey ? { groupKey: spec.groupKey } : {}), ...(spec.pausable ? { pausable: true } : {}), startedAt: Date.now(),
    };
    upsert({ ...base, rev: ++rev, done: 0, state: 'queued' });
    let done = 0;
    const step = spec.stepMs ?? 120;
    const total = spec.steps ?? spec.total ?? 1;
    const tick = () => {
      if (!live.has(id)) return;                       // đã huỷ
      if (paused.has(id)) { setTimeout(tick, step); return; }
      done++;
      const err = spec.onStep?.(done);
      if (err) { finish(id, 'failed', err); return; }
      if (done >= total) { spec.end?.(); finish(id, 'done'); return; }
      upsert({ ...base, rev: ++rev, done: spec.progress ? spec.progress(done) : done, state: 'running' });
      setTimeout(tick, step);
    };
    setTimeout(tick, step);
    return id;
  }

  const api = {
    async taskList(): Promise<TaskListDto> { return { rev, tasks: [...live.values()] }; },
    async taskSubscribe(onEvent: (e: TaskEvent) => void): Promise<Unsubscribe> { subs.add(onEvent); return () => { subs.delete(onEvent); }; },
    async taskCancel(id: string) { if (live.has(id)) finish(id, 'cancelled'); },
    async taskPause(id: string) { const t = live.get(id); if (t?.pausable) { paused.add(id); upsert({ ...t, rev: ++rev, state: 'paused' }); } },
    async taskResume(id: string) { const t = live.get(id); if (t && paused.delete(id)) upsert({ ...t, rev: ++rev, state: 'running' }); },
  };
  return { run, api, isPaused: (id: string) => paused.has(id) };
}
export type MockTasks = ReturnType<typeof createMockTasks>;
