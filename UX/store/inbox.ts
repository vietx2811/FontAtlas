// Trung tâm thông báo trong app: việc cần xử lý và việc nền đã xong. Toast vẫn hiện như cũ; ở đây là chỗ xem lại.
// Lưu cục bộ tối đa INBOX_MAX mục; nút hành động là hàm nên chỉ sống trong phiên.
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import type { IconName } from '../components/sidebar/icons';
import type { Api } from '../api';
import type { NoticeStore } from './notices';

export const INBOX_MAX = 50;
const STORAGE = 'fa.inbox';

export type InboxItem = {
  id: number;
  /** Cùng khoá = cùng một chuyện: mục mới thay mục cũ. */
  key: string;
  group: 'action' | 'done';
  icon: IconName;
  title: string;
  sub?: string;
  at: number;
  read: boolean;
  action?: { label: string; run(): void };
};
export type InboxEntry = Omit<InboxItem, 'id' | 'at' | 'read'>;
type State = { items: InboxItem[]; add(e: InboxEntry): void; markRead(id: number): void; markAllRead(): void; remove(id: number): void; removeKey(key: string): void; clearDone(): void; clearAll(): void };
export type InboxStore = UseBoundStore<StoreApi<State>>;

function load(): InboxItem[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((x): x is InboxItem => !!x && typeof x.title === 'string' && typeof x.key === 'string' && typeof x.id === 'number').slice(0, INBOX_MAX);
  } catch { return []; }
}
function save(items: InboxItem[]): void {
  try { localStorage.setItem(STORAGE, JSON.stringify(items.map(({ action: _a, ...x }) => x))); } catch { /* đầy hoặc bị chặn: chỉ mất lịch sử */ }
}

export function createInboxStore(): InboxStore {
  const initial = load();
  let next = initial.reduce((m, x) => Math.max(m, x.id), 0) + 1;
  const store = create<State>()((set, get) => {
    const put = (items: InboxItem[]) => { save(items); set({ items }); };
    return {
      items: initial,
      add: e => put([{ ...e, id: next++, at: Date.now(), read: false }, ...get().items.filter(x => x.key !== e.key)].slice(0, INBOX_MAX)),
      markRead: id => put(get().items.map(x => (x.id === id ? { ...x, read: true } : x))),
      markAllRead: () => put(get().items.map(x => (x.read ? x : { ...x, read: true }))),
      remove: id => put(get().items.filter(x => x.id !== id)),
      removeKey: key => { if (get().items.some(x => x.key === key)) put(get().items.filter(x => x.key !== key)); },
      clearDone: () => put(get().items.filter(x => x.group !== 'done')),
      clearAll: () => { if (get().items.length) put([]); },
    };
  });
  return store;
}
export const useInboxStore = createInboxStore();

/** Mọi toast lỗi đều cần người dùng để ý: chép vào trung tâm, nên đóng toast cũng không mất. */
export function watchErrorNotices(notices: NoticeStore, inbox: InboxStore = useInboxStore): () => void {
  const seen = new Set<number>();
  const take = () => {
    for (const n of notices.getState().notices) {
      if (n.kind !== 'error' || seen.has(n.id)) continue;
      seen.add(n.id);
      inbox.getState().add({ key: n.key ?? `error:${n.text}`, group: 'action', icon: 'info', title: n.text, sub: n.detail, action: n.action });
    }
  };
  take();
  return notices.subscribe(take);
}

/** Mục mới vào trung tâm thì báo cho hệ điều hành; Rust quyết định có hiện không (chỉ khi app không ở trước). */
export function watchInboxForSystem(inbox: InboxStore, api: Pick<Api, 'systemNotify'>): () => void {
  let seen = inbox.getState().items.reduce((m, x) => Math.max(m, x.id), 0);
  return inbox.subscribe(s => {
    const fresh = s.items.filter(x => x.id > seen).sort((a, b) => a.id - b.id);
    if (!fresh.length) return;
    seen = fresh[fresh.length - 1].id;
    for (const x of fresh) void api.systemNotify(x.title, x.sub ?? '').catch(() => undefined);
  });
}
