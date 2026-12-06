import type { AiPresenceDto } from '../bindings';

/** Mock của chỉ báo AI: mặc định không app AI nào đang mở. `push` đổi trạng thái (test, xem thử trên trình duyệt). */
let current: AiPresenceDto = { busy: false, clients: [] };
const listeners = new Set<(p: AiPresenceDto) => void>();
export function pushMockPresence(p: AiPresenceDto): void { current = p; listeners.forEach(f => f(p)); }
export const createMockPresence = () => ({
  async aiPresence(): Promise<AiPresenceDto> { return current; },
  async aiPresenceSubscribe(onEvent: (p: AiPresenceDto) => void): Promise<() => void> {
    listeners.add(onEvent);
    return () => { listeners.delete(onEvent); };
  },
});
