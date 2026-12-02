// TaskHub: kiểu sinh từ BE (ts-rs, UX/bindings) cộng phần mở rộng của Library (CHỜ bindings của 02: TaskState 'paused', cờ `pausable`,
// TaskKind libraryCopy/libraryMove). `TaskTrigger` là `ScanTrigger` của BE.
import type { TaskDto as BaseTask, TaskEvent as BaseEvent, TaskKind as BaseKind, TaskState as BaseState } from '../bindings';
export type { TaskOutcome, TaskUnit } from '../bindings';
export type { ScanTrigger as TaskTrigger } from '../bindings';

export type TaskKind = BaseKind | 'libraryCopy' | 'libraryMove';
/** `paused`: việc đã tạm dừng (hoặc đang nhường việc khác); không phải lỗi. */
export type TaskState = BaseState | 'paused';
export type TaskDto = Omit<BaseTask, 'kind' | 'state'> & { kind: TaskKind; state: TaskState; /** Có nút Tạm dừng/Tiếp tục (task_pause / task_resume). */ pausable?: boolean };
export type TaskListDto = { rev: number; tasks: TaskDto[] };
export type TaskEvent = { type: 'upsert'; task: TaskDto } | Exclude<BaseEvent, { type: 'upsert' }>;
